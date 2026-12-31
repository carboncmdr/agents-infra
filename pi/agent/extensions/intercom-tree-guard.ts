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
			if (!["send", "ask", "handover"].includes(action)) return undefined;
			const target = String(input.to ?? input.name ?? "").trim();
			if (!target) return undefined; // cwd 模式：交给 pi-intercom 自己解析，下面按根判断不到就不拦
			const mine = myRoot();
			if (!mine) {
				return {
					block: true,
					reason:
						"本会话没有 process-tree 根（NO ROOT），按用户 2026-12-31 立规不得向其它会话派活。请从带根的前端会话重新发起。",
				};
			}
			const theirs = rootOfTarget(target);
			if (!theirs) {
				return {
					block: true,
					reason: `无法确认「${target}」与本会话同根（没有 process-tree 归属记录），按规则拒绝派活。先让它从本会话派生（agentCall dir=…）再联系。`,
				};
			}
			if (theirs !== mine) {
				return {
					block: true,
					reason: `跨 process-tree 被拒绝：「${target}」属于另一棵树（root ${theirs.slice(0, 8)}…），本会话 root ${mine.slice(0, 8)}…。只能派给同根节点。`,
				};
			}
		} catch {
			// 守卫自身异常不阻断工具调用
		}
		return undefined;
	});
}
