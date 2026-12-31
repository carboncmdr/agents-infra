/**
 * intercom-tree-guard（2026-12-31 用户立规，工具强制）
 *
 * 背景：`agentCall` / `agentWake` 走 agent-call.ts 的跨树校验（只能派给同根节点），
 * 但 pi-intercom 自带的 `intercom` 工具（send / ask / handover）完全绕过那层校验——
 * 于是可以给「不在这棵树里」的会话派活，等于把规则绕开。
 *
 * 本守卫在 `intercom` 工具的 send / ask / handover 调用前做同根判定：
 *   - 本会话的根：PI_PROCESS_ROOT（含旧名）或自己的节点记录
 *   - 目标的根：state/process-trees/pi-<名字>.json（tmux 名）或 <名字>.json 的 root 字段
 *   - 目标查不到根记录（无法证明同根）→ 拒绝（宁严不松）
 *   - 根不同 → 拒绝
 * 只读操作（list / status / pending / reply）不拦。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const TREE_DIR = join(homedir(), ".pi", "agent", "state", "process-trees");
const LEGACY_TREE_DIR = join(homedir(), ".pi", "agent", "state", "trees");

type NodeRec = { root?: string; kind?: string; peer?: string };

function readJson(file: string): NodeRec | undefined {
	try {
		return JSON.parse(readFileSync(file, "utf8")) as NodeRec;
	} catch {
		return undefined;
	}
}

/** 目标别名 / session-id → tree-root（查不到返回 undefined）。 */
function rootOfTarget(target: string): string | undefined {
	const name = String(target ?? "").trim();
	if (!name) return undefined;
	const candidates = [
		join(TREE_DIR, `pi-${name}.json`),
		join(TREE_DIR, `${name}.json`),
		join(LEGACY_TREE_DIR, `pi-${name}.json`),
		join(LEGACY_TREE_DIR, `${name}.json`),
	];
	for (const file of candidates) {
		if (!existsSync(file)) continue;
		const rec = readJson(file);
		const root = String(rec?.root ?? "").trim();
		if (root) return root;
	}
	// 名字可能是 session-id 前缀：扫一遍
	try {
		const names = readdirSync(TREE_DIR);
		for (const file of names) {
			if (!file.endsWith(".json") || !file.startsWith(name)) continue;
			const rec = readJson(join(TREE_DIR, file));
			const root = String(rec?.root ?? "").trim();
			if (root) return root;
		}
	} catch {
		// 目录不存在：视为查不到
	}
	return undefined;
}

function myRoot(): string {
	return (
		process.env.PI_PROCESS_ROOT ??
		process.env.PI_TREE_ROOT ??
		process.env.PI_CHAIN_ROOT ??
		""
	).trim();
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event) => {
		try {
			if (String((event as { toolName?: string }).toolName ?? "") !== "intercom") return undefined;
			const input = ((event as { input?: Record<string, unknown> }).input ?? {}) as Record<string, unknown>;
			const action = String(input.action ?? "");
			// 2026-12-31 用户定稿：派活入口统一到 agentCall / agentWake。
			// intercom 的 send / ask / handover 一律拒绝（只保留 list / status / pending / reply 这些查询与答复动作），
			// 避免出现第二条绕过同根校验的通道。
			if (!["send", "ask", "handover"].includes(action)) return undefined;
			return {
				block: true,
				reason:
					"intercom 的 send / ask / handover 已停用：派活统一走 agentCall（mode=send 通知、mode=ask 等回复）；" +
					"离线会话用 agentWake（带 dir）唤醒。intercom 仅保留 list / status / pending / reply 这些查询与答复动作。",
			};
		} catch {
			// 守卫自身异常不阻断工具调用
		}
		return undefined;
	});
}
