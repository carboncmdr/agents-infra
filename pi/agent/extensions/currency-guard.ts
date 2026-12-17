/**
 * 币种符号守卫（pi 端，回复后自动纠正 + 回执）。
 *
 * 立规：2026-11-04 用户「涉及金额一律写清币种」，2026-12-15 用户进一步要求**不用 `$`
 * 符号，改用字母 D 结尾的代码**——美元写 `USD`、港币写 `HKD`，`US$` / `HK$` / 裸 `$`
 * 三种带符号的写法一律弃用。原话：「涉及货币单位的时候不要用 $ 这个符号，而是用字母 D
 * 代替，比如港币用 HKD 而不是 HK$，美金用 USD 而不是 US$」。
 *
 * 为什么必须工具强制：金额的单位是「写顺手就写错」的高频动作——旧写法（`US$`）在两个
 * 月里已成肌肉记忆，光靠 AGENTS.md 里的一行字，改到第三次就会滑回旧形式；而金额是要发
 * 给用户、写进复盘与飞书的数字，单位写错直接影响可读性与专业度。
 *
 * 两层实现：
 *   ① 回复自动纠正（message_end）：`US$` / `HK$` / `USD$` / `HKD$` 当场改写成
 *      `USD ` / `HKD `——这是纯机械替换，不改变语义，所以直接改写（不打断用户）。
 *      代码块（``` 围栏内）跳过：那里是 shell 变量、模板语法、正则，`$` 不是货币。
 *   ② 回执 + 预防（before_agent_start）：本轮改过什么、哪里还剩裸 `$` 紧跟金额（无法
 *      从文本判断是美元还是港币，只能提示 AI 自己确认），都以 `display:false` 回执送进
 *      AI 下一轮上下文；同时把规则简版追加进系统提示（防上下文里那行字被读漏）。
 *
 * 局限（诚实）：只覆盖**回复**，不拦落盘文件（文件里 `US$` 出现在历史记录 / 外部引用
 * 中是合法的，硬拦会误伤）；文件侧靠 AGENTS.md 规则 + AI 自检。
 *
 * 关掉：`~/.pi/agent/state/currency-guard-off` 存在即停用。判定全程防御性 catch。
 */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const OFF_FILE = join(homedir(), ".pi", "agent", "state", "currency-guard-off");

/** 带币种符号的写法：US$ / HK$ / USD$ / HKD$（允许中间有空格）。 */
const SYMBOL_RE = /\b(USD|HKD|US|HK)\s*\$/gi;

/** 裸 `$` 紧跟金额：千分位、两位小数、三位以上整数（避开 LaTeX 的 `$2f^*$` 这类）。 */
const BARE_RE = /\$\s?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d{2}(?![0-9])|\d{3,})/g;

/** 管理提示：只在系统提示里没有时才追加（避免重复堆积）。 */
const BRIEF =
	"【币种只用字母代码（2026-11-04 立，2026-12-15 改写）】" +
	"金额一律写「货币代码 + 空格 + 数字」：美元 `USD 1,234.56`、港币 `HKD 9,876.54`。" +
	"`US$` / `HK$` / 裸 `$` 三种带符号的写法一律不用；外部原文引用与代码字符串里的 `$` 不受限。";

/** 待注入给 AI 的回执（下一轮 before_agent_start 消费，用户看不到）。 */
let pendingReminder: string | null = null;

function textOf(message: unknown): string {
	try {
		const content = (message as { content?: unknown })?.content;
		if (typeof content === "string") return content;
		if (!Array.isArray(content)) return "";
		return content
			.map((part) => {
				const p = part as { type?: string; text?: string };
				return p?.type === "text" && typeof p.text === "string" ? p.text : "";
			})
			.filter(Boolean)
			.join("\n");
	} catch {
		return "";
	}
}

function replaceText(message: unknown, text: string): unknown {
	const msg = message as { content?: unknown } & Record<string, unknown>;
	const content = msg.content;
	if (typeof content === "string") return { ...msg, content: text };
	if (!Array.isArray(content)) return message;
	let done = false;
	const parts = content.map((part) => {
		const p = part as { type?: string; text?: string };
		if (!done && p?.type === "text" && typeof p.text === "string") {
			done = true;
			return { ...p, text };
		}
		return part;
	});
	return { ...msg, content: parts };
}

/** 逐行处理，跳过 ``` 围栏内（代码里 `$` 不是货币）。 */
function rewrite(text: string): { text: string; fixed: Array<{ from: string; to: string }>; bare: string[] } {
	const fixed: Array<{ from: string; to: string }> = [];
	const bare: string[] = [];
	let inFence = false;
	const lines = text.split("\n").map((line) => {
		if (/^\s*(```|~~~)/.test(line)) {
			inFence = !inFence;
			return line;
		}
		if (inFence) return line;

		let out = line.replace(SYMBOL_RE, (whole: string, code: string) => {
			const to = `${code.toUpperCase()}D `;
			fixed.push({ from: whole, to });
			return to;
		});
		if (fixed.length > 0) out = out.replace(/\b(?:USD|HKD) {2,}/g, (m) => m.trimEnd() + " ");
		for (const m of out.matchAll(BARE_RE)) bare.push(m[0]);
		return out;
	});
	return { text: lines.join("\n"), fixed, bare };
}

export default function (pi: ExtensionAPI) {
	// ① 预防 + 回执注入
	pi.on("before_agent_start", async (event) => {
		try {
			const result: Record<string, unknown> = {};

			if (pendingReminder) {
				result.message = {
					customType: "currency-guard",
					content: pendingReminder,
					display: false,
				};
				pendingReminder = null;
			}

			const prompt = String((event as { systemPrompt?: unknown })?.systemPrompt ?? "");
			if (prompt && !prompt.includes("【币种只用字母代码")) {
				result.systemPrompt = `${prompt}\n\n${BRIEF}`;
			}

			return Object.keys(result).length > 0 ? result : undefined;
		} catch {
			// 注入失败不影响会话
		}
	});

	// ② 回复自动纠正 + 回执
	pi.on("message_end", async (event) => {
		try {
			if (existsSync(OFF_FILE)) return;
			const message = (event as { message?: { role?: string } })?.message;
			if (message?.role !== "assistant") return;

			const text = textOf(message);
			if (!text) return;

			const { text: cleaned, fixed, bare } = rewrite(text);
			if (fixed.length === 0 && bare.length === 0) return;

			const notes: string[] = ["【currency-guard 回执】"];
			if (fixed.length > 0) {
				const uniq = Array.from(new Set(fixed.map((f) => `${f.from} → ${f.to.trim()}`)));
				notes.push(`上一条回复里带 \`$\` 的币种写法已自动改写：${uniq.join("、")}。`);
			}
			if (bare.length > 0) {
				notes.push(
					`仍有裸 \`$\` 紧跟金额（${Array.from(new Set(bare)).slice(0, 4).join("、")}），无法从文本判断是美元还是港币——请确认后改成 \`USD\` / \`HKD\`。`,
				);
			}
			notes.push("用户 2026-12-15 立规：涉及货币单位不用 `$`，一律写字母代码（美元 `USD`、港币 `HKD`）。");
			pendingReminder = notes.join("\n");

			return fixed.length > 0 ? { message: replaceText(message, cleaned) } : undefined;
		} catch {
			// 判定异常时不阻塞会话
		}
	});
}
