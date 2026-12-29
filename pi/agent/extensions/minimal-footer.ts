/**
 * 精简底栏（minimal-footer）：用 ctx.ui.setFooter() 替换 pi 内置 footer，
 * 统计行只保留三项——缓存命中率（CH）、上下文占比、auto-compact 开关状态。
 *
 * 与内置 footer 的差异：
 *   - 去掉 ↑输入 / ↓输出 / R缓存读 / W缓存写 / 费用 等字段；
 *   - 右侧保留模型服务商与模型名（含 thinking 级别），与内置 footer 一致；
 *   - auto-compact 指标改用英文「auto-compact: on / off」（内置只写一个 `(auto)`）；
 *   - 工作目录行（含 git 分支、会话名）与扩展状态行（如 task-label 的 `⏳ Working: …`）原样保留。
 *
 * 数据来源与内置 footer 一致：
 *   - 缓存命中率：最后一次 assistant 消息 usage 的 cacheRead / (input + cacheRead + cacheWrite)；
 *   - 上下文占比：ctx.getContextUsage()（percent / contextWindow）；
 *   - auto-compact 开关：设置文件 compaction.enabled（项目 .pi/settings.json 优先于全局
 *     ~/.pi/agent/settings.json，缺省 true），按 mtime 缓存，切换后下一次渲染即生效。
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, relative, isAbsolute, sep } from "node:path";

/** 与内置 footer 相同的 token 计数格式。 */
function formatTokens(count: number): string {
	if (count < 1e3) return count.toString();
	if (count < 1e4) return `${(count / 1e3).toFixed(1)}k`;
	if (count < 1e6) return `${Math.round(count / 1e3)}k`;
	if (count < 1e7) return `${(count / 1e6).toFixed(1)}M`;
	return `${Math.round(count / 1e6)}M`;
}

/** 把绝对路径缩成 ~ 开头的相对路径（与内置 footer 相同规则）。 */
function formatCwdForFooter(cwd: string, home: string | undefined): string {
	if (!home) return cwd;
	const resolvedCwd = resolve(cwd);
	const resolvedHome = resolve(home);
	const rel = relative(resolvedHome, resolvedCwd);
	if (rel === "") return "~";
	if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return cwd;
	return `~${sep}${rel}`;
}

interface SettingsFlagCache {
	mtimeMs: number;
	value: boolean | undefined;
}
const settingsCache = new Map<string, SettingsFlagCache>();

/** 读取设置文件里的 compaction.enabled；文件不存在 / 读不到时返回 undefined。按 mtime 缓存。 */
function readCompactionEnabled(file: string): boolean | undefined {
	try {
		const mtimeMs = statSync(file).mtimeMs;
		const hit = settingsCache.get(file);
		if (hit && hit.mtimeMs === mtimeMs) return hit.value;
		let value: boolean | undefined;
		try {
			const parsed = JSON.parse(readFileSync(file, "utf8")) as { compaction?: { enabled?: unknown } };
			if (typeof parsed?.compaction?.enabled === "boolean") value = parsed.compaction.enabled;
		} catch {
			// 文件损坏或非法 JSON：按未设置处理
		}
		settingsCache.set(file, { mtimeMs, value });
		return value;
	} catch {
		return undefined;
	}
}

/** auto-compact 是否开启：项目设置优先于全局设置，都未设置时默认开启。 */
function isAutoCompactEnabled(cwd: string): boolean {
	const project = readCompactionEnabled(join(cwd, ".pi", "settings.json"));
	if (project !== undefined) return project;
	const global = readCompactionEnabled(join(homedir(), ".pi", "agent", "settings.json"));
	return global ?? true;
}

/** 最近一次 assistant 消息的缓存命中率（%）与是否发生过缓存；没有可用数据时 rate 为 undefined。 */
function latestCacheStats(ctx: ExtensionContext): { rate?: number; hasCache: boolean } {
	let rate: number | undefined;
	let hasCache = false;
	for (const entry of ctx.sessionManager.getEntries()) {
		if (entry.type !== "message" || entry.message.role !== "assistant") continue;
		const usage = entry.message.usage;
		if (!usage) continue;
		const cacheRead = usage.cacheRead ?? 0;
		const cacheWrite = usage.cacheWrite ?? 0;
		if (cacheRead > 0 || cacheWrite > 0) hasCache = true;
		const promptTokens = (usage.input ?? 0) + cacheRead + cacheWrite;
		if (promptTokens > 0) rate = (cacheRead / promptTokens) * 100;
	}
	return { rate, hasCache };
}

export default function (pi: ExtensionAPI) {
	pi.on("session_start", async (_event, ctx) => {
		ctx.ui.setFooter((tui, theme, footerData) => {
			const unsub = footerData.onBranchChange(() => tui.requestRender());

			return {
				dispose: unsub,
				invalidate() {},
				render(width: number): string[] {
					// 第 1 行：工作目录 + git 分支 + 会话名
					let pwd = formatCwdForFooter(ctx.cwd, process.env.HOME);
					const branch = footerData.getGitBranch();
					if (branch) pwd += ` (${branch})`;
					const sessionName = ctx.sessionManager.getSessionName();
					if (sessionName) pwd += ` • ${sessionName}`;

					// 第 2 行：缓存命中率 + 上下文占比 + auto-compact 状态
					const parts: string[] = [];

					const { rate, hasCache } = latestCacheStats(ctx);
					if (hasCache && rate !== undefined) parts.push(`CH${rate.toFixed(1)}%`);

					const usage = ctx.getContextUsage();
					const contextWindow = usage?.contextWindow ?? ctx.model?.contextWindow ?? 0;
					const percent = usage?.percent ?? null;
					const contextText =
						percent === null
							? `?/${formatTokens(contextWindow)}`
							: `${percent.toFixed(1)}%/${formatTokens(contextWindow)}`;
					if (percent !== null && percent > 90) parts.push(theme.fg("error", contextText));
					else if (percent !== null && percent > 70) parts.push(theme.fg("warning", contextText));
					else parts.push(contextText);

					const autoOn = isAutoCompactEnabled(ctx.cwd);
					parts.push(autoOn ? theme.fg("success", "auto-compact: on") : theme.fg("dim", "auto-compact: off"));

					const statsLeft = parts.join(" ");

					// 右侧：模型服务商 + 模型名 + thinking 级别（与内置 footer 同规则）
					const modelName = ctx.model?.id ?? "no-model";
					let right = modelName;
					if (ctx.model?.reasoning) {
						const level = ctx.thinkingLevel || "off";
						right = `${modelName} \u2022 ${level === "off" ? "thinking off" : level}`;
					}
					const leftWidth = visibleWidth(statsLeft);
					if (ctx.model && footerData.getAvailableProviderCount() > 1) {
						const withProvider = `(${ctx.model.provider}) ${right}`;
						if (leftWidth + 2 + visibleWidth(withProvider) <= width) right = withProvider;
					}

					let statsLine: string;
					const rightWidth = visibleWidth(right);
					if (leftWidth + 2 + rightWidth <= width) {
						statsLine = statsLeft + " ".repeat(width - leftWidth - rightWidth) + right;
					} else {
						const availableForRight = width - leftWidth - 2;
						if (availableForRight > 0) {
							const truncatedRight = truncateToWidth(right, availableForRight, "");
							statsLine =
								statsLeft + " ".repeat(Math.max(0, width - leftWidth - visibleWidth(truncatedRight))) + truncatedRight;
						} else {
							statsLine = truncateToWidth(statsLeft, width, "...");
						}
					}

					const lines = [truncateToWidth(theme.fg("dim", pwd), width, theme.fg("dim", "..."))];
					lines.push(truncateToWidth(theme.fg("dim", statsLine), width, theme.fg("dim", "...")));

					// 第 3 行：扩展状态（task-label 等通过 ctx.ui.setStatus() 写入的内容）
					const statuses = footerData.getExtensionStatuses();
					if (statuses.size > 0) {
						const statusLine = Array.from(statuses.entries())
							.sort(([a], [b]) => a.localeCompare(b))
							.map(([, text]) => text.replace(/[\r\n\t]+/g, " ").replace(/ +/g, " ").trim())
							.join(" ");
						lines.push(truncateToWidth(statusLine, width, theme.fg("dim", "...")));
					}

					return lines;
				},
			};
		});
	});
}
