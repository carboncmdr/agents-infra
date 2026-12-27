/**
 * DSML 输出护栏（2026-12-11 立，防「模型退化 → 巨型垃圾工具调用 → 会话被杀」）。
 *
 * 背景（2026-12-11 实录）：tokenplus 的 DeepSeek 模型在长上下文下把工具调用退化成
 * 纯文本闭合标签（`</invoke>` / `</parameter>` / `</function>` 无限重复），一次生成
 * 73.7 万字符的 bash 参数。pi 先被满屏垃圾流刷住，随后在开始执行该工具调用的瞬间
 * 被 SIGKILL（会话直接死掉）。这不是业务代码的问题，客户端能做的只有「尽早切断」。
 *
 * 两条防线：
 *   ① `message_update` 流式检测：单条 assistant 消息里闭合标签超过阈值 / 字符数超过
 *      阈值 → `ctx.abort()` 立即中止本轮（本次事故会在约 2KB 处被切断，而不是长到
 *      73 万字符）。
 *   ② `tool_call` 入口检测：bash / backgroundRun 的命令超过 120KB、或含成片闭合
 *      标签 → 直接 block，不执行。即使流式检测漏掉，垃圾参数也进不了 shell。
 *
 * 阈值刻意设得远高于正常文本（正常回复不会出现上百个 `</parameter>`、也不会有 300KB
 * 的单条消息），并且任何异常都 fail-open——护栏自身绝不能变成新的故障源。
 *
 * 总开关：`~/.pi/agent/state/dsml-guard-off`（存在即停用；排障时用）。
 * 日志：`~/.pi/agent/logs/dsml-guard.log`（只记计数与触发原因，不记正文）。
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const STATE_DIR = join(homedir(), ".pi", "agent", "state");
const OFF_FILE = join(STATE_DIR, "dsml-guard-off");
const LOG_DIR = join(homedir(), ".pi", "agent", "logs");
const LOG_FILE = join(LOG_DIR, "dsml-guard.log");

/** 单条 assistant 消息的字符数上限（≈75k token，低于常见 maxTokens 上限）。 */
const MSG_MAX_CHARS = 300_000;
/** 单条 assistant 消息里闭合标签的总数上限（正常文本不会出现上百个）。 */
const MSG_CLOSER_LIMIT = 120;
/** DSML 原生标记（｜DSML｜）在正文 / 思考里的出现次数上限。 */
const MSG_DSML_MARK_LIMIT = 60;
/** bash / backgroundRun 命令参数的长度上限。 */
const CMD_MAX_CHARS = 120_000;
/** bash / backgroundRun 命令参数里闭合标签的数量上限。 */
const CMD_CLOSER_LIMIT = 20;
/** 任意工具参数序列化后的兜底上限。 */
const ARGS_MAX_CHARS = 2_000_000;

const CLOSERS = ["</invoke>", "</parameter>", "</function>"] as const;
const DSML_MARK = "｜DSML｜";

interface MessageGuardState {
	chars: number;
	closers: number;
	marks: number;
	aborted: boolean;
}

function freshState(): MessageGuardState {
	return { chars: 0, closers: 0, marks: 0, aborted: false };
}

/** 统计 needle 在 text 中出现的次数（不重叠、非正则，成本线性）。 */
function countOf(text: string, needle: string): number {
	if (!text || !needle) return 0;
	let count = 0;
	let idx = 0;
	while ((idx = text.indexOf(needle, idx)) !== -1) {
		count += 1;
		idx += needle.length;
	}
	return count;
}

function countClosers(text: string): number {
	let n = 0;
	for (const tag of CLOSERS) n += countOf(text, tag);
	return n;
}

/** 只取流式事件的增量文本；没有 delta 的事件（start/end/done）返回空串。 */
function deltaOf(event: unknown): string {
	const ev = (event as { assistantMessageEvent?: { delta?: unknown } }).assistantMessageEvent;
	return typeof ev?.delta === "string" ? ev.delta : "";
}

function disabled(): boolean {
	try {
		return existsSync(OFF_FILE);
	} catch {
		return false;
	}
}

function appendLog(line: string): void {
	try {
		mkdirSync(LOG_DIR, { recursive: true });
		try {
			if (statSync(LOG_FILE).size > 2_000_000) renameSync(LOG_FILE, `${LOG_FILE}.1`);
		} catch {
			// 文件不存在 / 轮转失败：继续写，不阻塞
		}
		appendFileSync(LOG_FILE, `${new Date().toISOString()} ${line}\n`);
	} catch {
		// 日志失败不影响护栏
	}
}

export default function dsmlGuard(pi: ExtensionAPI): void {
	let state: MessageGuardState = freshState();

	pi.on("message_start", async (event) => {
		try {
			const role = (event.message as { role?: string } | undefined)?.role;
			if (role === "assistant") state = freshState();
		} catch {
			// 忽略
		}
	});

	// 每个 turn 开始时重置计数：即使某些 provider 不发 message_start，也不会把上一轮的
	// 计数带进下一轮（阈值远高于正常文本，重置只是防御）
	pi.on("turn_start", async () => {
		state = freshState();
	});

	pi.on("message_update", async (event, ctx) => {
		try {
			if (state.aborted || disabled()) return;
			const role = (event.message as { role?: string } | undefined)?.role;
			if (role !== "assistant") return;
			const delta = deltaOf(event);
			if (!delta) return;

			state.chars += delta.length;
			state.closers += countClosers(delta);
			state.marks += countOf(delta, DSML_MARK);

			let trigger = "";
			if (state.closers >= MSG_CLOSER_LIMIT) trigger = `closers=${state.closers}`;
			else if (state.marks >= MSG_DSML_MARK_LIMIT) trigger = `dsml_marks=${state.marks}`;
			else if (state.chars >= MSG_MAX_CHARS) trigger = `chars=${state.chars}`;
			if (!trigger) return;

			state.aborted = true;
			const sid = (() => {
				try {
					return ctx.sessionManager.getSessionId();
				} catch {
					return "?";
				}
			})();
			appendLog(
				`ABORT session=${sid} model=${process.env.PI_MODEL ?? "?"} ` +
					`trigger=${trigger} total_chars=${state.chars}`,
			);
			try {
				ctx.abort();
			} catch {
				// abort 失败也不抛出
			}
		} catch {
			// fail-open
		}
	});

	pi.on("tool_call", async (event, ctx) => {
		try {
			if (disabled()) return;
			const toolName = (event as { toolName?: string }).toolName ?? "";
			const input = (event as { input?: Record<string, unknown> }).input;
			if (!input) return;

			const sid = (() => {
				try {
					return ctx.sessionManager.getSessionId();
				} catch {
					return "?";
				}
			})();
			const model = process.env.PI_MODEL ?? "?";

			// 命令类工具：长度或 DSML 闭合标签异常 → 不执行
			if (toolName === "bash" || toolName === "backgroundRun") {
				const cmd = typeof input["command"] === "string" ? (input["command"] as string) : "";
				const closers = countClosers(cmd);
				if (cmd.length >= CMD_MAX_CHARS || closers >= CMD_CLOSER_LIMIT) {
					appendLog(
						`BLOCK session=${sid} model=${model} tool=${toolName} ` +
							`chars=${cmd.length} closers=${closers}`,
					);
					return {
						block: true,
						reason:
							"⛔ [dsml-guard] 工具参数异常（疑似模型输出退化：出现成片的 " +
							"`</invoke>` / `</parameter>` 闭合标签，或参数超过 120KB）。" +
							"本次调用未执行。请直接重新发起本轮；若连续出现，先用 /model 检查模型，" +
							"或稍后再试。",
					};
				}
			}

			// 任意工具的兜底：参数序列化后超过 2MB 一律不执行（正常工具不会这么大）
			let argsChars = 0;
			try {
				argsChars = JSON.stringify(input).length;
			} catch {
				argsChars = 0;
			}
			if (argsChars >= ARGS_MAX_CHARS) {
				appendLog(`BLOCK session=${sid} model=${model} tool=${toolName} args_chars=${argsChars}`);
				return {
					block: true,
					reason:
						`⛔ [dsml-guard] 工具参数过大（${argsChars} 字符，超过 2MB 兜底上限），` +
						"本次调用未执行。请重新发起；若重复出现请检查模型输出是否失控。",
				};
			}
		} catch {
			// fail-open
		}
	});
}
