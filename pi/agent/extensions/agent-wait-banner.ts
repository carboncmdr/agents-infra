/**
 * 会话「还有后台活动」期间的红色提醒（pi 端扩展）。
 *
 * 背景（2026-10-09 用户立规，全局 ~/.pi/agent/AGENTS.md「会话间协作」节）：等待其它
 * 智能体回复时，会话容易被误认为「任务已全部完成」——用户实测差点关掉会话。规则：
 * 还有后台活动时，界面上要能提醒用户别关会话（文案：「Background tasks running: N.
 * Please wait!」——首字母大写、带运行中任务数；2026-12-04 起状态栏文案统一英文；
 * 2026-12-27 用户要求首字母大写并写明有几个任务在运行）。
 *
 * ## 2026-10-11 重做（用户反馈后的第三版行为）
 *
 * 旧版（判定精化版）的两个动作被用户指出四个问题：
 *   - 动作 ①：等待窗口内的收尾消息自动加「消息首行大红横幅」；
 *   - 动作 ②：等待窗口内在编辑器上方挂红色 widget。
 *   问题 1：有内容正在动态输出时，提醒是多余的（用户看得到活动、不会关窗口）；
 *   问题 2：输出完了、任务真正结束，提醒还挂着——根因是旧版清窗只认 role=user 的
 *     message_start，而 intercom 回信以 custom message 注入、不触发该事件，
 *     于是 send 窗口永不关闭、横幅一直补（用户看到「永不消失」的现场）；
 *   问题 3：文案「正在等待其它智能体回复中」不够严谨（实际场景还涉及后台任务）；
 *   问题 4：提醒位置可以换（footer / 动态栏都可以）。
 *
 * 本版行为：
 *   - **显示位置：footer 状态行**（`ctx.ui.setStatus`）——轻量、不占正文与编辑器
 *     空间、随状态撤销；**不再向消息内容注入任何横幅**（消息里不再有红字）。
 *   - **显示时机：仅在「还有未完活动」且「会话静止（不在干活）」时显示**——
 *     agent 干活期间（agent_start..agent_settled）隐藏（用户看着输出、不需要提醒），
 *     停下后若仍有活动则显示；活动全部结束立即撤下。
 *   - **活动来源**（任一成立即视为「还有后台进程在运行」）：
 *       1) send 类委派（`agentCall` mode=send / `intercom` action=send|handover）
 *          发出后未收到回信；
 *       2) ask 类调用（`agentCall` 默认 / `intercom` action=ask）阻塞中；
 *       3) 其它扩展上报的活跃活动（pi.events 事件 `agent-wait-banner:activity`，
 *          载荷 `{ source: string, active: boolean }`）——项目扩展可用它把自家
 *          后台任务接进提醒（当前接入：trading-agent 的 `backgroundRun`）。
 *   - **清窗**：
 *       - 用户输入（message_start role=user）→ 全部清空（自愈兜底）；
 *       - send 类消息写明「无需回复」（无需回信）→ 不点亮提醒（主动判断，见文末修订）；
 *       - send 窗口超时（默认 15 分钟，见文末 2026-10-12 修订）→ 自动撤销；
 *       - intercom 回信到达（会话条目出现新的 `custom_message` / `intercom_message`）
 *         → 按条数销掉 send 窗口（旧版漏掉的正是这条）；
 *       - 委派工具本身失败（tool_result isError：目标不存在等）→ 撤销对应窗口；
 *       - ask 结束（tool_execution_end）→ 清对应 ask。
 *
 * ## 2026-12-16 修订（ask 超时后继续等，并点名对方）
 *
 * 用户反馈：`agentCall` 的 ask 超时（默认 150 秒）后 footer 提醒立刻消失，但对方其实
 * 还在干活、随时会回信——用户差点以为没事了就把窗口关掉。要求：这种「仍在等回复」的
 * 状态要常驻，并写明在等谁（如 `waiting for Atlas response...`）。
 * 本版：
 *   1) ask 类调用以「超时」结束时不再销窗，转为 late-wait 窗口（记录对方名，参与 footer）；
 *   2) footer 有具名等待对象时显示 `waiting for <名字> response...`，否则用通用文案；
 *   3) late-wait 只在「收到 intercom 回信」或 60 分钟上限（`PI_LATE_WAIT_TTL_MS` 可调）
 *      时撤销——**用户输入不再清它**（否则用户一提问提醒就消失，等于没有提醒）。
 *
 * ## 2026-12-04 修订（提醒样式：红方块 → 红色字体）
 *
 * 用户反馈：footer 状态行左右各三个红方块 emoji 太占空间，要求改成红色字体即可。
 * 本版把 `BANNER_TEXT` 收敛为纯文案（不带 emoji），渲染时用主题的 error 色套红字体。
 *
 * 注意：pi 扩展在会话启动时加载——已在运行的会话仍持旧版，本次修正在下一个新会话生效。
 *
 * ## 2026-10-12 修订（主动判断 + send 窗口加超时）
 *
 * 用户反馈：fire-and-forget 的 send 类委派（发出时已说明「无需回复」）等不到回信时，
 * 提醒会一直挂在 footer——用户等了一下午，被误导以为还有后台进程在跑。用户定调：
 * **没有真实待办，提醒就不应该存在——应该主动判断出来、主动撤销**。本版两条改动：
 *   1) **主动判断**：send 类委派的消息里写明「无需回复」（fire-and-forget 标记，
 *      匹配见 `isNoReplyMessage`）→ 不点亮提醒（本来就没有要等的东西）；需要
 *      回信的正常点亮，收到回信/用户输入/委派失败照旧立即撤销。
 *   2) **兜底超时**：send 窗口最长保留 15 分钟（`PI_WAIT_BANNER_TTL_MS` 可覆盖），
 *      超时自动撤销（防「标记写漏或无法判断」时长期误报）。
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/** subagent chain 状态文件（agent-call.ts 写入；2026-12-28 链条隔离）。 */
const CHAIN_STATE = join(homedir(), ".pi", "agent", "state", "subagent-chains.json");

interface ChainStateFile {
	sessions: Record<string, { root: string; cwd?: string; updatedAt: number }>;
	/** tmux 会话名 → chain 根。 */
	tmux: Record<string, string>;
	/** tmux 会话名 → 该 tmux 里实际跑的会话 id（用来区分「前端会话」与「tmux 里起的会话」）。 */
	hosted?: Record<string, string>;
}

function readChainState(): ChainStateFile {
	try {
		const raw = JSON.parse(readFileSync(CHAIN_STATE, "utf8")) as Partial<ChainStateFile>;
		return { sessions: raw.sessions ?? {}, tmux: raw.tmux ?? {}, hosted: raw.hosted ?? {} };
	} catch {
		return { sessions: {}, tmux: {} };
	}
}

function writeChainState(state: ChainStateFile): void {
	try {
		writeFileSync(CHAIN_STATE, JSON.stringify(state, null, 2));
	} catch {
		// 写不进去只影响归属登记的持久化，不影响本次显示
	}
}

/**
 * 归属证据（2026-12-28 用户提出：这 5 个后台会话本来就该解析成「本前端开的」）：
 * 在候选前端会话的记录里搜两种可直接验证的痕迹——
 *   ① 显式 tmux 拉起：`new-session ... pi-<别名>`；
 *   ② 通过 agentCall / agentWake 拉起：参数里出现 `"name":"<别名>"`。
 * 命中即认为该前端是这个后台会话的发起方（chain 根）。
 */
async function spawnEvidence(
	pi: { exec: (cmd: string, args: string[], options?: Record<string, unknown>) => Promise<{ code: number }> },
	frontEndId: string,
	alias: string,
): Promise<boolean> {
	const file = sessionFileOf(frontEndId);
	if (!file) return false;
	// 证据必须落在**工具调用**上，不能是正文里提到过的字样（否则容易误判）：
	//   ① bash 里显式拉起：同一行出现 "name":"bash" 与 `-s pi-<别名>`
	//   ② agentCall / agentWake 的参数：同一行出现 "arguments" 与 `"name":"<别名>"`
	const patterns = [
		`"name"\s*:\s*"bash".*-s pi-${alias}([^a-zA-Z0-9-]|$)`,
		`"arguments".*"name"\s*:\s*"${alias}"`,
	];
	for (const pattern of patterns) {
		try {
			const r = await pi.exec("grep", ["-qE", pattern, file], { timeout: 5_000 });
			if (r.code === 0) return true;
		} catch {
			// grep 不可用或文件读不了 → 这条证据不成立
		}
	}
	return false;
}

/**
 * 找到某个会话的 JSONL 记录文件（`~/.pi/agent/sessions/<cwd-slug>/<ts>_<id>.jsonl`）。
 * 只用于「任务相似度」归属推断，不读内容做汇报。
 */
function sessionFileOf(sessionId: string): string | undefined {
	try {
		const root = join(homedir(), ".pi", "agent", "sessions");
		for (const dir of readdirSync(root)) {
			const full = join(root, dir);
			let files: string[] = [];
			try {
				files = readdirSync(full);
			} catch {
				continue;
			}
			const hit = files.find((f) => f.endsWith(".jsonl") && f.includes(sessionId));
			if (hit) return join(full, hit);
		}
	} catch {
		// 读不到就当没有记录
	}
	return undefined;
}

/** 从会话记录文件名里取完整 ULID（intercom list 只给 8 位短 id，短 id 会撞车）。 */
function fullSessionIdOf(shortId: string): string {
	const path = sessionFileOf(shortId);
	const hit = path ? /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/.exec(path) : null;
	return hit?.[1] ?? shortId;
}

/** 取会话的「任务指纹」：开头几条用户的 / 跨会话注入的文本，归一成 token 集合。 */
function taskTokensOf(sessionId: string): Set<string> {
	const tokens = new Set<string>();
	const path = sessionFileOf(sessionId);
	if (!path) return tokens;
	let raw = "";
	try {
		raw = readFileSync(path, "utf8");
	} catch {
		return tokens;
	}
	const texts: string[] = [];
	for (const line of raw.split("\n").slice(0, 60)) {
		if (!line.trim()) continue;
		try {
			const entry = JSON.parse(line) as {
				type?: string;
				customType?: string;
				content?: unknown;
				message?: { role?: string; content?: unknown };
			};
			if (entry.type === "custom_message" && entry.customType === "intercom_message") {
				if (typeof entry.content === "string") texts.push(entry.content);
			} else if (entry.type === "message" && entry.message?.role === "user") {
				const content = entry.message.content;
				if (typeof content === "string") texts.push(content);
				else if (Array.isArray(content)) {
					for (const part of content) {
						const text = (part as { text?: unknown })?.text;
						if (typeof text === "string") texts.push(text);
					}
				}
			}
		} catch {
			// 单行坏掉就跳过
		}
		if (texts.join("").length > 1200) break;
	}
	const text = texts.join(" ").toLowerCase();
	// token：拉丁词 + 中文 bigram（粗粒度但足够区分「改名 / 名册 / 发版 / ci」这类任务主题）
	for (const word of text.match(/[a-z][a-z0-9_.-]{2,}/g) ?? []) tokens.add(word);
	const cjk = text.replace(/[^\u4e00-\u9fff]/g, " ");
	for (const run of cjk.split(/\s+/)) {
		for (let i = 0; i + 1 < run.length; i += 1) tokens.add(run.slice(i, i + 2));
	}
	return tokens;
}

/** 余弦相似度（token 集合）。 */
function similarity(a: Set<string>, b: Set<string>): number {
	if (a.size === 0 || b.size === 0) return 0;
	let shared = 0;
	for (const token of a) if (b.has(token)) shared += 1;
	return shared / Math.sqrt(a.size * b.size);
}

/** pi-intercom CLI（与 agent-call.ts 同一探测顺序）。 */
function findIntercomCli(): string {
	const fromEnv = process.env.PI_INTERCOM_CLI;
	if (fromEnv) return fromEnv;
	const candidate = join(homedir(), ".pi", "agent", "npm", "node_modules", ".bin", "pi-intercom");
	if (existsSync(candidate)) return candidate;
	return "pi-intercom";
}


/** footer 状态行的 key（多扩展共用 footer，各自占一段）。 */
const STATUS_KEY = "agent-wait-banner";
/** 任务明细小部件（编辑器下方，一行一个任务；setStatus 只有一行放不下明细）。 */
const WIDGET_KEY = "agent-wait-banner-tasks";
/** 其它扩展上报活动的 pi.events 事件名（载荷 { source, active }）。 */
const ACTIVITY_EVENT = "agent-wait-banner:activity";
/**
 * 提醒文案（状态栏统一英文，2026-12-04 用户立）。
 * 2026-12-04 用户再立：不再用红方块 emoji 填充（太占半行空间），改为红色字体。
 * 2026-12-27 用户立：首字母大写、写明运行中的任务数、简洁（`Background task(s) running: N. Please wait!`）。
 */
/**
 * send 类委派窗口的最长保留时间：超过仍未收到回信就自动撤销。
 * 目的（2026-10-12 用户定调）：没有真实待办时提醒不应存在——fire-and-forget 委派
 * 无人回信时不能让提醒一直误导用户。可用 PI_WAIT_BANNER_TTL_MS 覆盖（毫秒）。
 */
const SEND_TTL_MS = Number(process.env.PI_WAIT_BANNER_TTL_MS) || 15 * 60_000;
/**
 * ask 超时后「继续等对方回信」窗口的上限（默认 60 分钟，`PI_LATE_WAIT_TTL_MS` 可覆盖）。
 * 比 send 窗口长：这类等待有明确对象、对方正在干活，短了就会在对方开会/长任务时误撤。
 */
const LATE_WAIT_TTL_MS = Number(process.env.PI_LATE_WAIT_TTL_MS) || 60 * 60_000;

/** 该调用是否属「send 类委派」：发出后等对方回信（不阻塞）。 */
function isSendLike(toolName: string, input: Record<string, unknown>): boolean {
	if (toolName === "agentCall") return input.mode === "send";
	if (toolName === "intercom") return input.action === "send" || input.action === "handover";
	return false;
}

/** 该调用是否属「ask 类调用」：阻塞式等待回复（结束后即结窗）。 */
function isAskLike(toolName: string, input: Record<string, unknown>): boolean {
	if (toolName === "agentCall") return input.mode !== "send"; // 默认（未传 mode）= ask
	if (toolName === "intercom") return input.action === "ask";
	return false;
}

/** 等待对象的显示名：`agentCall` 用 name、`intercom` 用 to，取不到就退回 "peer"。 */
function peerLabel(input: Record<string, unknown>): string {
	const raw = input.name ?? input.to;
	const text = typeof raw === "string" ? raw.trim() : "";
	return text || "peer";
}

/** ask 结果是否为「等回复超时」——超时说明对方还没回，需要继续等。 */
function isAskTimeoutText(text: string): boolean {
	return /超时|timed out|timeout/i.test(text);
}

/**
 * send 类委派是否「无需回信」（fire-and-forget）——消息里写明「无需回复」等标记即视为
 * 没有要等的东西，不点亮提醒（2026-10-12 用户定调：没有真实待办，提醒就不应该存在）。
 */
function isNoReplyMessage(input: Record<string, unknown>): boolean {
	const msg = typeof input.message === "string" ? input.message : "";
	if (!msg) return false;
	const zh = /(无需|不用|不必|不需要)[^。\n]{0,6}(回复|回信|进一步动作)/;
	const en = /no need to reply|no reply (needed|required|expected)|do not reply|don'?t reply/i;
	return zh.test(msg) || en.test(msg);
}

export default function agentWaitBanner(pi: ExtensionAPI) {
	// ---- 活动状态 ----
	/** 未收到回信的 send 类委派（toolCallId → 发出时刻；Map 迭代序 = 发出序）。 */
	const pendingSends = new Map<string, number>();
	/** ask 类调用阻塞中（toolCallId）。 */
	const pendingAsks = new Set<string>();
	/**
	 * ask 超时后仍在等回信的窗口（toolCallId → { peer, since }）。
	 * 与 pendingSends 的区别：这是「调用已经返回、但对方还没回」的状态（2026-12-16）。
	 */
	const pendingLateWaits = new Map<string, { peer: string; since: number }>();
	/** 外部上报的活跃活动来源 → 该来源的运行中任务数（未提供 count 时按 1 计）。 */
	const activeSources = new Map<string, number>();
	/** 各来源上报的具体任务标签（2026-12-28：footer 要能看出是什么任务）。 */
	const sourceLabels = new Map<string, string[]>();
	/** 本会话的 subagent chain 根（2026-12-28 链条隔离：footer 只显示同 chain 的后台会话）。 */
	let myChainRoot = "";
	/** agent 是否在干活（agent_start..agent_settled 之间）。 */
	let busy = false;
	/** 最近一次事件里的 ctx（供事件总线回调与兜底轮询使用）。 */
	let latestCtx: ExtensionContext | undefined;
	/**
	 * 其它仍在运行的 pi 会话（tmux 会话 `pi-*`，排除 `pi-bg-*` 后台任务与自身所在会话）。
	 * 2026-12-27 用户立：后台 pi-session 也要提示；2026-12-28 再改：**要写出具体在干什么**，
	 * 光报「pi session」不算任务——标签取该会话所在目录名（worktree / 项目名，和 worktree 命名同口径）。
	 */
	let backgroundSessionItems: Array<{ session: string; label: string }> = [];
	/** 归属解析不出来的后台会话（作为异常重点汇报，绝不混进「本前端的会话」列表）。 */
	let backgroundChainAnomalies: string[] = [];

	const hasActivity = (): boolean =>
		pendingSends.size > 0 ||
		pendingAsks.size > 0 ||
		pendingLateWaits.size > 0 ||
		activeSources.size > 0 ||
		backgroundSessionItems.length > 0 ||
		backgroundChainAnomalies.length > 0;

	/** 运行中的后台任务数：外部上报的计数 + 未回信的 send 委派 + 阻塞中的 ask。 */
	const runningTaskCount = (): number => {
		let count = pendingSends.size + pendingAsks.size;
		for (const n of activeSources.values()) count += n;
		return count;
	};

	/**
	 * 状态行文案：写明运行中的任务数（首字母大写、简洁）；
	 * 有具名等待对象（ask 超时后仍在等回信）时点名并附上任务数。
	 */
	const bannerText = (): string => {
		const count = runningTaskCount();
		const peers = [...new Set([...pendingLateWaits.values()].map((entry) => entry.peer))];
		let taskPart: string;
		if (peers.length === 0) {
			taskPart =
				count === 0
					? ""
					: count === 1
						? "Background task running: 1. Please wait!"
						: `Background tasks running: ${count}. Please wait!`;
		} else {
			const named = `Waiting for ${peers.join(", ")} response...`;
			taskPart = count > 0 ? `${named} (+${count} background ${count === 1 ? "task" : "tasks"})` : named;
		}
		const sessionCount = backgroundSessionItems.length;
		const sessionPart =
			sessionCount > 0
				? sessionCount === 1
					? "Background session running: 1. Please wait!"
					: `Background sessions running: ${sessionCount}. Please wait!`
				: "";
		if (taskPart && sessionPart) return `${taskPart} ${sessionPart}`;
		return taskPart || sessionPart;
	};

	/**
	 * 统计仍在运行的其它 pi 会话（2026-12-27 用户立：footer 也要提示后台 pi-session）。
	 * 口径：tmux 会话名 `pi-*`，排除 `pi-bg-*`（backgroundRun 任务，另有任务计数）与自身所在会话。
	 * 不读任何会话内容，只数个数。
	 */
	/** 该目录当前所在分支（读不到 / 非 git 目录返回空串）。 */
	const currentBranch = async (dir: string): Promise<string> => {
		if (!dir) return "";
		try {
			const r = await pi.exec("git", ["-C", dir, "branch", "--show-current"], { timeout: 3_000 });
			return r.code === 0 ? String(r.stdout ?? "").trim() : "";
		} catch {
			return "";
		}
	};

	const refreshBackgroundSessions = async (): Promise<void> => {
		// `/reload` 之后可能没有 session_start 事件，myChainRoot 会一直是空——空值会让「只显示本链」
		// 变成「什么都不显示」。这里按需兜一次：有 ctx 就现算，算不出来就不做过滤（宁可多显示）。
		if (!myChainRoot) {
			try {
				const id = String(latestCtx?.sessionManager?.getSessionId?.() ?? "");
				myChainRoot = (process.env.PI_CHAIN_ROOT ?? "").trim() || id;
			} catch {
				myChainRoot = "";
			}
		}
		try {
			const r = await pi.exec(
				"tmux",
				["list-panes", "-a", "-F", "#{session_name}\t#{pane_current_path}\t#{session_attached}"],
				{ timeout: 5_000 },
			);
			const rows =
				r.code === 0
					? String(r.stdout ?? "")
							.split("\n")
							.map((line) => line.trim())
							.filter(Boolean)
					: [];
			let own = "";
			if (process.env.TMUX) {
				try {
					const o = await pi.exec("tmux", ["display-message", "-p", "#S"], { timeout: 5_000 });
					if (o.code === 0) own = String(o.stdout ?? "").trim();
				} catch {
					// 忽略：取不到自身会话名就不排除
				}
			}
			const state = readChainState();
			const candidates: Array<{ session: string; path: string }> = [];
			for (const row of rows) {
				const [session, path, attachedRaw] = row.split("\t");
				if (!session || !session.startsWith("pi-") || session.startsWith("pi-bg-") || session === own) continue;
				const attached = Number.parseInt(attachedRaw ?? "0", 10) || 0;
				if (attached > 0) continue;
				candidates.push({ session, path: path ?? "" });
			}
			// 2026-12-28 用户立：**归属未登记 = 异常**，必须先明确归属、再按归属显示（不能「不确定就放行」）。
			// 解析：tmux 名 `pi-<别名>` → intercom 会话列表里匹配别名拿 session id → 查它登记的 chain 根；
			// 若它自己也没登记（功能上线前起好的历史会话）就当场补登记为「自己是根」（独立成链），写回状态并
			// 给用户一条一次性说明；完全解析不出来的（没注册到 intercom）单独告警、暂不显示。
			// chain 根只能是前端会话：能沿 root 上溯到一个「不是 tmux 起出来的」会话才算真归属。
			const tmuxBackedRoots = new Set(Object.values(state.tmux));
			// 「本身跑在 tmux 里」的会话 id 集合（区分前端会话与 tmux 起来的会话）。
			const tmuxHostedIds = new Set(Object.values(state.hosted ?? {}));
			const topRootOf = (id: string): string => {
				let current = id;
				for (let i = 0; i < 8; i += 1) {
					const record = state.sessions[current];
					if (!record || record.root === current) return current;
					current = record.root;
				}
				return current;
			};
			// 需要（重新）解析归属的：没有记录的；以及之前解析到「tmux 起的会话」上的（链条本身没前端根，
			// 属于未归属/解析错误，允许重新解析，2026-12-28）。
			const unregistered = candidates.filter((c) => {
				const known = state.tmux[c.session];
				if (!known) return true;
				return tmuxBackedRoots.has(topRootOf(known)) && !(myChainRoot && known === myChainRoot);
			});
			if (unregistered.length > 0) {
				let listed: Array<{ name?: string; id?: string; cwd?: string }> = [];
				try {
					const r = await pi.exec(findIntercomCli(), ["list", "--json"], { timeout: 15_000 });
					if (r.code === 0) {
						listed =
							(JSON.parse(String(r.stdout ?? "{}")) as {
								sessions?: Array<{ name?: string; id?: string; cwd?: string }>;
							}).sessions ?? [];
					}
				} catch {
					// 列不出来：本轮跳过，下一轮再试
				}
				const resolved: string[] = [];
				const resolvedDetail: string[] = [];
				const unresolved: string[] = [];
				for (const candidate of unregistered) {
					const alias = candidate.session.slice("pi-".length);
					// 解析顺序（2026-12-28 修正：同名多开时要能对上）：
					// 1) 名字 + cwd 都唯一匹配；2) 只按 cwd 唯一匹配；3) 只按名字唯一匹配；否则视为解析失败。
					const byName = listed.filter((item) => item.name === alias || (item.id ?? "").startsWith(alias));
					const byCwd = listed.filter((item) => item.cwd === candidate.path);
					const both = byName.filter((item) => item.cwd === candidate.path);
					const match =
						both.length === 1
							? both[0]
							: byCwd.length === 1
								? byCwd[0]
								: byName.length === 1
									? byName[0]
									: undefined;
					if (!match?.id) {
						unresolved.push(candidate.session);
						continue;
					}
					const fullId = fullSessionIdOf(match.id);
					let root = state.sessions[fullId]?.root ?? "";
					// 已有记录但链条顶端不是前端（挂在 tmux 起的会话上）→ 视为错误归属，清空重解析。
					if (root && tmuxBackedRoots.has(topRootOf(root))) root = "";
					if (!root) {
						// ① 先查发起证据：哪个前端会话的记录里出现过「拉起这个 tmux 会话 / agentCall 它的
						// 别名」——这是最硬的归属依据（用户 2026-12-28 指出这 5 个本来就是本前端开的）。
						const alias = candidate.session.slice("pi-".length);
						for (const [candidateId, record] of Object.entries(state.sessions)) {
							if (record.root !== candidateId || candidateId === fullId) continue; // 只看前端（自根）
							if (await spawnEvidence(pi, candidateId, alias)) {
								root = candidateId;
								state.sessions[fullId] = { root, cwd: candidate.path, updatedAt: Date.now() };
								resolvedDetail.push(`${candidate.session} ↔ chain ${root.slice(0, 8)}…（发起证据命中）`);
								break;
							}
						}
					}
					if (!root) {
						// 没有登记 → 不能自己当根（chain 根只能是前端会话，2026-12-28 用户立）。
						// 改用**任务相似度**：拿它的任务指纹与已知前端会话（自己就是根的那些）比，
						// 取相似度最高者；要求分数够高且与第二名有明显差距，否则仍判异常。
						const targetTokens = taskTokensOf(fullId);
						const targetBranch = await currentBranch(candidate.path);
						const scored: Array<{ root: string; score: number; detail: string }> = [];
						for (const [candidateId, record] of Object.entries(state.sessions)) {
							if (candidateId === fullId) continue;
							if (record.root !== candidateId) continue; // 只看前端（自根）
							// 上下文相似度（2026-12-28 用户建议）：任务指纹之外，再加「同一项目目录 /
							// 同一分支 / 同一 cwd」这几项可验证的上下文信号。
							let context = 0;
							const detail: string[] = [];
							const candidateCwd = record.cwd ?? "";
							if (candidateCwd && candidate.path && candidateCwd === candidate.path) {
								context += 0.5;
								detail.push("same-cwd");
							} else if (candidateCwd && candidate.path && (candidate.path.startsWith(candidateCwd) || candidateCwd.startsWith(candidate.path))) {
								context += 0.3;
								detail.push("same-project");
							}
							if (targetBranch) {
								const candidateBranch = await currentBranch(candidateCwd);
								if (candidateBranch && candidateBranch === targetBranch) {
									context += 0.15;
									detail.push("same-branch");
								}
							}
							const taskScore = similarity(targetTokens, taskTokensOf(candidateId));
							const score = Math.min(1, taskScore + context);
							if (score > 0) scored.push({ root: candidateId, score, detail: [...detail, `task=${taskScore.toFixed(2)}`].join(",") });
						}
						scored.sort((a, b) => b.score - a.score);
						const best = scored[0];
						const second = scored[1];
						const decisive = best && best.score >= 0.45 && (!second || best.score - second.score >= 0.1);
						if (!decisive) {
							unresolved.push(
								`${candidate.session}（上下文+任务相似度不足${best ? `，最高 ${best.score.toFixed(2)} ${best.detail}` : ""}）`,
							);
							continue;
						}
						root = best.root;
						state.sessions[fullId] = { root, cwd: candidate.path, updatedAt: Date.now() };
						resolvedDetail.push(`${candidate.session} ↔ chain ${root.slice(0, 8)}…（${best.detail}）`);
					}
					state.tmux[candidate.session] = root;
					state.hosted = { ...(state.hosted ?? {}), [candidate.session]: fullId };
					resolved.push(`${candidate.session} → ${root === myChainRoot ? "本 chain" : `chain ${root.slice(0, 8)}…`}`);
				}
				writeChainState(state);
				if (resolved.length > 0 && latestCtx) {
					try {
						const detail = resolvedDetail.length > 0 ? `\n依据：${resolvedDetail.join("；")}` : "";
						latestCtx.ui.notify(`[chain] 已补齐 ${resolved.length} 个后台会话的归属：${resolved.join("；")}${detail}`, "info");
					} catch {
						// 通知失败不影响显示
					}
				}
				if (unresolved.length > 0 && latestCtx) {
					try {
						latestCtx.ui.notify(
							`[chain] 仍有 ${unresolved.length} 个后台会话无法解析归属（未注册到 intercom）：${unresolved.join("、")}`,
							"warn",
						);
					} catch {
						// 同上
					}
				}
			}
			const items: Array<{ session: string; label: string }> = [];
			const chainAnomalies: string[] = [];
			for (const candidate of candidates) {
				const sessionRoot = state.tmux[candidate.session];
				if (!sessionRoot) {
					// 归属解析不出来 = 异常，重点汇报；绝不作为「本前端的会话」列出。
					chainAnomalies.push(candidate.session);
					continue;
				}
				const top = topRootOf(sessionRoot);
				const belongsToMe = myChainRoot && (sessionRoot === myChainRoot || top === myChainRoot);
				// 只隐藏「确实属于另一个**前端**」的会话；上溯落在 tmux 起的会话上说明链条本身没有前端
				// 根（历史遗留 / 拉起时没带 PI_CHAIN_ROOT）→ 归为「未归属」照常显示，别让用户看不到。
				const isRealFrontEnd = !tmuxHostedIds.has(top);
				// 2026-12-28 用户立：**出现在 footer 就等于声明「归属本前端」**——未归属的会话不能混在
				// 会话列表里，而是单独作为**异常**重点汇报（明细块顶部一行 + 通知）。
				if (!belongsToMe) {
					chainAnomalies.push(candidate.session);
					continue;
				}
				const branch = await currentBranch(candidate.path);
				const folder = candidate.path.split("/").filter(Boolean).pop() ?? "";
				items.push({
					session: candidate.session,
					label: branch ? `${folder || candidate.session} [${branch}]` : folder || candidate.session,
				});
			}
			items.sort((a, b) => a.label.localeCompare(b.label));
			chainAnomalies.sort();
			backgroundChainAnomalies = chainAnomalies;
			// 异常也必须影响刷新判断：否则「只剩异常」时状态不会更新
			if (chainAnomalies.length > 0) refresh();
			const changed =
				items.length !== backgroundSessionItems.length ||
				items.some((item, index) => item.session !== backgroundSessionItems[index]?.session);
			if (changed) {
				backgroundSessionItems = items;
				refresh();
			}
		} catch {
			// 防御性放行：统计失败不影响提醒本身
		}
	};

	/**
	 * 明细行（每行一个任务，2026-12-28 用户立）：
	 * - 后台任务：`backgroundRun` 上报的标签（没有标签就用命令前 60 字）；
	 * - 后台会话：该会话所在目录名（worktree / 项目名——和 worktree 命名同口径，能看出在干什么）。
	 */
	const taskDetailLines = (): string[] => {
		const lines: string[] = [];
		for (const [source, n] of activeSources) {
			const labels = sourceLabels.get(source) ?? [];
			if (labels.length > 0) {
				for (const label of labels) lines.push(`Task: ${label}`);
			} else {
				lines.push(`Task: ${source} (${n})`);
			}
		}
		if (backgroundChainAnomalies.length > 0) {
			// 重点汇报：这些后台会话的归属解析不出来，不能当成「本前端的会话」显示
			lines.push(
				`Chain anomaly: ${backgroundChainAnomalies.length} background session(s) without a resolved owner — ${backgroundChainAnomalies.join(", ")}`,
			);
		}
		for (const item of backgroundSessionItems) {
			lines.push(`Session: ${item.label} (${item.session})`);
		}
		for (const wait of pendingLateWaits.values()) {
			lines.push(`Waiting for ${wait.peer} response`);
		}
		return lines;
	};

	// 渲染 footer 状态：还有活动且会话静止 → 显示（主题红色字体）；否则清除（防御性：失败不抛）。
	const render = (): void => {
		if (!latestCtx) return;
		try {
			// 2026-12-28 用户追问后修正：会话「正在干活」（busy）时也要显示——后台任务/会话
			// 不会因为我正在输出就消失，隐藏它们等于谎报「没有后台活动」。只在确实没有活动时清除。
			if (!hasActivity()) {
				latestCtx.ui.setStatus(STATUS_KEY, undefined);
				try {
					latestCtx.ui.setWidget(WIDGET_KEY, undefined);
				} catch {
					// 防御性放行
				}
				return;
			}
			void busy;
			// 2026-12-28 用户立（第三条）：汇总行不再单独占 footer，而是**作为明细块的第一行**，
			// 明细每行都用红色；footer 状态行本身清空。渲染顺序：汇总 → Task/Session/等待 明细。
			const lines = [bannerText(), ...taskDetailLines()].filter((line) => line.trim().length > 0);
			let painted: string[] = lines;
			try {
				// 2026-12-04 用户立：用红色字体替代红方块 emoji；2026-12-28：整块（含汇总行）都用红色。
				painted = lines.map((line) => latestCtx!.ui.theme.fg("error", line));
			} catch {
				// 主题不可用（非交互模式等）→ 纯文本
			}
			latestCtx.ui.setStatus(STATUS_KEY, undefined);
			try {
				latestCtx.ui.setWidget(WIDGET_KEY, painted.length > 0 ? painted : undefined, {
					placement: "belowEditor",
				});
			} catch {
				// 小部件不可用（非 TUI 模式）→ 退回 footer 状态行，保证提醒不丢
				latestCtx.ui.setStatus(STATUS_KEY, painted[0] ?? "");
			}
		} catch {
			// 防御性放行
		}
	};

	// 回信清窗：从会话分支尾部往前扫，找「最早未清 send 之后」的 intercom 入站消息，
	// 每一条销掉一个 send 窗口（自愈式：不区分回信发信人——同一时刻通常只等一个；
	// 宁可少提醒、不误报）。条目时间戳是写入序、从尾向前扫到旧条目即停，开销极小。
	const reconcileReplies = (ctx: ExtensionContext): void => {
		const sendSince = pendingSends.values().next().value as number | undefined;
		const lateSince = pendingLateWaits.values().next().value?.since;
		const since = [sendSince, lateSince]
			.filter((value): value is number => typeof value === "number")
			.sort((a, b) => a - b)[0];
		if (since === undefined) return;
		try {
			const branch = ctx.sessionManager.getBranch();
			let replies = 0;
			for (let i = branch.length - 1; i >= 0; i -= 1) {
				const entry = branch[i] as {
					type?: string;
					customType?: string;
					timestamp?: string;
				} | undefined;
				if (!entry) continue;
				const ts = entry.timestamp ? Date.parse(entry.timestamp) : Number.NaN;
				if (Number.isFinite(ts) && ts <= since) break; // 再往前都更旧，停止
				if (entry.type === "custom_message" && entry.customType === "intercom_message") {
					replies += 1;
				}
			}
			if (replies > 0) {
				let remaining = replies;
				for (const key of [...pendingSends.keys()]) {
					if (remaining === 0) break;
					pendingSends.delete(key);
					remaining -= 1;
				}
				for (const key of [...pendingLateWaits.keys()]) {
					if (remaining === 0) break;
					pendingLateWaits.delete(key);
					remaining -= 1;
				}
			}
		} catch {
			// 防御性放行
		}
	};

	// 过期撤销：窗口超过 TTL 仍未收到回信 → 视为「不再等我」，撤下提醒。
	const pruneExpiredWindows = (): void => {
		const now = Date.now();
		for (const [key, sentAt] of pendingSends) {
			if (now - sentAt > SEND_TTL_MS) pendingSends.delete(key);
		}
		for (const [key, wait] of pendingLateWaits) {
			if (now - wait.since > LATE_WAIT_TTL_MS) pendingLateWaits.delete(key);
		}
	};

	// 统一刷新：传入 ctx 时更新引用；先识别回信、再渲染。
	const refresh = (ctx?: ExtensionContext): void => {
		if (ctx) latestCtx = ctx;
		pruneExpiredWindows();
		if (latestCtx) reconcileReplies(latestCtx);
		render();
	};

	/**
	 * 会话（重）开始时从历史里恢复「还在等谁回信」：最近一次 ask 以超时结束、且其后没有
	 * 收到 intercom 回信 → 补一个 late-wait 窗口。目的：`/reload` 或恢复旧会话后提醒不丢
	 * （2026-12-16 用户要求：这种等待状态得一直看得见）。
	 */
	const seedLateWaitsFromHistory = (ctx: ExtensionContext): void => {
		try {
			const branch = ctx.sessionManager.getBranch();
			const messageAt = (index: number): Record<string, unknown> | undefined =>
				(branch[index] as { message?: Record<string, unknown> } | undefined)?.message;
			// 1) 从尾部往前找最近一次 ask 类 toolCall
			let askCall: { id: string; peer: string; index: number } | undefined;
			for (let i = branch.length - 1; i >= 0 && !askCall; i -= 1) {
				const message = messageAt(i);
				if (message?.role !== "assistant" || !Array.isArray(message.content)) continue;
				for (const part of message.content as Array<Record<string, unknown>>) {
					if (part?.type !== "toolCall") continue;
					const name = typeof part.name === "string" ? part.name : "";
					const args = (part.arguments ?? {}) as Record<string, unknown>;
					if (!isAskLike(name, args)) continue;
					askCall = { id: String(part.id ?? ""), peer: peerLabel(args), index: i };
					break;
				}
			}
			if (!askCall || !askCall.id) return;
			// 2) 找这条调用的结果；只有「超时」才算还在等
			let timedOut = false;
			let resultIndex = -1;
			for (let i = askCall.index; i < branch.length; i += 1) {
				const message = messageAt(i);
				if (message?.role !== "toolResult" || message.toolCallId !== askCall.id) continue;
				const text = (Array.isArray(message.content) ? message.content : [])
					.map((item: Record<string, unknown>) => (typeof item?.text === "string" ? item.text : ""))
					.join(" ");
				timedOut = !message.isError && isAskTimeoutText(text);
				resultIndex = i;
				break;
			}
			if (!timedOut) return;
			// 3) 结果之后若已有 intercom 回信，说明对方已经回了
			for (let i = resultIndex + 1; i < branch.length; i += 1) {
				const entry = branch[i] as { type?: string; customType?: string } | undefined;
				if (entry?.type === "custom_message" && entry.customType === "intercom_message") return;
			}
			pendingLateWaits.set(`seed-${askCall.id}`, { peer: askCall.peer, since: Date.now() });
		} catch {
			// 防御性放行
		}
	};

	// ---- 委派工具调用：登记活动窗口 ----
	pi.on("tool_call", async (event, ctx) => {
		try {
			const { toolName, toolCallId, input } = event as {
				toolName?: string;
				toolCallId?: string;
				input?: Record<string, unknown>;
			};
			if (!toolName || (toolName !== "agentCall" && toolName !== "intercom")) return;
			const args = input ?? {};
			const key = toolCallId ?? `anon-${Date.now()}-${pendingSends.size + pendingAsks.size}`;
			if (isSendLike(toolName, args)) {
				// 主动判断：消息里写明「无需回复」的 fire-and-forget 委派，没有要等的东西，不计入等待窗口
				if (!isNoReplyMessage(args)) pendingSends.set(key, Date.now());
			} else if (isAskLike(toolName, args)) {
				pendingAsks.add(key);
			}
			refresh(ctx);
		} catch {
			// 防御性放行
		}
	});

	// ---- 工具结果：失败撤销 / ask 超时转为「继续等回信」窗口 ----
	pi.on("tool_result", async (event, ctx) => {
		try {
			const { toolName, toolCallId, isError, content, input } = event as {
				toolName?: string;
				toolCallId?: string;
				isError?: boolean;
				content?: Array<{ type?: string; text?: string }>;
				input?: Record<string, unknown>;
			};
			if (!toolCallId) return;
			if (toolName !== "agentCall" && toolName !== "intercom") return;
			if (isError) {
				pendingSends.delete(toolCallId);
				pendingAsks.delete(toolCallId);
				pendingLateWaits.delete(toolCallId);
				refresh(ctx);
				return;
			}
			// ask 以「超时」结束：调用返回了，但对方随时可能回信——转成 late-wait 窗口，
			// footer 继续点名提醒（2026-12-16 用户要求：这种情况最容易误关窗口）。
			if (pendingAsks.has(toolCallId)) {
				const text = (content ?? [])
					.map((item) => (item?.type === "text" && typeof item.text === "string" ? item.text : ""))
					.join(" ");
				if (isAskTimeoutText(text)) {
					pendingAsks.delete(toolCallId);
					pendingLateWaits.set(toolCallId, { peer: peerLabel(input ?? {}), since: Date.now() });
				}
			}
			refresh(ctx);
		} catch {
			// 防御性放行
		}
	});

	// ---- ask 结束（回复到达 / 超时 / 失败）：销掉对应窗口 ----
	pi.on("tool_execution_end", async (event, ctx) => {
		try {
			const { toolCallId } = event as { toolCallId?: string };
			if (toolCallId && pendingAsks.delete(toolCallId)) {
				refresh(ctx);
			}
		} catch {
			// 防御性放行
		}
	});

	// ---- 消息事件：用户输入 → 全部清空（自愈兜底）；其余仅刷新 ----
	pi.on("message_start", async (event, ctx) => {
		try {
			const { message } = event as { message?: { role?: string } };
			if (message?.role === "user") {
				// 只清 send / ask 窗口；late-wait（ask 超时后仍在等回信）不清——
				// 用户回来问一句不该把提醒弄没（2026-12-16 用户要求）。
				pendingSends.clear();
				pendingAsks.clear();
			}
			refresh(ctx);
		} catch {
			// 防御性放行
		}
	});

	// ---- 干活中隐藏、停下后显示 ----
	pi.on("agent_start", async (_event, ctx) => {
		busy = true;
		refresh(ctx);
	});
	pi.on("agent_settled", async (_event, ctx) => {
		busy = false;
		refresh(ctx);
	});

	// ---- 外部活动上报（项目扩展的后台任务等） ----
	pi.events.on(ACTIVITY_EVENT, (data: unknown) => {
		try {
			const d = data as { source?: unknown; active?: unknown; count?: unknown; labels?: unknown };
			if (typeof d?.source !== "string" || !d.source || typeof d.active !== "boolean") return;
			if (d.active) {
				const n = typeof d.count === "number" && Number.isFinite(d.count) ? Math.floor(d.count) : 1;
				activeSources.set(d.source, Math.max(1, n));
				const labels = Array.isArray(d.labels)
					? d.labels.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
					: [];
				if (labels.length > 0) sourceLabels.set(d.source, labels);
				else sourceLabels.delete(d.source);
			} else {
				activeSources.delete(d.source);
				sourceLabels.delete(d.source);
			}
			refresh();
		} catch {
			// 防御性放行
		}
	});

	// ---- 会话（重）开始：重置全部状态并清掉上一条会话可能残留的状态行 ----
	pi.on("session_start", async (_event, ctx) => {
		pendingSends.clear();
		pendingAsks.clear();
		pendingLateWaits.clear();
		activeSources.clear();
		sourceLabels.clear();
		try {
			const id = String(ctx.sessionManager.getSessionId() ?? "");
			myChainRoot = (process.env.PI_CHAIN_ROOT ?? "").trim() || id;
		} catch {
			myChainRoot = "";
		}
		backgroundSessionItems = [];
		backgroundChainAnomalies = [];
		busy = false;
		seedLateWaitsFromHistory(ctx);
		refresh(ctx);
		void refreshBackgroundSessions();
		setTimeout(() => void refreshBackgroundSessions(), 1_000);
	});

	// 兜底轮询：等待期间没有任何事件、回信悄悄到达时也能及时清窗（30 秒一次，开销可忽略）。
	try {
		const timer = setInterval(() => {
			refresh();
			void refreshBackgroundSessions();
		}, 5_000);
		(timer as { unref?: () => void }).unref?.();
	} catch {
		// 防御性放行
	}
}
