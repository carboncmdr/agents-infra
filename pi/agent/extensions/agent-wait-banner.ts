/**
 * 会话「还有后台活动」期间的红色提醒（pi 端扩展）。
 *
 * 背景（2026-10-09 用户立规，全局 ~/.pi/agent/AGENTS.md「会话间协作」节）：等待其它
 * 智能体回复时，会话容易被误认为「任务已全部完成」——用户实测差点关掉会话。规则：
 * 还有后台活动时，界面上要能提醒用户别关会话（文案：「Background processes running: N.
 * Please wait!」——首字母大写、带运行中进程数；2026-12-04 起状态栏文案统一英文；
 * 2026-12-27 用户要求首字母大写并写明有几个进程在运行；2026-12-29 起 bg-task 与
 * bg-session 统一叫 bg-process）。
 *
 * ## 2026-12-30 修订（等待回复也是 process-tree 的一个进程节点）
 *
 * 用户要求：「Waiting for 1 reply...」这类等待不该是状态栏里的另一种计数，而应该统一进
 * process-tree 结构、看做一个 process。本版：
 *   - 每次登记等待（send 未回信 / ask 阻塞中 / ask 超时后继续等）都在 `state/process-trees/`
 *     写一个 `wait-<调用 id>.json` 节点：`{ kind: "wait", root, session, peer, label, updatedAt }`；
 *     回信到达 / 超时撤销 / 工具失败 / 用户输入清窗 / 会话退出，都删掉对应节点；
 *   - 汇总行不再有「Waiting for N reply...」第二句：等待与后台命令、后台会话一起计入同一句
 *     `Background process(es) running: N. Please wait!`；
 *   - 明细行统一 `* <标签> (<节点 id>)`，等待的行是 `* Waiting for <名字> response (wait-…)`
 *     （2026-12-16 的「点名在等谁」要求由明细行保留）；
 *   - 展示口径：本树内、且属于本会话的 wait 节点（别的会话的等待由它自己的 footer 显示，
 *     不重复计入本会话的进程数）；节点落盘让 `/reload` 后状态有据可查。
 *
 * ## 2026-12-29 修订（bg-task 与 bg-session 统一为 bg-process，session-tree → process-tree）
 *
 * 用户要求：不再分「后台任务（backgroundRun 的命令）」和「后台会话（pi 会话）」——两者都是
 * 本 process-tree 里的一个进程，统一叫 **bg-process**：
 *   - 汇总行只一句：`Background process running: 1. Please wait!` /
 *     `Background processes running: N. Please wait!`（不再 Task / session 两条各自计数）；
 *   - 明细行统一一个前缀：`* <标签> (<tmux 会话名>)`——pi 会话是 `目录 [分支]`，后台命令是任务标签；
 *   - 计数以实际进程为唯一准绳：每次重扫 tmux，后台命令的 `agent-wait-banner:activity` 事件
 *     只当刷新信号（不再按来源单独计数）；
 *   - 等到回复（send / ask / ask 超时后继续等）单独成句：`Waiting for <名字> response...` /
 *     `Waiting for N reply/replies...`（2026-12-29 前这部分被攒进「Background task」计数，
 *     导致数字里并不都是真进程）。
 *   - 归属改读 process-tree 节点（`state/process-trees/`，旧目录 `state/trees/` 只读兜底）。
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
 *   - **活动来源**（任一成立即视为「还有后台活动」）：
 *       1) send 类委派（`agentCall` mode=send / `intercom` action=send|handover）
 *          发出后未收到回信；
 *       2) ask 类调用（`agentCall` 默认 / `intercom` action=ask）阻塞中；
 *       3) 本 process-tree 里在跑的 bg-process（tmux 会话 `pi-*`：后台命令 `pi-bg-*` /
 *          `pi-mm-*` 与后台 pi 会话）——2026-12-29 起由 process-tree 节点判归属，
 *          其它 extension 发 `agent-wait-banner:activity` 事件只是「立刻重扫」的刷新信号。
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

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/**
 * process-tree 节点（2026-12-29 用户改：原 session-tree / subagent chain 统一为 process-tree，
 * 后台任务与后台会话统一叫 bg-process）。节点由 agent-call.ts（pi 会话）、background-tasks.ts
 * （后台命令）与本扩展（等待回复）写入 `state/process-trees/<节点 id>.json`：
 *   - pi 会话：`<sessionId>.json` = { kind: "session", root, cwd, tmux? }
 *   - 后台命令：`<tmux 会话名>.json` = { kind: "task", root, cwd, label? }
 *   - 等待回复：`wait-<调用 id>.json` = { kind: "wait", root, session, peer, label }
 * 旧目录 `state/trees/`（改名前留下的记录）只读兜底。
 */
const TREE_DIR = join(homedir(), ".pi", "agent", "state", "process-trees");
const LEGACY_TREE_DIR = join(homedir(), ".pi", "agent", "state", "trees");
/** 等待回复节点的文件名前缀（`wait-<调用 id>.json`）。 */
const WAIT_NODE_PREFIX = "wait-";

type ProcessKind = "session" | "task" | "wait";
interface ProcessNode {
	kind: ProcessKind;
	root: string;
	cwd?: string;
	tmux?: string;
	label?: string;
	/** wait 节点：发起等待的会话 sessionId（展示只看本会话自己的等待）。 */
	session?: string;
	/** wait 节点：等待对象的显示名。 */
	peer?: string;
}

function parseProcessNode(raw: unknown): ProcessNode | undefined {
	const node = raw as Partial<ProcessNode> | null;
	if (!node || typeof node.root !== "string" || !node.root) return undefined;
	return {
		kind: node.kind === "task" ? "task" : node.kind === "wait" ? "wait" : "session",
		root: node.root,
		cwd: typeof node.cwd === "string" ? node.cwd : undefined,
		tmux: typeof node.tmux === "string" ? node.tmux : undefined,
		label: typeof node.label === "string" ? node.label : undefined,
		session: typeof node.session === "string" ? node.session : undefined,
		peer: typeof node.peer === "string" ? node.peer : undefined,
	};
}

/** 读全部节点（新目录覆盖旧目录的同名记录）；坏文件跳过。 */
function readTreeNodes(): Array<{ id: string; node: ProcessNode }> {
	const out = new Map<string, ProcessNode>();
	for (const dir of [LEGACY_TREE_DIR, TREE_DIR]) {
		let names: string[] = [];
		try {
			names = readdirSync(dir);
		} catch {
			continue;
		}
		for (const name of names) {
			if (!name.endsWith(".json")) continue;
			try {
				const node = parseProcessNode(JSON.parse(readFileSync(join(dir, name), "utf8")));
				if (node) out.set(name.slice(0, -5), node);
			} catch {
				// 坏文件跳过
			}
		}
	}
	return [...out.entries()].map(([id, node]) => ({ id, node }));
}

/** 读单个节点（新目录优先、旧目录兜底）。 */
function readTreeNode(id: string): ProcessNode | undefined {
	if (!id) return undefined;
	for (const dir of [TREE_DIR, LEGACY_TREE_DIR]) {
		try {
			const node = parseProcessNode(JSON.parse(readFileSync(join(dir, `${id}.json`), "utf8")));
			if (node) return node;
		} catch {
			// 继续看下一个目录
		}
	}
	return undefined;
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
 * 2026-12-27 用户立：首字母大写、写明运行中的进程数、简洁（`Background process(es) running: N. Please wait!`）。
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
	/**
	 * 未收到回信的 send 类委派（toolCallId → { since, peer }）。等待一律登记成
	 * process-tree 的 wait 节点，footer 不再单独计数（2026-12-30 用户立）。
	 */
	const pendingSends = new Map<string, { since: number; peer: string }>();
	/** ask 类调用阻塞中（toolCallId → { peer }）。 */
	const pendingAsks = new Map<string, { peer: string }>();
	/**
	 * ask 超时后仍在等回信的窗口（toolCallId → { peer, since }）。
	 * 与 pendingSends 的区别：这是「调用已经返回、但对方还没回」的状态（2026-12-16）。
	 */
	const pendingLateWaits = new Map<string, { peer: string; since: number }>();
	/** 本会话的 process-tree 树根（tree-root；footer 只看本树的 bg-process）。 */
	let myTreeRoot = "";
	/** 本会话 sessionId（孤儿看门狗用）。 */
	let mySessionId = "";
	/** agent 是否在干活（agent_start..agent_settled 之间）。 */
	let busy = false;
	/** 最近一次事件里的 ctx（供事件总线回调与兜底轮询使用）。 */
	let latestCtx: ExtensionContext | undefined;
	/**
	 * 本 process-tree 里在跑的 bg-process（统一口径，2026-12-29 / 12-30）：
	 * tmux 扫出来的后台 pi 会话 + 后台命令（`scannedItems`），再加上本会话落盘的 wait 节点。
	 * 每项由 tmux 会话名或 wait 节点 id 标识，label 是给人看的明细内容：
	 *   - 后台 pi 会话：`目录 [分支] (pi-<名字>)`，解析不出归属的标 `NO ROOT · …`；
	 *   - 后台命令：`<任务标签> (pi-bg-<…>)`（标签来自 process-tree 节点）；
	 *   - 等待回复：`Waiting for <名字> response (wait-<…>)`（2026-12-30 用户立：等待也是进程）。
	 * 已完成的 pi 会话（intercom status=idle）不列入（2026-12-28 用户立：不在 footer 展示）。
	 */
	let processItems: Array<{ tmux: string; kind: ProcessKind; label: string; root: string }> = [];
	/** tmux 扫出来的真实进程项（processItems 的子集，不含 wait 节点）。 */
	let scannedItems: Array<{ tmux: string; kind: ProcessKind; label: string; root: string }> = [];
	/** 已经就「归属解析不出来」提示过的会话名（每个只提示一次，免得每 30 秒刷屏）。 */
	const notifiedUnresolved = new Set<string>();

	const hasActivity = (): boolean =>
		pendingSends.size > 0 ||
		pendingAsks.size > 0 ||
		pendingLateWaits.size > 0 ||
		processItems.length > 0;

	/**
	 * 汇总行文案（状态栏统一英文；首字母大写、写明数量）。
	 * 2026-12-30 用户立：等待回复不再是单独一句（`Waiting for N reply...`），而是 process-tree 里的
	 * 一个 process 节点，和后台命令 / 后台会话一起进同一句进程计数。
	 * 写法：调用一登记等待，就在 `state/process-trees/wait-<调用 id>.json` 写一个
	 * `{ kind: "wait", root, session, peer, label, updatedAt }` 节点；窗口结束（回信 / 超时 / 失败 /
	 * 用户输入 / 退出）就删掉节点。展示直接从节点盘读（本会话的 wait 节点），不再单靠内存计数。
	 */
	const bannerText = (): string => {
		const n = processItems.length;
		if (n === 1) return "Background process running: 1. Please wait!";
		if (n > 1) return `Background processes running: ${n}. Please wait!`;
		return "";
	};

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

	/** 自己所在的 tmux 会话名（不在 tmux 里 / 取不到时返回空串）。 */
	const ownTmux = async (): Promise<string> => {
		const pane = process.env.TMUX_PANE ?? "";
		if (!process.env.TMUX || !pane) return "";
		try {
			const r = await pi.exec("tmux", ["display-message", "-p", "-t", pane, "#S"], { timeout: 3_000 });
			return r.code === 0 ? String(r.stdout ?? "").trim() : "";
		} catch {
			return "";
		}
	};

	/** 等待节点的文件名（`wait-<调用 id>`）：调用 id 里的不安全字符换成 `-`。 */
	const waitNodeId = (key: string): string =>
		WAIT_NODE_PREFIX + key.replace(/[^A-Za-z0-9._-]/g, "-");

	/**
	 * 把内存里的等待窗口同步成 process-tree 的 wait 节点（2026-12-30 用户立）：
	 *   - pendingSends / pendingAsks / pendingLateWaits 里有的，写 `wait-<id>.json`；
	 *   - 本会话已不再等待、盘上却还残留的 wait 节点，删掉。
	 * 别的会话的 wait 节点不碰（文件名前缀相同但 session 不同）。
	 */
	const syncWaitNodes = (): void => {
		if (!mySessionId) return;
		// 2027-01-01 用户：send 模式只是「送达通知」，对方不回复，不能显示成「等待回复」；
		// 只有 ask（等回复）与 lateWait 才写等待节点，且用「等待」措辞；send 用「送达中」措辞。
		const desired = new Map<string, { peer: string; label: string }>();
		for (const [key, wait] of pendingSends) desired.set(waitNodeId(key), { peer: wait.peer, label: `Sending to ${wait.peer}…` });
		for (const [key, wait] of pendingAsks) desired.set(waitNodeId(key), { peer: wait.peer, label: `Waiting for ${wait.peer} response` });
		for (const [key, wait] of pendingLateWaits) desired.set(waitNodeId(key), { peer: wait.peer, label: `Waiting for ${wait.peer} response` });
		try {
			mkdirSync(TREE_DIR, { recursive: true });
			for (const [id, entry] of desired) {
				const { peer, label } = entry;
				try {
					writeFileSync(
						join(TREE_DIR, `${id}.json`),
						JSON.stringify(
							{
								kind: "wait",
								root: myTreeRoot,
								session: mySessionId,
								peer,
								label,
								updatedAt: Date.now(),
							},
							null,
							2,
						),
					);
				} catch {
					// 写不进去只影响节点展示
				}
			}
			let names: string[] = [];
			try {
				names = readdirSync(TREE_DIR);
			} catch {
				names = [];
			}
			for (const name of names) {
				if (!name.startsWith(WAIT_NODE_PREFIX) || !name.endsWith(".json")) continue;
				const id = name.slice(0, -5);
				if (desired.has(id)) continue;
				try {
					const raw = JSON.parse(readFileSync(join(TREE_DIR, name), "utf8")) as { session?: unknown };
					if (raw?.session !== mySessionId) continue; // 别的会话的等待不碰
				} catch {
					// 坏文件也删（本会话前缀的残留）；归属读不出时按残留处理
				}
				try {
					rmSync(join(TREE_DIR, name), { force: true });
				} catch {
					// 删不掉只多留一条过期节点
				}
			}
		} catch {
			// 防御性放行
		}
	};

	/** 删掉本会话写过的全部 wait 节点（会话退出时调用）。 */
	const clearMyWaitNodes = (): void => {
		if (!mySessionId) return;
		try {
			for (const name of readdirSync(TREE_DIR)) {
				if (!name.startsWith(WAIT_NODE_PREFIX) || !name.endsWith(".json")) continue;
				try {
					const raw = JSON.parse(readFileSync(join(TREE_DIR, name), "utf8")) as { session?: unknown };
					if (raw?.session !== mySessionId) continue;
					rmSync(join(TREE_DIR, name), { force: true });
				} catch {
					// 单个节点失败不影响其余
				}
			}
		} catch {
			// 目录不存在 / 不可读：无需清理
		}
	};

	/** 从盘上读本会话的 wait 节点（process-tree 里 kind=wait 的就是等待进程）。 */
	const readMyWaitItems = (): Array<{ tmux: string; kind: ProcessKind; label: string; root: string }> => {
		const items: Array<{ tmux: string; kind: ProcessKind; label: string; root: string }> = [];
		if (!mySessionId) return items;
		let names: string[] = [];
		try {
			names = readdirSync(TREE_DIR);
		} catch {
			return items;
		}
		for (const name of names) {
			if (!name.startsWith(WAIT_NODE_PREFIX) || !name.endsWith(".json")) continue;
			let node: ProcessNode | undefined;
			try {
				node = parseProcessNode(JSON.parse(readFileSync(join(TREE_DIR, name), "utf8")));
			} catch {
				continue;
			}
			if (!node || node.kind !== "wait" || node.session !== mySessionId) continue;
			const label = (node.label ?? "").trim() || `Waiting for ${node.peer ?? "peer"} response`;
			items.push({ tmux: name.slice(0, -5), kind: "wait", label, root: node.root });
		}
		return items;
	};

	/** 重建展示用的进程清单：tmux 扫的项 + 本会话的 wait 节点（统一排序）。 */
	const rebuildProcessItems = (): void => {
		const items = [...scannedItems, ...readMyWaitItems()];
		items.sort((a, b) => a.label.localeCompare(b.label) || a.tmux.localeCompare(b.tmux));
		const changed =
			items.length !== processItems.length ||
			items.some(
				(item, index) =>
					item.tmux !== processItems[index]?.tmux ||
					item.label !== processItems[index]?.label ||
					item.kind !== processItems[index]?.kind,
			);
		if (changed) processItems = items;
	};

	/**
	 * 扫一遍本 process-tree 的 bg-process（2026-12-27 / 12-28 / 12-29 用户立）。
	 * 口径：tmux 会话 `pi-*` —— `pi-bg-*` / `pi-mm-*` 是后台命令，其余是后台 pi 会话；
	 * 排除自身所在会话，pi 会话还排除有人附着的（用户正在看就不算「后台」）。
	 * 归属：process-tree 节点的 `root`（该树的 tree-root）。本树的显示，别树的隐藏（跨树隔离），
	 * 解析不出归属的标 `NO ROOT`（红色字体）照常显示（不许当成可清节点）。不读任何会话内容。
	 */
	const refreshProcesses = async (): Promise<void> => {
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
			const own = await ownTmux();
			const nodes = readTreeNodes();
			const byId = new Map(nodes.map(({ id, node }) => [id, node]));
			const byTmux = new Map<string, ProcessNode>();
			for (const { id, node } of nodes) {
				if (node.kind === "task") byTmux.set(id, node); // 后台命令节点：文件名就是 tmux 会话名
				if (node.kind === "wait") continue; // wait 节点不对应 tmux 会话，单独从盘读
				if (node.tmux) byTmux.set(node.tmux, node);
			}
			const topRootOf = (id: string): string => {
				let current = id;
				for (let i = 0; i < 8; i += 1) {
					const node = byId.get(current);
					if (!node || node.root === current) return current;
					current = node.root;
				}
				return current;
			};
			const belongsToMe = (root: string): boolean =>
				myTreeRoot !== "" && (root === myTreeRoot || topRootOf(root) === myTreeRoot);

			// 后台命令节点缺记录时（旧节点 / 登记失败）：从 tmux 名 pi-bg-<父会话尾号>-<id> 反推父会话再取树根。
			const rootOfTask = (name: string): string => {
				const m = /^pi-bg-([A-Za-z0-9]+)-/.exec(name);
				if (!m) return "";
				const tail = m[1];
				for (const { id, node } of nodes) {
					if (node.kind !== "session") continue;
					if (id.replace(/[^A-Za-z0-9]/g, "").endsWith(tail)) return node.root;
				}
				return "";
			};

			// pi 会话状态（intercom）：判已完成（idle 不展示），以及给未登记节点的会话反查 session-id。
			type IntercomRow = { name?: string; id?: string; cwd?: string; status?: string };
			let listed: IntercomRow[] | undefined;
			const listIntercom = async (): Promise<IntercomRow[]> => {
				if (listed) return listed;
				try {
					const res = await pi.exec(findIntercomCli(), ["list", "--json"], { timeout: 10_000 });
					listed =
						res.code === 0
							? ((JSON.parse(String(res.stdout ?? "{}")) as { sessions?: IntercomRow[] }).sessions ?? [])
							: [];
				} catch {
					listed = [];
				}
				return listed;
			};

			const items: Array<{ tmux: string; kind: ProcessKind; label: string; root: string }> = [];
			const unresolved: string[] = [];
			for (const row of rows) {
				const [name, path = "", attachedRaw = "0"] = row.split("\t");
				if (!name || !name.startsWith("pi-") || name === own) continue;

				// ① 后台命令（backgroundRun 的 pi-bg-* / macminiRun 的 pi-mm-*）
				if (name.startsWith("pi-bg-") || name.startsWith("pi-mm-")) {
					const node = byTmux.get(name);
					const root = node?.root ?? rootOfTask(name);
					if (root && !belongsToMe(root)) continue; // 别树的后台命令：不显示
					const label = (node?.label ?? "").trim() || name.replace(/^pi-(bg|mm)-/, "");
					items.push({ tmux: name, kind: "task", label, root });
					continue;
				}

				// ② 后台 pi 会话
				const attached = Number.parseInt(attachedRaw ?? "0", 10) || 0;
				if (attached > 0) continue; // 有人在看：不算后台
				// tmux 名 pi-<别名> → intercom 会话（名字 + cwd 唯一匹配，或唯一名字）→ session-id
				const alias = name.slice("pi-".length);
				const all = await listIntercom();
				const byName = all.filter((s) => s.name === alias || (s.id ?? "").startsWith(alias));
				const byCwd = all.filter((s) => s.cwd === path);
				const both = byName.filter((s) => s.cwd === path);
				const match =
					both.length === 1 ? both[0] : byCwd.length === 1 ? byCwd[0] : byName.length === 1 ? byName[0] : undefined;
				if (match?.status === "idle") continue; // 已完成的会话不在 footer 展示
				const node = byTmux.get(name) ?? (match?.id ? byTmux.get(match.id) ?? readTreeNode(match.id) : undefined);
				const root = node?.root ?? "";
				if (root && !belongsToMe(root)) continue; // 别树的会话：跨树隔离，不显示
				if (!root) unresolved.push(name);
				const branch = await currentBranch(path);
				const folder = path.split("/").filter(Boolean).pop() ?? "";
				const base = branch ? `${folder || name} [${branch}]` : folder || name;
				let taskNote = "";
				try {
					const alias = name.replace(/^pi-/, "");
					const tf = join(TREE_DIR, `task-${alias.replace(/[^A-Za-z0-9._-]/g, "-")}.json`);
					const tf2 = join(TREE_DIR, `task-${name.replace(/[^A-Za-z0-9._-]/g, "-")}.json`);
					if (!existsSync(tf) && existsSync(tf2)) { try { writeFileSync(tf, readFileSync(tf2)); } catch {} }
					const tn = JSON.parse(readFileSync(tf, "utf8")) as { task?: string };
					const t = (tn.task ?? "").trim();
					if (t && Date.now() - Number((tn as { updatedAt?: number }).updatedAt ?? 0) < 6 * 3600 * 1000) taskNote = ` — ${t}`;
				} catch {
					// 无任务摘要就不显示
				}
				const label = (root ? base : `NO ROOT · ${base}`) + taskNote;
				items.push({ tmux: name, kind: "session", label, root });
			}

			const newlyUnresolved = unresolved.filter((name) => !notifiedUnresolved.has(name));
			if (newlyUnresolved.length > 0) {
				for (const name of newlyUnresolved) notifiedUnresolved.add(name);
				try {
					latestCtx?.ui?.notify(
						`[process-tree] ${newlyUnresolved.length} 个后台会话解析不出归属：${newlyUnresolved.join("、")}（标 NO ROOT 显示，不会被自动清理）`,
						"warn",
					);
				} catch {
					// 通知失败不影响显示
				}
			}

			items.sort((a, b) => a.label.localeCompare(b.label) || a.tmux.localeCompare(b.tmux));
			const changed =
				items.length !== scannedItems.length ||
				items.some(
					(item, index) =>
						item.tmux !== scannedItems[index]?.tmux || item.label !== scannedItems[index]?.label,
				);
			if (changed) {
				scannedItems = items;
				rebuildProcessItems();
				refresh();
			}
		} catch {
			// 防御性放行：统计失败不影响提醒本身
		}
	};

	/**
	 * 明细行（2026-12-28 用户立：每行一个，统一「* 」前缀左顶格对齐；2026-12-30 等待也同一格式）：
	 * - 后台 pi 会话：`* 目录 [分支] (pi-<名字>)`；后台命令：`* <任务标签> (pi-bg-<…>)`；
	 * - 等待回复：`* Waiting for <名字> response (wait-<…>)`（wait 节点 id 做括号内的标识）。
	 */
	// 2026-12-31 用户：明细行要标明进程类型——pi-session 进程 vs 普通进程（后台命令）/ 等回信窗口
	const kindTag = (k: ProcessKind): string => (k === "session" ? "[pi-session: true]" : "[pi-session: false]");
	const taskDetailLines = (): string[] => processItems.map((item) => `* ${kindTag(item.kind)} ${item.label} (${item.tmux})`);

	// 渲染 footer 状态：还有活动就显示（主题红色字体）；没有活动清除（防御性：失败不抛）。
	const render = (): void => {
		if (!latestCtx) return;
		try {
			// 2026-12-28 用户追问后修正：会话「正在干活」（busy）时也要显示——后台进程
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
			// 汇总行作为明细块的第一行，整块（含汇总行）统一红色字体（2026-12-28 用户立）。
			// 2026-12-30 用户立：解析不出 tree-root 的明细行标 `NO ROOT` 并用 error（红色）字体，其余行维持 warning。
			const lines = [bannerText(), ...taskDetailLines()].filter((line) => line.trim().length > 0);
			let painted: string[] = lines;
			try {
				painted = lines.map((line) =>
					latestCtx!.ui.theme.fg(line.startsWith("* NO ROOT · ") ? "error" : "warning", line),
				);
			} catch {
				// 主题不可用（非交互模式等）→ 纯文本
			}
			latestCtx.ui.setStatus(STATUS_KEY, undefined);
			try {
				latestCtx.ui.setWidget(WIDGET_KEY, painted.length > 0 ? painted : undefined, {
					placement: "aboveEditor",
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
		const sendSince = pendingSends.values().next().value?.since;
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
		for (const [key, send] of pendingSends) {
			if (now - send.since > SEND_TTL_MS) pendingSends.delete(key);
		}
		for (const [key, wait] of pendingLateWaits) {
			if (now - wait.since > LATE_WAIT_TTL_MS) pendingLateWaits.delete(key);
		}
	};

	// 统一刷新：传入 ctx 时更新引用；先识别回信、同步 wait 节点、重建清单、再渲染。
	const refresh = (ctx?: ExtensionContext): void => {
		if (ctx) latestCtx = ctx;
		pruneExpiredWindows();
		if (latestCtx) reconcileReplies(latestCtx);
		syncWaitNodes();
		rebuildProcessItems();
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
			const peer = peerLabel(args);
			if (isSendLike(toolName, args)) {
				// 主动判断：消息里写明「无需回复」的 fire-and-forget 委派，没有要等的东西，不计入等待窗口
				if (!isNoReplyMessage(args)) pendingSends.set(key, { since: Date.now(), peer });
			} else if (isAskLike(toolName, args)) {
				pendingAsks.set(key, { peer });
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
					const stored = pendingAsks.get(toolCallId);
					pendingAsks.delete(toolCallId);
					pendingLateWaits.set(toolCallId, { peer: stored?.peer ?? peerLabel(input ?? {}), since: Date.now() });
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

	// ---- 外部活动上报：后台命令起止等 → 立刻重扫进程清单 ----
	// 协议：pi.events 事件 `agent-wait-banner:activity`，载荷 { source, active }（background-tasks 发）。
	// 2026-12-29：不再按来源单独计数（后台命令本身就是 tmux 里的进程，重扫即可），事件只当刷新信号。
	pi.events.on(ACTIVITY_EVENT, (data: unknown) => {
		try {
			const d = data as { source?: unknown; active?: unknown };
			if (typeof d?.source !== "string" || !d.source || typeof d.active !== "boolean") return;
			void refreshProcesses();
		} catch {
			// 防御性放行
		}
	});

	// ---- 会话（重）开始：重置全部状态并清掉上一条会话可能残留的状态行 ----
	pi.on("session_start", async (_event, ctx) => {
		pendingSends.clear();
		pendingAsks.clear();
		pendingLateWaits.clear();
		notifiedUnresolved.clear();
		try {
			const id = String(ctx.sessionManager.getSessionId() ?? "");
			mySessionId = id;
			const inherited = (
				process.env.PI_PROCESS_ROOT ??
				process.env.PI_TREE_ROOT ??
				process.env.PI_CHAIN_ROOT ??
				""
			).trim();
			// 与 agent-call.ts 同口径：跑在 tmux 里却没继承到 tree-root 的会话不自封为根（留空等归属解析）。
			myTreeRoot = inherited || (process.env.TMUX ? "" : id);
		} catch {
			mySessionId = "";
			myTreeRoot = "";
		}
		clearMyWaitNodes(); // 删上一条会话（同一 sessionId 恢复）可能残留的 wait 节点
		processItems = [];
		scannedItems = [];
		busy = false;
		seedLateWaitsFromHistory(ctx);
		refresh(ctx);
		void refreshProcesses();
	});

	// ---- 会话退出：删掉本会话写过的 wait 节点（不留无主的等待进程） ----
	pi.on("session_shutdown", async () => {
		clearMyWaitNodes();
	});

	// 30 秒兜底轮询（等待期间没有任何事件、回信悄悄到达时也能及时清窗）；顺带看门狗。
	try {
		// process-tree（2026-12-28 用户立，2026-12-29 更名）：tree-root 消失后，节点必须自尽（不留无根残树）。
		// 每 30 秒核对一次：自己不是 root 且树根已不在 intercom 在线列表里，连续两次确认后退出。
		let orphanChecks = 0;
		const checkTreeRootAlive = async (): Promise<void> => {
			try {
				const id = mySessionId;
				if (!id) return;
				const root = readTreeNode(id)?.root ?? "";
				if (!root || root === id) return; // 没有记录 / root 自己不做这个检查
				const r = await pi.exec(findIntercomCli(), ["list", "--json"], { timeout: 10_000 });
				if (r.code !== 0) return;
				const parsed = JSON.parse(String(r.stdout ?? "{}")) as { sessions?: Array<{ id?: string }> };
				const alive = (parsed.sessions ?? []).some((item) => (item.id ?? "").startsWith(root.slice(0, 8)));
				orphanChecks = alive ? 0 : orphanChecks + 1;
				if (orphanChecks >= 2) process.exit(0);
			} catch {
				// 检查失败不退出
			}
		};

		const timer = setInterval(() => {
			refresh();
			void refreshProcesses();
			void checkTreeRootAlive();
		}, 30_000);
		(timer as { unref?: () => void }).unref?.();
	} catch {
		// 防御性放行
	}
}