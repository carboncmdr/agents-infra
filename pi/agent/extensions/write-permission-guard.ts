/**
 * 只读项目守护（pi 端扩展）——配合 `patch/write-permission-guard/guard.py` 的 OS 层锁。
 *
 * 规则（2026-12-18 用户立）：`hyperliquid-research-trial`、`NewsScoreStudy` 两个项目
 * **不允许任何 agent 或程序改动**下面的文件；例外只有「经用户授权并加入白名单」的文件。
 *
 * 分工：
 *   - 系统层（真正的硬约束）：`guard.py` 给全树设 `uchg` 不可变标志，任何进程写入都 EPERM；
 *   - 本扩展（提前拦 + 说人话）：把 `write` / `edit` 的目标路径、以及与这两个项目相关的
 *     `bash` 写命令在**执行前**拦下，直接告诉调用方「该文件受只读保护、应找用户授权」，
 *     而不是让它撞 EPERM 后自己猜。
 *
 * 放行条件：目标文件在项目白名单里，或该项目当前处于用户授权的解锁窗口（token 未过期）。
 * 逃生门：无（改白名单用 `guard.py whitelist add`，要整项目临时可写用 `guard.py unlock`）。
 */

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const STATE_DIR = join(homedir(), ".pi", "agent", "state", "write-permission");
const CONFIG_FILE = join(STATE_DIR, "config.json");
const TOKEN_FILE = join(STATE_DIR, "token.json");
const GUARD = join(homedir(), ".pi", "agent", "patch", "write-permission-guard", "guard.py");

interface Project {
	name: string;
	path: string;
	whitelist?: string[];
}

interface Config {
	projects: Project[];
}

let cachedConfig: { mtimeMs: number; config: Config } | undefined;

function config(): Config | undefined {
	try {
		const mtimeMs = statSync(CONFIG_FILE).mtimeMs;
		if (cachedConfig && cachedConfig.mtimeMs === mtimeMs) return cachedConfig.config;
		const parsed = JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as Config;
		cachedConfig = { mtimeMs, config: parsed };
		return parsed;
	} catch {
		return undefined;
	}
}

/** 该项目当前是否有用户授权的解锁窗口（token 由 guard.py 以**秒**为单位写入）。 */
function isUnlockActive(projectName: string): boolean {
	try {
		const data = JSON.parse(readFileSync(TOKEN_FILE, "utf8")) as Record<string, { until?: number }>;
		const until = Number(data[projectName]?.until ?? 0);
		if (!until) return false;
		const untilMs = until > 1e12 ? until : until * 1000;
		return untilMs > Date.now();
	} catch {
		return false;
	}
}

function expand(path: string): string {
	return path.startsWith("~") ? join(homedir(), path.slice(1)) : path;
}

/** 目标路径落在哪个受保护项目里（返回项目与相对路径）。 */
function matchProject(targetPath: string, cfg: Config): { project: Project; rel: string } | undefined {
	const absolute = isAbsolute(targetPath) ? targetPath : resolve(process.cwd(), targetPath);
	for (const project of cfg.projects) {
		const root = expand(project.path);
		if (absolute === root) return { project, rel: "." };
		if (absolute.startsWith(`${root}/`)) return { project, rel: absolute.slice(root.length + 1) };
	}
	return undefined;
}

function whitelisted(project: Project, rel: string): boolean {
	for (const pattern of project.whitelist ?? []) {
		const p = pattern.replace(/^\.?\//, "");
		if (rel === p || rel.startsWith(`${p.replace(/\/$/, "")}/`)) return true;
		if (/[*?[]/.test(p)) {
			const regex = new RegExp(`^${p.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
			if (regex.test(rel)) return true;
		}
	}
	return false;
}

/** bash 里出现「写」的迹象（保守列举；只用于和受保护项目同时出现时判断）。 */
const WRITE_HINT =
	/(>>?|\btee\b|\bsed\s+-i|\bperl\s+-i|\bcp\b|\bmv\b|\brm\b|\bmkdir\b|\btouch\b|\bln\b|\bchmod\b|\bchown\b|\bchflags\b|\btruncate\b|\bdd\b|\brsync\b|\binstall\b|\bpatch\b|\bgit\b[^|;&]*(add|commit|checkout|switch|reset|apply|clean|stash|restore|merge|rebase|pull|push|rm|mv|cherry-pick)\b)/;

export default function writePermissionGuard(pi: ExtensionAPI) {
	const block = (project: Project, rel: string, hint: string) => ({
		block: true,
		reason:
			`「${project.name}」是只读保护项目（2026-12-18 用户立规：不允许任何 agent 或程序改动），` +
			`目标「${rel}」不在白名单里。\n${hint}\n` +
			`- 该文件确需可写：请求用户授权后执行 \`python3 ${GUARD} whitelist add ${project.name} ${rel}\`\n` +
			`- 整个项目临时可写：\`python3 ${GUARD} unlock --project ${project.name} --ttl 600 --reason "…"\``,
	});

	pi.on("tool_call", async (event) => {
		try {
			const toolName = String((event as { toolName?: string }).toolName ?? "");
			const cfg = config();
			if (!cfg) return;

			if (toolName === "write" || toolName === "edit") {
				const input = ((event as { input?: Record<string, unknown> }).input ?? {}) as Record<string, unknown>;
				const rawPath = typeof input.path === "string" ? input.path : "";
				if (!rawPath) return;
				const hit = matchProject(rawPath, cfg);
				if (!hit) return;
				if (whitelisted(hit.project, hit.rel)) return;
				if (isUnlockActive(hit.project.name)) return; // 有用户授权的窗口
				return block(hit.project, hit.rel, "这是 AI 写工具（write / edit）的直接写入，已被拦截。");
			}

			if (toolName === "bash") {
				const input = ((event as { input?: Record<string, unknown> }).input ?? {}) as Record<string, unknown>;
				const command = typeof input.command === "string" ? input.command : "";
				if (!command || !WRITE_HINT.test(command)) return;
				for (const project of cfg.projects) {
					const root = expand(project.path);
					const mentioned =
						command.includes(root) ||
						command.includes(project.path) ||
						command.includes(`~/Developer/${project.name}`) ||
						new RegExp(`(^|[\\s/'"=])${project.name}([/\\s'"&;|]|$)`).test(command);
					if (!mentioned) continue;
					if (isUnlockActive(project.name)) return; // 有窗口就交给 OS 层判定
					return block(project, "（bash 里的写操作）", "命令里既有写操作迹象、又指向该只读项目，已被拦截。");
				}
			}
		} catch {
			// 防御性放行
		}
	});
}
