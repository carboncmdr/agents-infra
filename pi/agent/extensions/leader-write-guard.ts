/**
 * leader-write-guard（2027-01-01 用户立规，工具强制）
 *
 * 规则：agentLeader / projLeader 只负责「派活给 Worker（agentWorker / projWorker-N）、管理 PR、合并、
 * 本地 main 快进同步、清 worktree」——**不亲自写代码**。代码改动必须由 Worker 在 worktree 里做。
 *
 * 判定：工具调用时的 cwd 所在 git 仓库当前分支是 `main`（= 主工作区 → Leader 角色）时，
 * 对 write / edit 到源码类文件（.swift/.c/.h/.m/.mm/.rs/.py/.sh/.ts/.js/.tsx/.jsx/.yml/.yaml/.toml
 * /.plist/.json/.pbxproj）拦截并提示改派 Worker。放行：`.md` 文档类、`tmp/` 目录下（临时产物）、
 * 以及显式逃生门（环境变量 PI_LEADER_WRITE_OK=1 或 文件 ~/.pi/agent/state/leader-write-allow）。
 * 例外/放行写入会在 reason 里说明。
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const CODE_EXT = /\.(swift|c|h|m|mm|rs|py|sh|ts|tsx|js|jsx|yml|yaml|toml|plist|json|pbxproj|entitlements|xcconfig)$/i;
const ALLOW_FILE = join(homedir(), ".pi", "agent", "state", "leader-write-allow");

function currentBranch(cwd: string): { branch: string; top: string } | undefined {
	try {
		const branch = execFileSync("git", ["-C", cwd, "rev-parse", "--abbrev-ref", "HEAD"], {
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 3000,
		})
			.toString()
			.trim();
		const top = execFileSync("git", ["-C", cwd, "rev-parse", "--show-toplevel"], {
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 3000,
		})
			.toString()
			.trim();
		return branch ? { branch, top } : undefined;
	} catch {
		return undefined;
	}
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event) => {
		try {
			const name = String((event as { toolName?: string }).toolName ?? "");
			if (name !== "write" && name !== "edit") return undefined;
			if (process.env.PI_LEADER_WRITE_OK === "1" || existsSync(ALLOW_FILE)) return undefined;
			const input = ((event as { input?: Record<string, unknown> }).input ?? {}) as Record<string, unknown>;
			const file = String(input.file_path ?? input.path ?? "").trim();
			if (!file) return undefined;
			if (!CODE_EXT.test(file)) return undefined; // 文档（.md 等）不拦
			const cwd = process.cwd();
			const git = currentBranch(cwd);
			if (!git || git.branch !== "main") return undefined; // 非 main 分支 = Worker worktree，放行
			const rel = relative(git.top, file.replace(/^~/, homedir())).replace(/\\/g, "/");
			if (rel.startsWith("tmp/") || rel.startsWith(".pi/")) return undefined; // 临时产物 / .pi 配置放行
			return {
				block: true,
				reason:
					`Leader 不亲自写代码（用户 2027-01-01 立规）：当前在 ${git.top} 的 main 主工作区，` +
					`不能 write/edit 源码文件「${rel}」。\n` +
					"正确做法：建 worktree（git -C <repo> worktree add ../<repo>-<事项> -b <分支>）→ " +
					"用 agentWake 起 <项目名>-projWorker-<编号>（或 agentWorker）→ 把任务派给该 Worker 去改。\n" +
					"Leader 只做：派活、管理 PR、合并、本地 main 快进同步、清 worktree。\n" +
					"（确需 Leader 直接改：用户当轮授权后 `export PI_LEADER_WRITE_OK=1` 或 touch " +
					ALLOW_FILE +
					"）",
			};
		} catch {
			// 守卫自身异常不阻断
		}
		return undefined;
	});
}
