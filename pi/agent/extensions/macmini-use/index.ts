/**
 * macmini-use：把重活分流到 macmini 的常驻算力机，给本机（用户正在用的 MacBook）减负。
 *
 * 2026-11-03 用户立：本机是 8 核 / 8GB 的 MacBook Air，用户此刻就在用它；macmini 是
 * 12 核 / 32GB 的常驻算力机；**2026-12-23 用户定调：macmini 是临时算力，像 worktree——用前按需推、用完清理，不是长期主体**——
 * 常驻的 Syncthing 共享已撤（`patch/macmini-mirror/push.py` 推、`clean.py` 清）；项目代码走 GitHub、各自 clone（见
 * `~/.pi/agent/docs/macmini-mirror.md`）。目标是「用户的日常操作要流畅」，所以：
 *
 *   ① **每轮触发判断**：`before_agent_start` 往系统提示里追加一段很短的「分流判断」
 *      要求——用户每下一条指令，AI 先花一秒判断里面的重活能不能放到 macmini，
 *      判断完直接做、不用问用户。文本基本固定（只有负载档位会变），缓存友好。
 *   ② **两条执行通道**：`macminiRun`（首选，cwd 自动映射到镜像路径、长任务可后台）
 *      与 `macminiStatus`（看两机负载）。比让模型手写 ssh 引号可靠得多。
 *   ③ **工具强制**：`tool_call` 拦下明显的重型本机命令（swift / cargo / go / cmake /
 *      make -j / ffmpeg / tesseract / whisper …，只收 macmini 接得住的类型），要求改用
 *      macminiRun；确需本机执行时命令末尾加 `# AI_LOCAL_OK: <理由>` 重发（逃生门，不是禁用）。
 *      **内存压力维度（2026-12-06 用户立）**：macOS 的 Jetsam 会因内存压力杀掉终端进程
 *      （cmux / Ghostty），所以每轮注入与本机命令闸门都同时看 `memory_pressure` 可用百分比
 *      与 swap 使用率；压力「重」时把中等内存命令（npm/pnpm 脚本、vite/tsc、node、xcodebuild、
 *      docker、Chrome headless …）也纳入拦截，并在任务进行中每 45 秒采样一次——压力升到「重」
 *      就发一条 steer 消息，要求立刻停掉本机重活、改用 macminiRun 重跑（中途迁移）。
 *   ④ **删除守护**：远端 `rm -rf` 会毁掉推过去的全局配置副本（`~/.pi/agent`）与私有内容（`~/.dev/private`），
 *      所以 `macminiRun` 里递归删除这两个目录默认拒绕（/tmp 除外），要删须带 `AI_REMOTE_RM_OK` 并说清理由。
 *      **git 不再限制（2026-11-05 用户立）**：`~/Developer` 不再同步、每台机器各自 clone，
 *      旧的「git 只读」前提（两边共写一份 `.git`）已消失——macmini 可以正常 fetch / pull /
 *      提交 / 推送；唯一保留的是团队通用的 remote main 锁定（改动走分支 + PR + CI，由
 *      `git-main-guard.ts` 两机一致拦住 main 上的 add / commit 与 push main）。
 *   ⑤ **夜间禁用（2026-12-07 用户立，2026-12-14 改时段）**：北京时间 01:00 – 08:00 禁止使用 macmini——
 *      `macminiRun` / `macminiStatus` / `ssh mac-mini …` / 本地 `macmini` CLI 一律拦下，
 *      只放行收尾既有任务的只读 / 停止操作（tail 日志、pgrep 探测、tmux kill-session）。
 *      同时每轮分流判断与内存压力提醒在夜间会改口「本机做或延后」，不再叫 AI 往 macmini 搬。
 *      判定纯函数在 nightgate.ts。
 *
 * 只在非 macmini 上生效（hostname 判定）：在 macmini 上「分流给自己」没有意义。
 * 判定逻辑在 classify.ts / remote.ts（纯函数，可单独测），本文件只做接线与 UI。
 */

import { cpus, loadavg } from "node:os";
import { resolve } from "node:path";
import { Type } from "typebox";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { LOCAL_MARK, REMOTE_RM_MARK, detectHeavy, detectMemoryHeavy, detectMirrorDelete, detectTaskSignals, isMacminiHost, pressureLevel } from "./classify.ts";
import { NIGHT_WINDOW_LABEL, inNightWindow, isCleanupOnly, nightNote } from "./nightgate.ts";
import { describePressure, readPressure } from "./pressure.ts";
import { STATUS_SCRIPT, buildScript, execRemote, launchRemote, mapPath } from "./remote.ts";
import { createIndicator } from "./status.ts";

/** 工具默认 / 最长同步等待（长任务请用 background）。 */
const DEFAULT_TIMEOUT_MS = 180_000;
const MAX_TIMEOUT_MS = 1_800_000;

/** 本机负载档位（只按 1 分钟 load / 核数粗分，够做分流判断即可）。 */
function localLoad(): { cores: number; level: "轻" | "中" | "重" } {
	const cores = Math.max(1, cpus().length);
	const perCore = (loadavg()[0] ?? 0) / cores;
	const level = perCore >= 0.8 ? "重" : perCore >= 0.4 ? "中" : "轻";
	return { cores, level };
}

/** 每轮追加进系统提示的分流判断（内容基本固定，避免破坏 prompt 缓存）。 */
function buildBrief(): string {
	const { cores, level } = localLoad();
	const sample = readPressure();
	const mem = pressureLevel(sample);
	// 夜间禁时段（2026-12-07 用户立）：分流建议必须改口，不能一边禁一边叫 AI 搬过去
	const night = inNightWindow();
	const splitLine = night
		? `- 分流（用 \`macminiRun\` 工具，别手写 ssh）：**现在是夜间禁时段，macmini 不可用——分流暂停**；重活延后到 08:00 之后，或先问用户要不要延后 / 接受本机慢跑。`
		: `- 分流（用 \`macminiRun\` 工具，别手写 ssh）：预计会占本机 CPU / 内存十几秒以上的编译 / 构建 / 测试套件 / 媒体转码 / 批量渲染 / 数据回测 / 大文件扫描 / 大下载；上面负载是「中 / 重」时把门槛再降，看着会跑一阵就分流。`;
	const memLine = night
		? `- **第二目标：减少本机资源压力，别让 macOS 把 cmux / Ghostty 终端进程杀掉（2026-12-06 用户立）**：现在是夜间禁时段，压力「中 / 重」时先把本机吃内存的活停掉、除几秒级命令外不跑；其余延后到 08:00 之后再用 macmini。`
		: `- **第二目标：减少本机资源压力，别让 macOS 把 cmux / Ghostty 终端进程杀掉（2026-12-06 用户立）**：内存压力「中」→ 中等内存的活（npm/pnpm 脚本、vite/tsc、node、xcodebuild、docker、Chrome headless）也往外推；「重」→ 除几秒级命令与必须本机的操作外一律走 macmini。**任务跑到一半也要随时看压力**：发现升到「重」就立刻停掉本机重活、用 macminiRun 重跑（能断点续跑就续，不能就整段搬），不要等它跑完。**收到内存压力提醒不需要回一段话确认**（「已检查」「没有后台任务」「无需迁移」之类）：直接按规则处理，没有本机重活就保持安静（2026-12-30 用户立，工具强制）。`;
	const closing = night
		? `- **夜间禁时段（${NIGHT_WINDOW_LABEL}）**：现在处于禁时段，macmini 不可用（守卫会拦 macminiRun / macminiStatus / ssh mac-mini / 本地 macmini CLI）；唯一例外是收尾禁时段前起的远端后台任务（tail 日志 / tmux kill-session 停任务）。`
		: `- 结论落到行动：分流时说一句「这个放 macmini 跑」；长任务用 \`macminiRun\` 的 background，稍后读日志把结果带回来。`;
	return `【macmini-use 分流判断（2026-11-03 用户立）】
用户正在用这台 ${cores} 核 / 8GB 的 MacBook（此刻负载「${level}」，${describePressure(sample)} → 内存压力「${mem}」）；macmini 是 12 核 x64 / 32GB 的常驻算力机，与本机共享 \`~/.pi/agent\` 与 \`~/.dev/private\`（项目代码走 GitHub、各自 clone）。**每条用户指令先花一秒判断「里面的重活要不要放 macmini」**，判断完直接执行、不要问用户——目的是保住用户本机的流畅度。
${splitLine}
${memLine}
- 留本机：几秒内结束的短命令；需要 GUI / VSCode / osascript / 焦点 / 剪贴板 / Keychain；需要 arm64 产物或本机 node_modules；git 写 / gh / 发版 / CI；操作未镜像路径（~/Downloads、/Volumes、~/Library、~/Key、~/.ssh）。
- 硬约束：只有 \`~/.pi/agent\` 与 \`~/.dev/private\` 在同步（改前需飞书快照、删根禁止）；项目代码走 GitHub，macmini 上是独立 clone；构建缓存导到 /tmp。
${closing}`;
}

/** 本机与 macmini 的负载概览文本。 */
async function statusText(): Promise<string> {
	const { cores, level } = localLoad();
	const sample = readPressure();
	const local = [
		`本机（MacBook）：${cores} 核 / 8GB，1 分钟负载档位「${level}」（load ${(loadavg()[0] ?? 0).toFixed(2)}）`,
		`本机内存：${describePressure(sample)} → 压力「${pressureLevel(sample)}」`,
	].join("\n");
	const res = await execRemote(STATUS_SCRIPT, { timeoutMs: 20_000 });
	if (res.code !== 0 || !res.stdout.trim()) {
		const why = res.timedOut ? "超时" : res.stderr.trim() || `ssh 退出码 ${res.code ?? "?"}`;
		return `${local}\nmacmini：连不上（${why}）——先按本机负载决定，重活仍可尝试分流并说明可能失败。`;
	}
	return `${local}\nmacmini：\n${res.stdout.trim()}`;
}

/** 结果截断：保留开头与结尾（长日志两头最重要）。 */
function trimOutput(text: string, max = 20_000): string {
	if (text.length <= max) return text;
	const head = 7_000;
	const tail = max - head - 200;
	return `${text.slice(0, head)}\n\n…（中间省略 ${text.length - head - tail} 字符）…\n\n${text.slice(-tail)}`;
}

/** 当前会话 id：随后台任务写到远端 owner 文件，recover 时据此只认领本会话的任务。 */
function sessionIdOf(ctx: ExtensionContext | undefined): string {
	try {
		return ctx?.sessionManager?.getSessionId?.() ?? "";
	} catch {
		return "";
	}
}

interface GitVerdict {
	blocked: boolean;
	hit?: string;
}

/**
 * 远端 git 写操作判定（2026-11-05 用户立：macmini 恢复正常 git 读写，git 写不再拦截）。
 *
 * 历史：旧版拦「一切 git 子命令」（包括 `git remote -v` / `git branch` / `git fetch` 这类只读），
 * 前提是「macmini 的 `.git` 与本机逐文件同步」——该前提已在 2026-11-05 架构改造后消失
 * （`~/Developer` 不再同步，每台机器各自 clone；`git-readonly-guard.ts` 已删除）。
 * 现在**完全放行**：macmini 可以 fetch / pull / 提交 / 推送，与团队普通仓库同样的约束
 * （remote main 锁定：改动走分支 + PR + CI，由 `git-main-guard.ts` 在两机一致拦住）。
 * 本函数保留为单一入口，将来若需再收紧（如只允许 fetch / pull）改这里即可。
 */
function checkGitWrite(_command: string): GitVerdict {
	return { blocked: false };
}

/** 命令里是否真的在打 macmini（`ssh mac-mini …` 或本地 `macmini` CLI，不走 macminiRun 的路径）。 */
function callsRemote(command: string): boolean {
	// 宽松匹配：`sh -c "ssh mac-mini …"` 这类间接调用也要拦住（夜里宁可变误拦）
	if (/(?:ssh|scp|sftp|rsync)\b[^\n]*\bmac-mini\b/.test(command) || /\bmac@mac-mini\b/.test(command)) return true;
	// 已知会 ssh 到 macmini 的脚本（macmini-models/check.py --ping 会在远端实测模型）
	if (/macmini-models\/check\.py[^\n]*--ping/.test(command)) return true;
	// 本地 macmini CLI（~/.local/bin/macmini，ssh 封装）：只认段首词，避免 grep 参数误报
	return command
		.split(/\s*(?:&&|\|\||;)\s*/)
		.some((seg) => /^(?:~\/\.local\/bin\/)?macmini(?:\s|$)/.test(seg.trim()));
}

const HEAVY_DENY = (label: string, segment: string) =>
	`[macmini-use] 已拦下这条本机命令：**${label}** 属于重型任务，默认应分流到 macmini。\n` +
	`命中片段：\`${segment}\`\n` +
	`本机是用户正在用的 8 核 / 8GB MacBook，macmini 是 12 核 / 32GB 的常驻算力机（两机共享 \`~/.pi/agent\` 与 \`~/.dev/private\`，项目代码走 GitHub）。\n` +
	`- 首选：改用 \`macminiRun\` 工具（cwd 自动映射到镜像路径；长任务传 background:true，之后 tail 日志取结果）。\n` +
	`- 确需在本机跑（产物必须 arm64 / 要操作本机路径 / 需要 GUI），在命令末尾加 \`# ${LOCAL_MARK}: <一句话理由>\` 重发，并在回复里向用户说明为什么留本机。\n` +
	`细则见 skill \`macmini-use\`。`;

const MEMORY_DENY = (label: string, segment: string, memLine: string) =>
	`[macmini-use] 已拦下这条本机命令：**${label}** 在内存压力「重」时不允许在本机跑（${memLine}）。\n` +
	`命中片段：\`${segment}\`\n` +
	`为什么拦：macOS 的 Jetsam 会因内存压力直接杀掉终端进程（cmux / Ghostty 被系统杀就是这么来的）。这类中等内存的活现在跑，等于把它们推向被杀的红线。\n` +
	(inNightWindow()
		? `- 但现在是${nightNote()}——macmini 夜间禁用，不能搬过去。先把本机吃内存任务停掉（backgroundStop / kill），这活延后到 08:00 之后再搬，或先问用户要不要延后 / 接受本机慢跑。\n`
		: `- 首选：改用 \`macminiRun\` 工具（长任务传 background:true）。\n` +
			`- 本机上还有没跑完的吃内存任务时，先停掉它（backgroundStop / kill），再把活整段搬到 macmini 重跑。\n`) +
	`- 确需在本机跑（几秒级 / 必须本机），在命令末尾加 \`# ${LOCAL_MARK}: <一句话理由>\` 重发。`;

const NIGHT_DENY = (target: string, now: number = Date.now()) =>
	`[macmini-use] 已拦下：**${target}**。\n` +
	`现在是${nightNote(now)}。用户 2026-12-07 立的规则（2026-12-14 改时段）：北京时间 01:00 – 08:00 **禁止使用 macmini**，夜里不往那台机器派活。\n` +
	`- 本轮的活改在本机做；重活安排到 08:00 之后，或先问用户要不要延后 / 接受本机慢跑。\n` +
	`- 唯一放行：收尾禁时段前已经跑起来的远端后台任务（tail 日志 / pgrep 探测 / tmux kill-session 停任务）。\n` +
	`- 这条规则没有 AI 端逃生门：夜间确实要用 macmini，只能由用户本人手敲 /macmini 或自己在终端操作；AI 不得加任何标记绕过。`;

/** 取消息里的纯文本（text part）。 */
function pressureTextOf(message: unknown): string {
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

/** 是否带非文本内容（工具调用 / 图片等）——有就不算「纯确认回复」。 */
function hasNonTextPart(message: unknown): boolean {
	try {
		const content = (message as { content?: unknown })?.content;
		if (!Array.isArray(content)) return false;
		return content.some((part) => {
			const t = (part as { type?: string })?.type;
			return t !== "text" && t !== "thinking";
		});
	} catch {
		return true;
	}
}

/** 把消息里第一个 text part 换成新文本（保持 role 不变）。 */
function pressureReplaceText(message: unknown, text: string): unknown {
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

/**
 * 是否是「内存压力提醒的纯确认回复」：短、无代码块、带确认句式 + 压力/后台任务话题。
 * 例如「已检查本会话：没有后台任务在运行……无需迁移」「明白，后续一律走 macmini」。
 * 正常任务汇报（带工具调用、长文或代码块）不会命中。
 */
function isPressureAck(text: string): boolean {
	const t = text.trim();
	if (!t || t.length > 800) return false;
	if (t.includes("```")) return false;
	const topic = /(内存压力|后台任务|重活|迁移|macmini)/i.test(t);
	if (!topic) return false;
	const strong =
		/(已检查|已确认|检查过了|没有后台任务|无后台任务|没有.{0,8}(本机重活|在跑|吃内存)|无需迁移|不用迁移|不需要迁移|暂无.{0,6}(需要|任务))/;
	const ackStart = /^(?:[-*•·\s]*)(?:已检查|已确认|收到|明白|了解|好的|没问题|已完成检查)/;
	return strong.test(t) || (ackStart.test(t) && /(提醒|规则|后续.{0,12}(一律)?走\s*macmini)/i.test(t));
}

export default function (pi: ExtensionAPI) {
	// macmini 上不启用：不能把活分流给自己
	if (isMacminiHost()) return;

	// 使用状态指示器：正在用 macmini 时，在输入框下方挂一行提示，用完即撤（见 status.ts）
	const indicator = createIndicator();

	// 中途迁移监视器（2026-12-06 用户立）：任务进行中每 45 秒采样一次内存压力，
	// 升到「重」就发一条 steer 消息（当前工具调用轮结束后、下一次 LLM 调用前送达），
	// 让 AI 不等任务跑完就停本机重活、搬到 macmini。
	const MIGRATE_COOLDOWN_MS = 6 * 60_000;
	let agentBusy = false;
	let lastPressure: ReturnType<typeof pressureLevel> = "轻";
	let lastWarnAt = 0;
	let monitor: ReturnType<typeof setInterval> | undefined;
	// 内存压力提醒的「不要回确认」守卫（2026-12-30 用户立，工具强制）：
	// 记录最近一次提醒时间，用于识别紧随其后的纯确认回复；回执下一轮只给 AI 看。
	let lastPressureNoticeAt = 0;
	let pendingPressureReceipt: string | null = null;

	function pressureSteer(): void {
		const sample = readPressure();
		const level = pressureLevel(sample);
		const now = Date.now();
		const escalated = level === "重" && lastPressure !== "重";
		lastPressure = level;
		if (!agentBusy || level !== "重") return;
		if (!escalated && now - lastWarnAt < MIGRATE_COOLDOWN_MS) return;
		lastWarnAt = now;
		const { level: cpuLevel } = localLoad();
		// 夜间禁时段（2026-12-07 用户立）：压力「重」仍要催停本机任务，但不能再叫 AI 往 macmini 搬
		const content = (inNightWindow()
			? `【macmini-use 中途迁移】${describePressure(sample)}、CPU 负载「${cpuLevel}」 → 本机内存压力已「重」，cmux / Ghostty 这类终端进程有被 macOS 杀掉的风险。\n` +
				`但现在是${nightNote()}，macmini 不可用。立刻处理：① 停掉本机上还在跑的吃内存任务（后台任务用 backgroundStop、前台进程 kill，本轮剩余的本机命令别再继续）；② 需要重跑的活延后到 08:00 之后再搬 macmini，或先问用户是否接受本机慢跑 / 延后；③ 不要为了腾内存去绕夜间守卫。`
			: `【macmini-use 中途迁移】${describePressure(sample)}、CPU 负载「${cpuLevel}」 → 本机内存压力已「重」，cmux / Ghostty 这类终端进程有被 macOS 杀掉的风险。\n` +
				`立刻处理：① 停掉本机上还在跑的吃内存任务（后台任务用 backgroundStop、前台进程 kill，本轮剩余的本机命令别再继续）；② 把同一件事改用 macminiRun 重跑（长任务加 background:true，之后 tail 日志）；能断点续跑就带断点参数，不能就整段搬；③ 接下来除几秒级命令与必须本机的操作，一律走 macmini。`) +
			`\n（不要专门回一段话确认本条——直接按上面处理；没有要迁移的本机重活就保持安静，继续原任务。）`;
		lastPressureNoticeAt = now;
		try {
			void pi
				.sendMessage(
					{
						customType: "macmini-use",
						display: false, // 只进 AI 上下文，不打扰用户界面
						content,
					},
					{ deliverAs: "steer", triggerTurn: true },
				)
				.catch(() => {
					// pi 正在退出等场景：忽略
				});
		} catch {
			// 同步异常：忽略
		}
	}

	pi.on("agent_start", async () => {
		agentBusy = true;
		if (monitor) return;
		monitor = setInterval(() => {
			try {
				pressureSteer();
			} catch {
				// 采样异常不影响会话
			}
		}, 45_000);
		// Node 的 Timeout 有 unref；类型擦除环境下没有就跳过（不影响功能，只是进程退出前多等一拍）
		(monitor as { unref?: () => void }).unref?.();
	});
	pi.on("agent_settled", async () => {
		agentBusy = false;
		// 一轮结束：前台调用必然已结束，清掉没销号的残留（tool_result 偶尔拿不到 toolCallId）
		indicator.settle();
	});

	pi.on("session_start", async (_event, ctx) => {
		indicator.attach(ctx);
		// /reload 重建扩展后 jobs 表是空的，远端任务还在跑：重新探测并登记，
		// 否则「using macmini」提示会消失（2026-12-07 用户实测反馈）。
		indicator.recover(ctx);
	});
	pi.on("session_shutdown", async () => {
		if (monitor) {
			clearInterval(monitor);
			monitor = undefined;
		}
		indicator.dispose();
	});
	// 工具调用结束 → 销掉前台使用登记（后台任务另有 trackJob 跟踪进程存活）
	pi.on("tool_result", async (event) => {
		try {
			const { toolCallId } = (event ?? {}) as { toolCallId?: string };
			if (toolCallId) indicator.end(toolCallId);
		} catch {
			// 防御性放行
		}
	});

	// ① 每轮注入分流判断；指令本身像重活时再补一条定向提醒（只给 AI 看）
	pi.on("before_agent_start", async (event) => {
		try {
			const { systemPrompt = "", prompt: userPrompt = "" } =
				(event ?? {}) as { systemPrompt?: string; prompt?: string };
			const result: Record<string, unknown> = {};

			const sample = readPressure();
			const memLevel = pressureLevel(sample);
			const signals = detectTaskSignals(userPrompt);
			const lines: string[] = [];

			if (pendingPressureReceipt) {
				lines.push(pendingPressureReceipt);
				pendingPressureReceipt = null;
			}
			if (memLevel !== "轻") {
				lastPressureNoticeAt = Date.now();
				lines.push(
					`【macmini-use 内存压力「${memLevel}」】${describePressure(sample)}。macOS 的 Jetsam 会因内存压力直接杀掉终端进程（cmux / Ghostty 被系统杀就是这么来的）。` +
						(memLevel === "重"
							? `本轮的活除几秒级命令与必须本机的操作外一律走 macminiRun；本机还有没跑完的吃内存任务就先停掉再搬。`
							: `中等内存的活（npm/pnpm 脚本、vite/tsc、jest/vitest、xcodebuild、docker、Chrome headless）优先放 macmini；几秒级短命令仍可本机。`) +
						`（收到本条不要专门回一段话确认——直接按规则处理即可，没有本机重活就保持安静。）`,
				);
			}

			if (signals.length > 0) {
				const { level } = localLoad();
				lines.push(
					`【macmini-use 触发】这条指令命中重型特征「${signals.join("、")}」，本机负载「${level}」、内存压力「${memLevel}」。` +
						`先判断一次：若预计占本机 CPU / 内存十几秒以上，直接用 macminiRun 分流（回复里说一句「这个放 macmini 跑」）；` +
						`若其实是几秒的短命令、或必须本机（GUI / arm64 产物 / 本机依赖），就本机跑，不要为了分流而分流。`,
				);
			}

			if (lines.length > 0) {
				result.message = {
					customType: "macmini-use",
					display: false, // 只进 AI 上下文，界面上不显示
					content: lines.join("\n"),
				};
			}

			if (!systemPrompt.includes("【macmini-use 分流判断")) {
				result.systemPrompt = `${systemPrompt}\n\n${buildBrief()}`;
			}

			return Object.keys(result).length > 0 ? result : undefined;
		} catch {
			// 注入失败不影响会话
		}
	});

	// ⑥ 纯确认回复守卫（2026-12-30 用户立，工具强制）：收到内存压力提醒后，AI 常回一段
	// 「已检查…没有后台任务…无需迁移…后续走 macmini」的说明——用户不需要这类提示。
	// 这里把紧随提醒之后的纯确认回复整条隐去（留零宽占位，界面上不可见），并给 AI
	// 下一轮投一条 display:false 回执纠正；正常任务汇报（带工具调用 / 长文 / 代码块）不动。
	pi.on("message_end", async (event) => {
		try {
			const message = (event as { message?: { role?: string; content?: unknown } })?.message;
			if (message?.role !== "assistant") return;
			if (Date.now() - lastPressureNoticeAt > 10 * 60_000) return;
			const rawText = pressureTextOf(message);
			if (!rawText) return;
			if (hasNonTextPart(message)) return; // 带工具调用的回复不是纯确认
			if (isPressureAck(rawText)) {
				pendingPressureReceipt =
					"【macmini-use 回执】你上一轮只是用一段话确认内存压力提醒（如「已检查，没有后台任务，无需迁移」），这类确认已被隐去。" +
					"用户 2026-12-30 立规：收到内存压力提醒不需要回提示说明——直接按规则处理（有本机重活就停并搬 macmini；没有就继续当前任务或保持安静），不要在回复里复述检查结果。";
				return { message: pressureReplaceText(message, "\u200b") };
			}
		} catch {
			// 判定异常时不阻塞会话
		}
	});

	// ③ 本机重型命令闸门（bash 与 backgroundRun 两条路径都盖）
	pi.on("tool_call", async (event, ctx) => {
		try {
			const { toolName, toolCallId, input } = event as {
				toolName?: string;
				toolCallId?: string;
				input?: { command?: string };
			};
			// 使用 macmini 的工具调用：登记前台使用状态（结束时由 tool_result 销号）
			if (toolName === "macminiRun" || toolName === "macminiStatus") {
				// 夜间禁用（2026-12-07 用户立，2026-12-14 改时段）：北京时间 01:00 – 08:00 不往 macmini 派活；
				// 只放行收尾既有任务的只读 / 停止操作（tail 日志、pgrep 探测、tmux kill-session）。
				const cmd = String((input as { command?: string } | undefined)?.command ?? "");
				if (
					inNightWindow() &&
					!(toolName === "macminiRun" && isCleanupOnly(cmd))
				) {
					return {
						block: true,
						reason: NIGHT_DENY(
							toolName === "macminiRun" ? "macminiRun（往 macmini 派活）" : "macminiStatus（查看 macmini 负载）",
						),
					};
				}
				indicator.attach(ctx);
				indicator.begin(toolCallId ?? `anon-${Date.now()}`);
				return;
			}
			if (toolName !== "bash" && toolName !== "backgroundRun") return;
			const command = input?.command ?? "";
			if (!command) return;
			// 直接 `ssh mac-mini …` / 本地 `macmini …` 也是在用 macmini：夜间同样拦，其余情况亮指示器
			if (callsRemote(command)) {
				if (inNightWindow() && !isCleanupOnly(command)) {
					return {
						block: true,
						reason: NIGHT_DENY("bash 里直接调用 macmini（ssh mac-mini / 本地 macmini CLI）"),
					};
				}
				indicator.attach(ctx);
				indicator.begin(toolCallId ?? `anon-${Date.now()}`);
			}
			if (command.includes(LOCAL_MARK)) return;
			const hit = detectHeavy(command);
			if (hit) return { block: true, reason: HEAVY_DENY(hit.label, hit.segment) };
			// 内存压力「重」：中等内存命令也不许在本机跑（2026-12-06 用户立）
			const sample = readPressure();
			if (pressureLevel(sample) === "重") {
				const memHit = detectMemoryHeavy(command);
				if (memHit) {
					return { block: true, reason: MEMORY_DENY(memHit.label, memHit.segment, describePressure(sample)) };
				}
			}
		} catch {
			// 判定异常时不阻塞会话（与其它守卫一致）
		}
	});

	// ② 远端执行工具
	pi.registerTool({
		name: "macminiRun",
		label: "在 macmini 上执行",
		description:
			"在 macmini（12 核 x64 / 32GB 常驻算力机）上执行命令，用来把重活从本机分流出去：编译 / 构建 / 测试套件 / 转码 / 批量渲染 / 数据回测 / 大文件扫描 / 大下载。" +
			"cwd 传本机会话里的路径即可，自动映射成 macmini 的镜像路径（/Users/xhq → /Users/mac）；产物写进 `~/.pi/agent` 或 `~/.dev/private` 会同步回本机（改前需快照）；写在 `~/Developer` 下**不会**回流——项目代码走 GitHub，需要产物就落 /tmp 再 scp，或按流程提交推送。" +
			"长任务传 background:true——它在 macmini 上开一个**独立 tmux 会话**跑（2026-11-16 用户立规：后台进程一律在 tmux 里跑，SSH / 终端断了任务也不丢），返回日志路径后，再用本工具执行 tail 取进度 / 结果。" +
			"远端前置：x64 / 32GB；2026-11-05 架构改造后项目代码走 GitHub（`~/Developer` 不再同步），只有 `~/.pi/agent` 与 `~/.dev/private` 双向同步——这两个目录允许改删内容但必须先做飞书快照，且目录根本身禁止删除；其余路径的递归删除默认被拒。" +
			"几秒就能结束的短命令不要用它（SSH 往返更慢），留本机 bash 即可。" +
			"北京时间 01:00 – 08:00 是夜间禁时段（2026-12-07 用户立，2026-12-14 改时段）：此间不得使用 macmini，守卫会拦下；本机执行或延后到 08:00 之后，仅收尾既有后台任务（tail 日志 / tmux kill-session）放行。",
		promptSnippet: "在 macmini 算力机上跑重活（构建 / 转码 / 回测 / 长任务），给本机减负",
		promptGuidelines: [
			"Use macminiRun（而不是本机 bash）执行重型、长耗时任务：编译 / 构建 / 测试套件 / 媒体转码 / 批量渲染 / 数据回测 / 大文件扫描 / 大下载；几秒内结束的短命令仍用本机 bash。",
			"本机内存压力「中 / 重」时（swap 高、可用内存低）也用它把中等内存的活（npm/pnpm 脚本、vite/tsc、node、xcodebuild、docker、Chrome headless）分流出去——保护 cmux / Ghostty 不被 macOS 杀掉；任务跑到一半压力升高时，先停掉本机重活再用本工具重跑（能断点续跑就续）。",
			"北京时间 01:00 – 08:00 不要用 macmini（夜间禁时段，2026-12-07 用户立、2026-12-14 改时段，守卫会拦）：本轮的活在本机做，重活延后到 08:00 之后或先问用户；只有收尾禁时段前起的远端后台任务（tail 日志 / tmux kill-session）可以。",
		],
		parameters: Type.Object({
			command: Type.String({ description: "要在 macmini 上执行的 shell 命令（原样执行，不需要自己加 ssh）" }),
			cwd: Type.Optional(
				Type.String({ description: "工作目录，传本机路径即可（自动映射 /Users/xhq → /Users/mac）；默认当前会话工作目录" }),
			),
			timeout_ms: Type.Optional(
				Type.Number({ description: `同步等待上限，默认 ${DEFAULT_TIMEOUT_MS}；超过建议用 background:true` }),
			),
			background: Type.Optional(Type.Boolean({ description: "后台跑（在 macmini 上开独立 tmux 会话 + /tmp/macmini-jobs 日志），立即返回日志路径" })),
			label: Type.Optional(Type.String({ description: "任务标签（background 时写进远端启动信息，便于识别）" })),
		}),
		async execute(_toolCallId, params, signal, _onUpdate, ctx: ExtensionContext) {
			indicator.attach(ctx);
			const command = String(params.command ?? "").trim();
			if (!command) {
				return { content: [{ type: "text", text: "[macmini-use] command 为空：没有可执行的内容。" }], isError: true, details: {} };
			}
			const sessionCwd = ctx?.cwd ?? process.cwd();
			const rawCwd = String(params.cwd ?? sessionCwd);
			const resolvedCwd = rawCwd.startsWith("/") || rawCwd.startsWith("~")
				? rawCwd
				: resolve(sessionCwd, rawCwd);
			const mapped = mapPath(resolvedCwd);
			const mirroredNote = mapped.mirrored
				? ""
				: `\n[macmini-use] 注意：\`${mapped.remote}\` 不在两机镜像范围内，macmini 上看到的是它自己的目录（不是本机这份数据的副本）。`;

			// 远端 git 操作：2026-11-05 起不拦（macmini 各自 clone，可正常读写；remote main 锁定由 git-main-guard 管）
			const git = checkGitWrite(command);
			if (git.blocked) {
				return {
					content: [
						{
							type: "text",
							text:
								`[macmini-use] 已拒绝：远端命令包含 git 写操作（${git.hit ?? "git"}）。\n` +
								`团队口径（2026-11-05）：**git 写 / 发版一律在本机做**——两机各自 clone 同一批仓库，但提交、PR、打 tag 只需要一个权威源，两边同时写会把历史分叉。\n` +
								`macmini 现在能正常读仓库（status / diff / log / fetch 都行），请你把改动拿回本机走 add → commit → PR。`,
						},
					],
					isError: true,
					details: {},
				};
			}

			// 远端递归删除：默认拒绝（删除会经镜像同步到本机）
			if (!command.includes(REMOTE_RM_MARK)) {
				const del = detectMirrorDelete(command, mapped.remote);
				if (del) {
					return {
						content: [
							{
								type: "text",
								text:
									`[macmini-use] 已拦截远端递归删除：\`${del.segment}\`\n` +
									`以下目标不在允许范围内：\`${del.targets.join(" ")}\`\n` +
									`规则（2026-11-05 架构改造后）：/tmp 可自由删；\`~/.pi/agent\` 与 \`~/.dev/private\` ` +
									`允许改删里面的内容（改前快照由 snapshot-guard 强制），**但两个目录根本身永远不许删**；` +
									`其余路径（含项目目录）维持默认拒绝。\n` +
									`- 临时文件请放 /tmp 再删（/tmp 不在同步范围内）；\n` +
									`- 确需删其它路径时，在命令里带上 \`# ${REMOTE_RM_MARK}\` 重试，并在回复里向用户说明删什么、为什么。`,
							},
						],
						isError: true,
						details: {},
					};
				}
			}

			const script = buildScript(mapped.remote || null, command);

			if (params.background) {
				const job = await launchRemote(script, String(params.label ?? ""), sessionIdOf(ctx));
				// 后台任务在工具调用返回后仍占着 macmini：登记存活跟踪，跑完自动撤指示器
				if (!job.error) indicator.trackJob({ id: job.jobId, scriptPath: job.scriptPath });
				if (job.error) {
					return {
						content: [{ type: "text", text: `[macmini-use] 后台启动失败：\n${trimOutput(job.error, 4000)}` }],
						isError: true,
						details: {},
					};
				}
				return {
					content: [
						{
							type: "text",
							text:
								`[macmini-use] 已在 macmini 后台启动 ${job.jobId}${job.pid ? `（PID ${job.pid}）` : ""}\n` +
								`tmux 会话：${job.session}（想实时看输出：ssh mac-mini 'tmux attach -t ${job.session}'）\n` +
								`cwd：${mapped.remote || "(远端 $HOME)"}\n` +
								`日志：${job.logPath}\n` +
								`取进度 / 结果：再调 macminiRun 执行 \`tail -n 60 ${job.logPath}\`（进程还在跑时只显示已有输出；看是否结束：\`pgrep -f ${job.scriptPath} >/dev/null && echo running || echo done\`）。` +
								`停任务：\`ssh mac-mini 'tmux kill-session -t ${job.session}'\`。` +
								mirroredNote,
						},
					],
					details: { jobId: job.jobId, pid: job.pid, logPath: job.logPath },
				};
			}

			const timeoutMs = Math.min(
				MAX_TIMEOUT_MS,
				Math.max(5_000, Number(params.timeout_ms) || DEFAULT_TIMEOUT_MS),
			);
			const res = await execRemote(script, { timeoutMs, signal });
			const out = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join("\n--- stderr ---\n");
			const unreachable = res.code === 255 || /ssh: (?:connect to host|Could not resolve hostname)/i.test(res.stderr);
			const header =
				`[macmini] cwd=${mapped.remote || "(远端 $HOME)"}  用时 ${(res.durationMs / 1000).toFixed(1)}s  ` +
				`退出码 ${res.code ?? "?"}` +
				(res.timedOut ? "（已超时，远端进程可能仍在跑；长任务请用 background:true）" : "") +
				(unreachable
					? "\n[macmini-use] 连不上 macmini（网络 / Tailscale？）。先 `ssh mac-mini 'echo ok'` 确认；确需继续可改在本机执行，并在命令末尾加 `# AI_LOCAL_OK: <理由>`。"
					: "");
			return {
				content: [{ type: "text", text: `${header}\n${trimOutput(out) || "(无输出)"}${mirroredNote}` }],
				isError: res.code !== 0,
				details: { code: res.code, timedOut: res.timedOut, durationMs: res.durationMs },
			};
		},
	});

	pi.registerTool({
		name: "macminiStatus",
		label: "macmini 负载",
		description:
			"查看本机（MacBook，8 核 / 8GB）与 macmini（12 核 x64 / 32GB）的实时负载、可用磁盘、占 CPU 的进程，用来判断重活该不该分流。几秒返回。北京时间 01:00 – 08:00（夜间禁时段）不可用。",
		parameters: Type.Object({}),
		async execute(_toolCallId, _params, _signal, _onUpdate, ctx: ExtensionContext) {
			indicator.attach(ctx);
			const text = await statusText();
			return { content: [{ type: "text", text: trimOutput(text, 8000) }], details: {} };
		},
	});

	// 用户手动入口：/macmini status | /macmini <命令> | /macmini bg <命令>
	pi.registerCommand("macmini", {
		description: "在 macmini 上跑命令：/macmini status 看两机负载；/macmini <命令> 远端执行；/macmini bg <命令> 后台执行",
		handler: async (args, ctx: ExtensionContext) => {
			// 夜间禁时段（2026-12-07 用户立）：用户手敲 /macmini 是他本人的明确操作，照常执行
			// （守卫约束的是 AI 自主使用）；只提醒一句当前时间，避免误以为守卫失灵。
			if (inNightWindow()) {
				ctx.ui.notify(`注意：现在是${nightNote()}。你手动发起的本次照常执行；AI 在禁时段内不会自主使用 macmini。`, "warning");
			}
			// 用户手敲 /macmini 也是一次「正在使用 macmini」：挂出指示器，执行完就撤
			indicator.attach(ctx);
			const useId = `cmd-${Date.now()}`;
			indicator.begin(useId);
			try {
				await runMacminiCommand((args ?? "").trim(), ctx);
			} finally {
				indicator.end(useId);
			}
		},
	});

	/** `/macmini` 的执行体（指示器的 begin / end 由命令处理函数统一收口）。 */
	async function runMacminiCommand(raw: string, ctx: ExtensionContext): Promise<void> {
		const cwdRemote = mapPath(ctx?.cwd ?? process.cwd()).remote;
		if (raw === "" || raw === "status") {
			ctx.ui.notify(trimOutput(await statusText(), 4000), "info");
			return;
		}
		if (raw.startsWith("bg ")) {
			const job = await launchRemote(buildScript(cwdRemote, raw.slice(3).trim()), "slash-command", sessionIdOf(ctx));
			// 后台任务同样登记存活跟踪（跑完自动撤指示器）
			if (!job.error) indicator.trackJob({ id: job.jobId, scriptPath: job.scriptPath });
			ctx.ui.notify(
				job.error
					? `后台启动失败：${job.error}`
					: `已在 macmini 后台启动 ${job.jobId}${job.pid ? `（PID ${job.pid}）` : ""}\n日志：${job.logPath}`,
				job.error ? "error" : "info",
			);
			return;
		}
		const res = await execRemote(buildScript(cwdRemote, raw), { timeoutMs: DEFAULT_TIMEOUT_MS });
		const out = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join("\n--- stderr ---\n");
		ctx.ui.notify(
			trimOutput(
				`[macmini] cwd=${cwdRemote}  用时 ${(res.durationMs / 1000).toFixed(1)}s  退出码 ${res.code ?? "?"}\n${out || "(无输出)"}`,
				4000,
			),
			res.code === 0 ? "info" : "error",
		);
	}
}
