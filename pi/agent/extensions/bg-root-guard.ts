/**
 * 不带 process-tree 根（tree-root）的后台进程禁止使用（2026-12-30 用户立，工具强制）。
 *
 * 起因（2026-12-30 实测）：派单的 cmux-projLeader 是 tmux 里裸起的老会话（启动命令没有
 * `env PI_PROCESS_ROOT=…` 前缀、tmux 会话环境里也没有该变量，原前端根已退出）。按 12-28
 * 规则 tmux 会话不自立为根 → 它 `myTreeRoot` 为空 → 它派出的 3 个 worker 也继承不到根，
 * 节点文件一个都没写，footer 里三个 worker 全显示「未归属」——既看不出归属，也不会被
 * 随树收尾清理。
 *
 * 规则：**没有 tree-root 的会话，禁止启动任何后台进程**（`backgroundRun`、`macminiRun`
 * 的 `background:true`、`agentWake`、`agentCall`、`bash` 里自起 tmux 会话）。根解析不
 * 出来说明这条链已经是断的，继续派生只会生出一串「未归属」孤儿节点；正确做法是由带根的
 * 前端会话（不在 tmux 里的那个）重新发起。
 *
 * 根怎么判（与 agent-call.ts 的 session_start 口径一致）：
 *   ① 环境变量 PI_PROCESS_ROOT（旧名 PI_TREE_ROOT / PI_CHAIN_ROOT 兼容）非空 → 用它；
 *   ② 在 tmux 里（TMUX 非空）又没有继承到根 → 空（不自立为根）；
 *   ③ 不在 tmux 里（前端直接跑的会话）→ 自己就是根（session-id）。
 *
 * 没有 AI 端逃生门：根缺失不是「这次特殊」，是链路断了，要修的是重新从根会话发起。
 * 判定全程防御性 catch：守卫自身失灵时不阻塞会话（与其它 guard 一致）。
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** 本会话 session-id（session_start 时记录）。 */
let mySessionId = "";

/** 本会话的 tree-root：解析不出返回空串（空 = 禁止后台进程）。 */
export function currentTreeRoot(sessionId: string): string {
	const inherited = (
		process.env.PI_PROCESS_ROOT ??
		process.env.PI_TREE_ROOT ??
		process.env.PI_CHAIN_ROOT ??
		""
	).trim();
	if (inherited) return inherited;
	if (process.env.TMUX) return "";
	return sessionId || (process.env.PI_SESSION_ID ?? "").trim();
}

/** 会创建后台进程的工具（整工具拦）。 */
const ALWAYS_BLOCKED_TOOLS = new Set(["backgroundRun", "agentWake", "agentCall"]);

/** bash 里自起 tmux 会话（绕过工具直接 spawn 后台 pi 会话 / 后台命令）。 */
const TMUX_NEW_SESSION = /\btmux\s+(?:new-session|new)\b/;

const DENY = (toolName: string) =>
	`[bg-root-guard] 拦截：本会话没有 process-tree 根（tree-root），禁止启动后台进程——` +
	`${toolName} 需要带根才能用（2026-12-30 用户立规：不带 root 的后台进程禁止使用）。\n` +
	`原因：本会话在 tmux 里（TMUX 已设置）却没有继承到 PI_PROCESS_ROOT（旧名 PI_TREE_ROOT / ` +
	`PI_CHAIN_ROOT），按 12-28 规则 tmux 会话不自立为根。此时拉起的子进程只会是一串「未归属」孤儿节点，` +
	`既看不出归属、也不会随树收尾清理。\n` +
	`正确做法：\n` +
	`  1. 不要在这个会话里起后台进程 / 派单；\n` +
	`  2. 回到带根的前端会话（用户直接交互、不在 tmux 里的那个 pi 会话）重新发起（agentWake / ` +
	`backgroundRun 从那边调用会自动带上 PI_PROCESS_ROOT）；\n` +
	`  3. 停掉这个无根会话（或让它收尾）后重开。\n` +
	`没有逃生标记：根缺失说明进程树链路断了，只能从根会话重来。`;

export default function bgRootGuard(pi: ExtensionAPI) {
	pi.on("session_start", async (_event, ctx) => {
		try {
			mySessionId = String(ctx.sessionManager.getSessionId() ?? "");
		} catch {
			mySessionId = "";
		}
		if (currentTreeRoot(mySessionId)) return;
		try {
			ctx.ui.notify(
				"[bg-root-guard] 本会话解析不出 process-tree 根（tree-root）：后台进程工具（backgroundRun / " +
					"macminiRun background:true / agentWake / agentCall / 自起 tmux 会话）已禁用。请回到带根的前端会话重新发起。",
				"warn",
			);
		} catch {
			// 通知失败不影响会话
		}
	});

	pi.on("tool_call", async (event) => {
		try {
			const toolName = String((event as { toolName?: string }).toolName ?? "");
			const input = ((event as { input?: Record<string, unknown> }).input ?? {}) as Record<string, unknown>;
			let wouldSpawn = false;
			if (ALWAYS_BLOCKED_TOOLS.has(toolName)) {
				wouldSpawn = true;
			} else if (toolName === "macminiRun") {
				wouldSpawn = input.background === true;
			} else if (toolName === "bash") {
				const command = String(input.command ?? "");
				if (TMUX_NEW_SESSION.test(command)) wouldSpawn = true;
			}
			if (!wouldSpawn) return;
			if (currentTreeRoot(mySessionId)) return;
			return { block: true, reason: DENY(toolName) };
		} catch {
			// 判定异常时不阻塞会话（与其它守卫一致）
		}
	});

	// 每轮注入简短提醒（预防 > 拦截），写法与 bg-tmux-guard 一致：只追加带哨兵的一段。
	const BRIEF = [
		"【后台进程必须带 process-tree 根（2026-12-30 用户立规）】",
		"没有 tree-root（`PI_PROCESS_ROOT` 继承而来）的会话禁止使用后台进程：`backgroundRun`、`macminiRun` 的 `background:true`、`agentWake`、`agentCall`、`bash` 里自起 tmux 会话都会被 `bg-root-guard` 拦下。",
		"在 tmux 里、又没继承到 `PI_PROCESS_ROOT` 的会话 = 无根，不能自封为根、也不能再派生节点——回到带根的前端会话（不在 tmux 里的那个）重新发起。",
	].join("\n");

	pi.on("before_agent_start", async (event) => {
		try {
			const systemPrompt = String((event as { systemPrompt?: string }).systemPrompt ?? "");
			if (systemPrompt.includes("【后台进程必须带 process-tree 根")) return undefined;
			return { systemPrompt: `${systemPrompt}\n\n${BRIEF}` };
		} catch {
			// 注入失败不影响会话
		}
	});
}
