/**
 * `~/.agents/` 目录守护（pi 端，tool_call 前置解锁）。
 *
 * 2026-12-15 用户立规：`~/.agents/` 只允许授权写入者（cmux / ghostty / pi）写，
 * 其它程序 / App / 后台进程一律不许写（含所有层级子目录）。内核级拦截由
 * `patch/agents-dir-guard/guard.py` 的不可变标志 `uchg` 完成；本扩展负责 **pi 这一侧的体验**：
 *
 *   1) pi 是授权写入者，所以它在写 `~/.agents` 之前自动开一个短窗口（120 秒），
 *      避免每次都要人工 `guard.py unlock`；
 *   2) 窗口开不出来（策略里没有 pi、或 guard.py 坏了）时**直接拦下工具调用**并说明原因，
 *      不让它变成一个看不懂的 EPERM。
 *
 * 判定范围：write / edit 的 `path`，bash 的 `command` 文本里出现的 `~/.agents`、
 * `$HOME/.agents`、`/Users/<user>/.agents`。
 * 明确不拦：只读命令（ls / cat / grep / find / git status…）——只有命令里出现写动作
 * （mv / cp / mkdir / touch / tee / rm / sed -i / `>` 重定向 …）才开窗口。
 *
 * 逃生门：命令或路径里含标记 `AI_ALLOW_AGENTS_WRITE`（须用户当次授权）。
 * 判定与解锁全程防御性 catch：本扩展失灵时不阻塞会话（与其它守卫一致）。
 */

import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const AUTH_MARK = "AI_ALLOW_AGENTS_WRITE";
export const GUARD = resolve(homedir(), ".pi", "agent", "patch", "agents-dir-guard", "guard.py");
export const TARGET = resolve(homedir(), ".agents");
/** 自动窗口时长（秒）：够一次写入 + 紧随其后的审计。 */
export const WINDOW_SEC = 60;

const WRITE_ACT =
	/(^|[^A-Za-z0-9_/-])(rm|mv|cp|ln|mkdir|rmdir|touch|tee|rsync|install|unzip|tar|chmod|chown|dd|truncate|shred|chflags)([ \t]|$)|sed[ \t]+-i|perl[ \t]+-i|>>?[ \t]*(?:"|')?[^\s;&|]*\.agents\//;

/** 文本里是否提到 ~/.agents（只认家目录下的那一份）。 */
export function mentionsAgentsDir(text: string): boolean {
	if (!text) return false;
	if (text.includes(TARGET)) return true;
	return /(~|\$\{?HOME\}?|\/Users\/[^/\s]+)\/\.agents(\/|\b)/.test(text);
}

/** 绝对路径是否落在 ~/.agents 下（含自身）。 */
export function underAgentsDir(raw: string, cwd: string = process.cwd()): boolean {
	if (!raw) return false;
	const expanded = raw.startsWith("~") ? raw.replace(/^~(?=[/\\]|$)/, homedir()) : raw;
	let abs: string;
	try {
		abs = resolve(cwd, expanded);
	} catch {
		return false;
	}
	return abs === TARGET || abs.startsWith(TARGET + sep);
}

function pythonBin(): string {
	for (const p of ["/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"]) {
		try {
			if (spawnSync(p, ["-V"], { encoding: "utf8", timeout: 3000 }).status === 0) return p;
		} catch {
			/* next */
		}
	}
	return "python3";
}

/** 让 guard.py 为 pi 开一个写入窗口；返回 null 表示成功，否则是失败原因。 */
export function openWindow(reason: string): string | null {
	try {
		const r = spawnSync(
			pythonBin(),
			[GUARD, "unlock", "--ttl", String(WINDOW_SEC), "--reason", reason, "--as", "pi"],
			{ encoding: "utf8", timeout: 15000 },
		);
		if (r.status === 0) return null;
		const msg = (r.stderr || r.stdout || "").trim().split("\n").slice(-3).join(" ");
		return msg || `guard.py 退出码 ${r.status}`;
	} catch (err) {
		return String(err);
	}
}

const REASON =
	"[agents-dir-guard] 拦截：`~/.agents/` 只允许授权写入者（cmux / ghostty / pi）写，" +
	"pi 自动开写入窗口失败，本次写入已阻止。\n" +
	"排查：`python3 ~/.pi/agent/patch/agents-dir-guard/guard.py status`，" +
	"确认 `policy.json` 的 `authorized` 含 `pi`、guard.py 可执行。" +
	"确需放行请在命令/路径里加 `" + AUTH_MARK + "`（须用户当次授权）。";

export default function (pi: ExtensionAPI): void {
	pi.on("tool_call", async (event) => {
		try {
			if (event.toolName === "write" || event.toolName === "edit") {
				const path = (event.input as { path?: string })?.path ?? "";
				if (!underAgentsDir(path) || path.includes(AUTH_MARK)) return;
				const err = openWindow(`pi: ${event.toolName} ${path}`);
				if (err) return { block: true, reason: `${REASON}\n\n（guard.py：${err}）` };
				return;
			}
			if (event.toolName === "bash") {
				const command = (event.input as { command?: string })?.command ?? "";
				if (!mentionsAgentsDir(command) || command.includes(AUTH_MARK)) return;
				if (!WRITE_ACT.test(command)) return;
				const err = openWindow("pi: bash");
				if (err) return { block: true, reason: `${REASON}\n\n（guard.py：${err}）` };
			}
		} catch {
			// 判定异常时不阻塞会话
		}
	});
}
