/**
 * Agent Call Extension（agentCall）
 *
 * 跨会话调用工具（基于 pi-intercom）：确保目标 pi 会话在线（不在线则自动启动），
 * 然后发送消息——mode=ask 阻塞等待回复，mode=send 仅投递通知。
 *
 * 解决「对方会话没开着，任务被阻塞」的问题：
 *   1. 用 `pi-intercom list --json` 检查目标是否在线；
 *   2. 不在线时用 tmux 在目标项目目录启动 `pi -n <名字>`（名字即 pi-intercom 别名）；
 *   3. 轮询等待对方注册到 intercom，再发送消息。
 *
 * 两条发送通道（各有取舍，均已按 pi-intercom 的官方接口实现）：
 *   - send：走 pi-intercom 的扩展 Outbox 事件通道（intercom:outbox-request），
 *     消息以「本会话」身份发出，对方能正确看到发送者；
 *   - ask：走 pi-intercom CLI（阻塞等待回复，超时可控）。CLI 以工具身份注册
 *     （pi-intercom-cli），因此消息会自动附带「来自会话 <名字>」签名，
 *     接收方按签名回复即可（回复经 pending-ask 通道返回本工具）。
 *
 * 依赖：pi-intercom（`pi install npm:pi-intercom`）+ tmux + pi 命令可用。
 *
 * 环境变量（均可选）：
 *   PI_INTERCOM_CLI   pi-intercom CLI 路径覆盖（默认探测 ~/.pi/agent/npm/node_modules/.bin/pi-intercom）
 *   PI_AGENT_BIN      启动新会话用的 pi 命令（默认 "pi"）
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve as pathResolve, sep } from "node:path";
import { homedir } from "node:os";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const DEFAULT_WAIT_SECONDS = 20;
const DEFAULT_TIMEOUT_MS = 120_000;
const OUTBOX_REQUEST_EVENT = "intercom:outbox-request";
const OUTBOX_RESULT_EVENT = "intercom:outbox-result";
const OUTBOX_TIMEOUT_MS = 20_000;

interface SessionInfo {
	name?: string;
	id?: string;
	status?: string;
	cwd?: string;
}

interface OutboxResult {
	requestId?: string;
	status?: string;
	code?: string;
	detail?: string;
	messageId?: string;
}

function findIntercomCli(): string {
	const fromEnv = process.env.PI_INTERCOM_CLI;
	if (fromEnv) return fromEnv;
	const candidate = join(homedir(), ".pi", "agent", "npm", "node_modules", ".bin", "pi-intercom");
	if (existsSync(candidate)) return candidate;
	return "pi-intercom";
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 会话目录角色（2026-12-18 用户重新定义，取代 2026-11-25 版）：
 *   - agentLeader：cwd 是 Agent 项目主工作区的 main（/ master）分支；
 *   - projLeader：cwd 是已登记子项目主工作区的 main（/ master）分支；
 *   - agentWorker：Agent 项目非 main 分支 worktree；
 *   - projWorker：子项目非 main 分支 worktree。
 *
 * 角色只看两件事：cwd 所在项目 + 当前是否停在 main 分支。主工作区被切到非 main 分支时同样算 Worker。
 * 权限：agentLeader ⊃ 名下全部子项目的 projLeader ⊃ 该项目 projWorker；Worker 只干当前 worktree 的活。
 *
 * 呼叫协议（2026-12-18 用户立；2026-12-27 补编号约定）：
 *   - 子项目会话按 `<项目名>-projLeader` / `<项目名>-projWorker-<编号>` 命名，不用负责人名字；
 *     **Worker 名字必须带编号**（`-1` / `-2` …，同一 worktree 内多开也不会撞名），
 *     跨会话联络一律用 session-id（编号只是人眼看的名牌，不能当唯一地址）；
 *   - 只能 call 「自己负责的项目」的 projLeader / projWorker；别人的子项目一律不直接 contact，
 *     而是 call 它的负责人（该 Agent 的 agentLeader，在 Agent 项目根），由负责人建 worktree
 *     并派 `<项目名>-projWorker-<编号>` 干活。
 *
 * 校验按 `~/.pi/agent/docs/agents-registry.md`：Agent 名单取「智能体命名注册表」的「项目（仓库）」列，
 * 子项目名单取「子项目映射」表第一列（`assistant-agent（Kit）` 取括号前的项目名）与第二列；**不依赖
 * 「项目名以 Agent 结尾」这个旧命名约定**（2026-11-09 用户立：性质看 README 的 Type 徽章，名字只求简单）。
 * worktree 用 `.git` 文件里的 `gitdir:` 反查主仓库；角色再由「主仓库属于 Agent 项目还是子项目 + 当前分支」定。
 * 注册表不可读时退回旧的标记文件检查（AGENTS.md / .pi）。
 */
const REGISTRY = join(homedir(), ".pi", "agent", "docs", "agents-registry.md");

interface RegistryInfo {
	/** 已登记的 Agent 项目目录名（保留原大小写）。 */
	agents: Set<string>;
	/** 已登记的子项目目录名，小写 → 负责的 Agent 项目名。 */
	subprojects: Map<string, string>;
}

function cleanCell(raw: string): string {
	return raw.replace(/\*\*/g, "").replace(/`/g, "").trim();
}

/** 从「项目（仓库）」/「Agent 项目」单元格取项目名：去掉括号里的主管 agent 与反引号、加粗符号。 */
function extractProjectName(cell: string): string | undefined {
	const name = cleanCell(cell).split(/[（(]/)[0]?.trim() ?? "";
	return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) ? name : undefined;
}

/** 解析注册表：Agent 名单 + 「子项目映射」表的子项目名单。 */
function readRegistry(): RegistryInfo | undefined {
	try {
		const text = readFileSync(REGISTRY, "utf8");
		const agents = new Set<string>();
		const subprojects = new Map<string, string>();
		let table: "agents" | "subprojects" | undefined;
		for (const line of text.split("\n")) {
			const trimmed = line.trim();
			if (!trimmed.startsWith("|")) {
				table = undefined;
				continue;
			}
			const cells = trimmed.split("|").slice(1, -1).map(cleanCell);
			if (cells.every((c) => c === "" || /^:?-{2,}:?$/.test(c))) continue; // 分隔行
			// 表头判定：不再依赖项目名后缀，只看列名
			if (/^名称$/.test(cells[0] ?? "") && /项目/.test(cells[1] ?? "")) {
				table = "agents";
				continue;
			}
			if (/Agent\s*项目/.test(cells[0] ?? "") && /子项目/.test(cells[1] ?? "")) {
				table = "subprojects";
				continue;
			}
			if (table === "agents") {
				const project = extractProjectName(cells[1] ?? "");
				if (project) agents.add(project);
			} else if (table === "subprojects") {
				const sub = cells[1] ?? "";
				const owner = extractProjectName(cells[0] ?? "");
				if (owner && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(sub)) subprojects.set(sub.toLowerCase(), owner);
			}
		}
		return agents.size > 0 || subprojects.size > 0 ? { agents, subprojects } : undefined;
	} catch {
		return undefined;
	}
}

function expandDir(dir: string): string {
	return dir === "~" ? homedir() : dir.startsWith("~/") ? join(homedir(), dir.slice(2)) : dir;
}

/** 若 dir 是 git worktree，返回其主仓库根目录；否则返回 undefined（普通仓库的 .git 是目录）。 */
function mainRepoOfWorktree(dir: string): string | undefined {
	const gitPath = join(dir, ".git");
	try {
		if (!statSync(gitPath).isFile()) return undefined;
		const content = readFileSync(gitPath, "utf8");
		const m = /^\s*gitdir:\s*(.+?)\s*$/m.exec(content);
		if (!m) return undefined;
		const gitdir = m[1];
		const marker = `${sep}.git${sep}worktrees${sep}`;
		const idx = gitdir.lastIndexOf(marker);
		if (idx < 0) return undefined;
		return gitdir.slice(0, idx);
	} catch {
		return undefined;
	}
}

type Role = "agentLeader" | "projLeader" | "agentWorker" | "projWorker";

type HeadInfo = { kind: "branch"; name: string } | { kind: "detached" } | { kind: "none" };

/** 读目录当前 HEAD：main workspace 读 `.git/HEAD`，worktree 读 gitdir 里的 HEAD。 */
function readHead(dir: string): HeadInfo {
	const gitPath = join(dir, ".git");
	let headPath: string | undefined;
	try {
		const st = statSync(gitPath);
		if (st.isDirectory()) {
			headPath = join(gitPath, "HEAD");
		} else {
			const m = /^\s*gitdir:\s*(.+?)\s*$/m.exec(readFileSync(gitPath, "utf8"));
			if (!m) return { kind: "none" };
			const gitdir = isAbsolute(m[1]) ? m[1] : pathResolve(dir, m[1]);
			headPath = join(gitdir, "HEAD");
		}
	} catch {
		return { kind: "none" };
	}
	try {
		const raw = readFileSync(headPath, "utf8").trim();
		const m = /^ref:\s*refs\/heads\/(.+)$/.exec(raw);
		return m ? { kind: "branch", name: m[1] } : { kind: "detached" };
	} catch {
		return { kind: "none" };
	}
}

/** 只有 main / master（或没有 git 信息的已登记目录）算主分支；detached HEAD 一律算 Worker。 */
function isMainBranch(head: HeadInfo): boolean {
	return head.kind === "none" || (head.kind === "branch" && (head.name === "main" || head.name === "master"));
}

type DirCheck =
	| { ok: true; role: Role; project: string; worktree: boolean; ownerAgent?: string }
	| { ok: false; detail: string };

function checkSessionDir(dir: string): DirCheck {
	const expanded = expandDir(dir);
	let stat;
	try {
		stat = statSync(expanded);
	} catch {
		return { ok: false, detail: `目标目录不存在：「${dir}」` };
	}
	if (!stat.isDirectory()) return { ok: false, detail: `目标不是目录：「${dir}」` };

	const info = readRegistry();
	const name = basename(expanded);
	const lower = name.toLowerCase();

	if (!info) {
		// 注册表不可读时的退路：标记文件存在性检查（子项目同样有 AGENTS.md / .pi）
		const markers = [join(expanded, "AGENTS.md"), join(expanded, ".pi")];
		if (markers.some((m) => existsSync(m))) return { ok: true, role: "worker", project: name, worktree: false };
		return { ok: false, detail: `拒绝唤醒：注册表（${REGISTRY}）不可读，且目录「${dir}」根目录没有 AGENTS.md / .pi。` };
	}

	const mainRepo = mainRepoOfWorktree(expanded);
	const mainName = mainRepo ? basename(mainRepo) : undefined;

	let projectKind: "agent" | "sub" | undefined;
	let projectName = name;
	if ([...info.agents].some((n) => n.toLowerCase() === lower)) {
		projectKind = "agent";
	} else if (info.subprojects.has(lower)) {
		projectKind = "sub";
	} else if (mainName) {
		projectName = mainName;
		if ([...info.agents].some((n) => n.toLowerCase() === mainName.toLowerCase())) projectKind = "agent";
		else if (info.subprojects.has(mainName.toLowerCase())) projectKind = "sub";
	}

	if (!projectKind) {
		return {
			ok: false,
			detail:
				`拒绝唤醒：目录「${dir}」不是已登记的 Agent 项目 / 子项目，也不是它们的 git worktree` +
				`（按 ~/.pi/agent/docs/agents-registry.md 校验；角色看项目类型 + 当前分支：Agent 项目 main → agentLeader / 非 main → agentWorker；子项目 main → projLeader / 非 main → projWorker）。`,
		};
	}

	const onMain = isMainBranch(readHead(expanded));
	const role: Role = onMain
		? (projectKind === "agent" ? "agentLeader" : "projLeader")
		: (projectKind === "agent" ? "agentWorker" : "projWorker");
	const ownerAgent = projectKind === "sub" ? info.subprojects.get(projectName.toLowerCase()) : undefined;
	return { ok: true, role, project: projectName, worktree: Boolean(mainRepo), ownerAgent };
}

/** 子项目会话的约定名字：`<项目名>-projLeader` / `<项目名>-projWorker-<编号>`（2026-12-27）。 */
function expectedSessionName(check: { role: Role; project: string }): string | undefined {
	if (check.role === "projLeader") return `${check.project}-projLeader`;
	if (check.role === "projWorker") return `${check.project}-projWorker`;
	return undefined;
}

/**
 * 名字是否合约定：projLeader 精确匹配；projWorker 允许（并推荐）`-<编号>` 后缀。
 * 2026-12-27 用户立：多个 Worker 并行时名字本身要能区分，否则 `agentWake` 只认名字会认错人；
 * 跨会话联络仍用 session-id（编号不是唯一地址）。
 */
function sessionNameMatches(expected: string, requested: string): boolean {
	if (requested === expected) return true;
	if (!expected.endsWith("-projWorker")) return false;
	const base = expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`^${base}-\\d+$`).test(requested);
}

/** 本会话（caller）身份：由 cwd 解析；解析不了（未登记目录）就当没有项目身份。 */
function callerIdentity(): { ok: true; role: Role; project: string; ownerAgent?: string } | { ok: false } {
	const check = checkSessionDir(process.cwd());
	return check.ok ? check : { ok: false };
}

/**
 * 呼叫许可：子项目只能由「负责它的 Agent」或该项目自己的会话发起联系，且会话名要符合约定。
 * 返回拒绝理由；通过则返回 undefined。
 */
function checkCallPermission(
	target: { role: Role; project: string; ownerAgent?: string },
	requestedName: string,
): string | undefined {
	const expected = expectedSessionName(target);
	if (expected && !sessionNameMatches(expected, requestedName)) {
		return `子项目会话按约定命名为「${expected}」（Worker 带编号，如「${expected}-1」；当前传的是「${requestedName}」）。`;
	}
	if (!target.ownerAgent) return undefined; // Agent 项目本身不受此限
	const caller = callerIdentity();
	const sameProject = caller.ok && caller.project.toLowerCase() === target.project.toLowerCase();
	const ownsProject =
		caller.ok &&
		caller.project.toLowerCase() === target.ownerAgent.toLowerCase() &&
		(caller.role === "agentLeader" || caller.role === "agentWorker");
	if (sameProject || ownsProject) return undefined;
	return (
		`「${target.project}」归 ${target.ownerAgent} 负责：本会话不能直接联系它的 projLeader / projWorker。\n` +
		`正确做法：call ${target.ownerAgent}（Agent 项目根，dir: ~/Developer/${target.ownerAgent}）说明要改什么，` +
		`由它建 worktree、再派「${target.project}-projWorker」在 worktree 上干活。`
	);
}

/** 只给名字（没给 dir）时的兜底校验：按 `<项目>-projLeader|projWorker[-<编号>]` 反查归属再判许可。 */
function checkCallPermissionByName(name: string): string | undefined {
	const m = /^(.+?)-(projLeader|projWorker)(?:-\d+)?$/.exec(name);
	if (!m) return undefined;
	const project = m[1];
	const owner = readRegistry()?.subprojects.get(project.toLowerCase());
	if (!owner) return undefined;
	return checkCallPermission({ role: m[2] as Role, project, ownerAgent: owner }, name);
}

async function listSessions(pi: ExtensionAPI, signal?: AbortSignal): Promise<SessionInfo[]> {
	const cli = findIntercomCli();
	const result = await pi.exec(cli, ["list", "--json"], { signal, timeout: 15_000 });
	if (result.code !== 0) {
		throw new Error(`pi-intercom list 失败（退出码 ${result.code}）：${(result.stderr || result.stdout).trim().slice(0, 300)}`);
	}
	try {
		const data = JSON.parse(result.stdout) as { sessions?: SessionInfo[] };
		return data.sessions ?? [];
	} catch {
		throw new Error(`pi-intercom list 输出无法解析：${result.stdout.slice(0, 200)}`);
	}
}

/** 从会话列表里找目标：名字全匹配，或 session-id 前缀匹配。 */
function findSession(sessions: SessionInfo[], nameOrId: string): SessionInfo | undefined {
	return sessions.find(
		(s) =>
			s.name === nameOrId ||
			(typeof s.id === "string" && s.id.length > 0 && (s.id === nameOrId || s.id.startsWith(nameOrId))),
	);
}

async function isOnline(pi: ExtensionAPI, nameOrId: string, signal?: AbortSignal): Promise<boolean> {
	const sessions = await listSessions(pi, signal);
	return findSession(sessions, nameOrId) !== undefined;
}

async function wakeSession(
	pi: ExtensionAPI,
	name: string,
	dir: string,
	waitSeconds: number,
	signal?: AbortSignal,
): Promise<{ ok: boolean; detail: string }> {
	if (await isOnline(pi, name, signal)) {
		return { ok: true, detail: `会话「${name}」已在线` };
	}
	const check = checkSessionDir(dir);
	if (!check.ok) return { ok: false, detail: check.detail };
	const tmuxSession = `pi-${name}`;
	const has = await pi.exec("tmux", ["has-session", "-t", tmuxSession], { signal, timeout: 5_000 });
	if (has.code !== 0) {
		const piBin = process.env.PI_AGENT_BIN ?? "pi";
		// process-tree（2026-12-29 用户改）：子进程用 PI_PROCESS_ROOT 继承本会话的 tree-root；
		// 旧名 PI_TREE_ROOT / PI_CHAIN_ROOT 一并带上（过渡期里仍在跑旧代码的会话读旧名）。
		// 跨机时同样可通过 SSH 环境变量透传。
		const treeEnv = myTreeRoot
			? `env PI_PROCESS_ROOT=${myTreeRoot} PI_TREE_ROOT=${myTreeRoot} PI_CHAIN_ROOT=${myTreeRoot} `
			: "";
		const start = await pi.exec(
			"tmux",
			// `-a` 必带：子项目有 .pi/settings.json，会触发「信任本项目」判定；tmux 后台会话没有
			// 人能应答信任提示，不带 -a 会卡死在提示上、永远不注册（2026-11-07 实测确认）。
			["new-session", "-d", "-s", tmuxSession, "-c", expandDir(dir), `${treeEnv}${piBin} -n ${name} -a`],
			{ signal, timeout: 10_000 },
		);
		if (start.code !== 0) {
			return { ok: false, detail: `启动 tmux 会话失败：${(start.stderr || start.stdout).trim().slice(0, 300)}` };
		}
		// 子会话注册到 intercom 之前，footer / 清理都靠这条占位记录认归属（tmux 名 → tree-root）。
		recordSpawn(tmuxSession, myTreeRoot, expandDir(dir));
	}
	for (let i = 1; i <= waitSeconds; i++) {
		if (signal?.aborted) return { ok: false, detail: "已取消" };
		await sleep(1_000);
		if (await isOnline(pi, name, signal)) {
			return { ok: true, detail: `已唤醒「${name}」（${check.role}，${i} 秒完成注册）` };
		}
	}
	return { ok: false, detail: `等待 ${waitSeconds} 秒后「${name}」仍未注册到 intercom（可检查目标目录是否正确）` };
}

// ---------------------------------------------------------------------------
// process-tree（2026-12-29 用户改：原 session-tree / subagent chain 统一为 process-tree）
//
// 用户面对的是「前端进程」（他自己开的那个 pi 会话）——它是这棵 process-tree 的 tree-root。
// 由树内任意节点拉起的东西都是这棵树的节点，统一叫 **bg-process**，不再分「会话」和「任务」：
//   - pi 会话（agentCall / agentWake 拉起，headless 运行）；
//   - 后台命令（backgroundRun 在 tmux 里跑的命令）。
// 规则（2026-12-28 用户立，2026-12-29 更名）：
//   - 节点记自己的 tree-root（环境变量 PI_PROCESS_ROOT 继承；旧名 PI_TREE_ROOT / PI_CHAIN_ROOT 仅兼容）；
//   - 跨树隔离：agentCall / agentWake 只能碰与自己同一个 tree-root 的节点；
//   - 清理边界：只清本树节点，其它树与「未归属」节点一律不碰；
//   - 生命周期：root 消失 → 整棵树关闭（不留无根残树；后台命令除外，见 shutdownTree）。
// 状态：~/.pi/agent/state/process-trees/<节点 id>.json
//   - pi 会话：<sessionId>.json = { kind: "session", root, cwd, tmux?, updatedAt }
//   - 后台命令：<tmux 会话名>.json = { kind: "task", root, cwd, label?, updatedAt }
//   - 改名前留下的 `state/trees/` 只读兜底（旧会话还在写那边），新记录一律写新目录。
// ---------------------------------------------------------------------------
const TREE_DIR = join(homedir(), ".pi", "agent", "state", "process-trees");
const LEGACY_TREE_DIR = join(homedir(), ".pi", "agent", "state", "trees");

type ProcessKind = "session" | "task" | "wait";
type ProcessNode = {
	kind: ProcessKind;
	root: string;
	cwd?: string;
	/** pi 会话节点：承载它的 tmux 会话名（footer 反查归属用）。 */
	tmux?: string;
	/** 后台命令节点：可读标签（footer 明细用）。 */
	label?: string;
	updatedAt?: number;
};

function parseNode(raw: unknown): ProcessNode | undefined {
	const node = raw as Partial<ProcessNode> | null;
	if (!node || typeof node.root !== "string" || !node.root) return undefined;
	return {
		kind: node.kind === "task" ? "task" : node.kind === "wait" ? "wait" : "session",
		root: node.root,
		cwd: typeof node.cwd === "string" ? node.cwd : undefined,
		tmux: typeof node.tmux === "string" ? node.tmux : undefined,
		label: typeof node.label === "string" ? node.label : undefined,
		updatedAt: typeof node.updatedAt === "number" ? node.updatedAt : undefined,
	};
}

/** 读节点：新目录优先、旧目录兜底。 */
function readNode(id: string): ProcessNode | undefined {
	for (const dir of [TREE_DIR, LEGACY_TREE_DIR]) {
		try {
			return parseNode(JSON.parse(readFileSync(join(dir, `${id}.json`), "utf8")));
		} catch {
			// 该目录没有这条记录，继续看下一个
		}
	}
	return undefined;
}

function writeNode(id: string, node: ProcessNode): void {
	if (!id || !node.root) return;
	try {
		mkdirSync(TREE_DIR, { recursive: true });
		writeFileSync(join(TREE_DIR, `${id}.json`), JSON.stringify({ ...node, updatedAt: Date.now() }, null, 2));
	} catch {
		// 状态写不进去不影响主流程：只是树归属信息缺失
	}
}

function removeNode(id: string): void {
	try {
		const file = join(TREE_DIR, `${id}.json`);
		if (existsSync(file)) unlinkSync(file);
	} catch {
		// 删不掉只多留一条过期节点：无害
	}
}

/** 列出全部节点（新目录覆盖旧目录的同名记录）。 */
function listNodes(): Array<{ id: string; node: ProcessNode }> {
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
				const node = parseNode(JSON.parse(readFileSync(join(dir, name), "utf8")));
				if (node) out.set(name.slice(0, -5), node);
			} catch {
				// 坏文件跳过
			}
		}
	}
	return [...out.entries()].map(([id, node]) => ({ id, node }));
}

/** 本会话 id 与它在 process-tree 里的 tree-root（session_start 时确定）。 */
let mySessionId = "";
/** 本会话所在的 process-tree 根（tree-root）。 */
let myTreeRoot = "";

/** 目标节点的 tree-root：查不到记录时返回 undefined（视为新节点）。 */
function treeRootOf(sessionId: string | undefined): string | undefined {
	if (!sessionId) return undefined;
	const direct = readNode(sessionId)?.root;
	if (direct) return direct;
	// 2026-12-30：节点可能只按 tmux 名落盘（`pi-<alias>.json`）而不带 session-id 键；
	// 这时扫一遍所有节点：只要有节点的 root === 目标 sessionId，说明它就是自己的根。
	for (const { node } of listNodes()) {
		if (node.root === sessionId) return sessionId;
	}
	return undefined;
}

/** 自己所在的 tmux 会话名（不在 tmux 里 / 取不到时返回空串）。 */
async function ownTmuxName(pi: ExtensionAPI): Promise<string> {
	const pane = process.env.TMUX_PANE ?? "";
	if (!process.env.TMUX || !pane) return "";
	try {
		const r = await pi.exec("tmux", ["display-message", "-p", "-t", pane, "#S"], { timeout: 3_000 });
		return r.code === 0 ? String(r.stdout ?? "").trim() : "";
	} catch {
		return "";
	}
}

/** 拉起子会话时先登记占位节点（tmux 名 → tree-root）：它注册到 intercom 之前 footer 也能认出归属。 */
/** 把发出消息的首行登记为 peer 的当前任务摘要（供 footer 明细展示）。 */
function recordTaskLabel(peer: string, message: string): void {
	try {
		const task = String(message ?? "")
			.split("\n")
			.map((l) => l.trim())
			.find((l) => l.length > 0);
		if (!task || !peer) return;
		const short = task.length > 40 ? task.slice(0, 40) + "…" : task;
		mkdirSync(TREE_DIR, { recursive: true });
		writeFileSync(
			join(TREE_DIR, `task-${peer.replace(/[^A-Za-z0-9._-]/g, "-")}.json`),
			JSON.stringify({ kind: "task-label", peer, task: short, updatedAt: Date.now() }, null, 2),
		);
	} catch {
		// 写不进去只影响 footer 明细展示
	}
}

function recordSpawn(tmuxName: string, root: string, cwd?: string): void {
	if (!tmuxName || !root) return;
	writeNode(tmuxName, { kind: "session", root, cwd });
}

/** 跨树拒绝：目标 tree-root ≠ 本会话的 tree-root（且两边都有记录）时返回拒绝文案。 */
function treeDenial(targetSessionId: string | undefined, targetLabel: string): string | undefined {
	// 2026-12-30 用户立规收紧：**只能派给同根节点**。本会话自己没有根（NO ROOT）时同样拒绝派活——
	// 否则无根会话会成为跨树派单的漏洞口（此前 `!myTreeRoot` 直接放行，把任务派给了别的树）。
	if (!targetSessionId) return undefined;
	if (!myTreeRoot) {
		return `本会话无 process-tree 根（NO ROOT），按规则不得向其它会话派活（目标「${targetLabel}」）；请从带根的前端会话重新发起。`;
	}
	const targetRoot = treeRootOf(targetSessionId);
	if (!targetRoot) {
		// 目标没有根记录：无法证明同根 → 拒绝（宁严不松）
		return `无法确认「${targetLabel}」与本会话同根（目标无 process-tree 归属记录），拒绝派活。`;
	}
	if (targetRoot === myTreeRoot) return undefined;
	return (
		`跨 process-tree 被拒绝：「${targetLabel}」属于另一棵 process-tree（tree-root ${targetRoot.slice(0, 8)}…），` +
		`本会话的 tree-root 是 ${myTreeRoot.slice(0, 8)}…。\n` +
		"不同前端的 process-tree 之间不允许有交集：一个前端接的任务只能由它自己这棵树里的进程接手与汇报。\n" +
		"要它干活，请让它的前端会话（或该树内的节点）自己去 call/wake；需要跨项目配合时走「call 该项目的负责人」那条既有路径。"
	);
}

/** 关闭本 process-tree 里除自己外的所有 pi 会话节点（root 退出时调用）。 */
async function shutdownTree(pi: ExtensionAPI, rootId: string): Promise<void> {
	try {
		const nodes = listNodes().filter(({ node }) => node.root === rootId);
		if (nodes.length === 0) return;
		const panes = await pi.exec("tmux", ["list-panes", "-a", "-F", "#{session_name}\t#{pane_current_path}"], {
			timeout: 5_000,
		});
		if (panes.code !== 0) return;
		const own = await ownTmuxName(pi);
		const targets = new Set<string>();
		const cwds = new Set<string>();
		for (const { id, node } of nodes) {
			if (id === rootId) continue;
			// 等待节点（kind=wait，agent-wait-banner 写入）不对应 tmux 会话：整棵树关闭时一并删掉。
			if (node.kind === "wait") {
				removeNode(id);
				continue;
			}
			// 后台命令（backgroundRun / macminiRun）不在这里关：那些是「窗口挂了工作也不丢」的持久任务，
			// 重开 root 时由 background-tasks 收养（2026-11-16 用户立规）。
			if (id.startsWith("pi-") && !id.startsWith("pi-bg-") && !id.startsWith("pi-mm-")) targets.add(id);
			if (node.tmux && !node.tmux.startsWith("pi-bg-") && !node.tmux.startsWith("pi-mm-")) {
				targets.add(node.tmux);
			}
			if (node.cwd) cwds.add(node.cwd);
		}
		// 兜底：同 cwd 的后台 pi 会话（旧记录缺 tmux 字段时靠它）
		for (const row of String(panes.stdout ?? "").split("\n")) {
			const [name, path] = row.split("\t");
			if (!name || !name.startsWith("pi-") || name.startsWith("pi-bg-") || name.startsWith("pi-mm-")) continue;
			if (path && cwds.has(path)) targets.add(name);
		}
		targets.delete(own);
		for (const name of targets) {
			await pi.exec("tmux", ["kill-session", "-t", name], { timeout: 5_000 }).catch(() => undefined);
		}
	} catch {
		// 回收失败不阻塞退出
	}
}


export default function agentCallExtension(pi: ExtensionAPI) {
	// ---------------------------------------------------------------------------
	// Outbox 通道：send 模式以「本会话」身份发送（pi-intercom 扩展 API）
	// ---------------------------------------------------------------------------
	// 2026-12-28：root 退出 → 关闭整棵树的 pi 会话节点（不留没有 root 的残树）
	pi.on("session_shutdown", async (event) => {
		try {
			const reason = (event as { reason?: string })?.reason;
			if (reason === "reload") return; // reload 不是退出
			if (mySessionId && myTreeRoot && mySessionId === myTreeRoot) {
				await shutdownTree(pi, myTreeRoot);
			}
			if (mySessionId) removeNode(mySessionId);
		} catch {
			// 回收失败不阻塞退出
		}
	});

	// 记录本会话的 process-tree 归属：被别的会话带着 PI_PROCESS_ROOT 拉起 → 继承它的根；
	// 否则本会话就是自己这棵树的根（即用户直接开着的前端会话）。
	pi.on("session_start", async (_event, ctx) => {
		try {
			const id = String(ctx.sessionManager.getSessionId() ?? "");
			if (!id) return;
			mySessionId = id;
			const inherited = (
				process.env.PI_PROCESS_ROOT ??
				process.env.PI_TREE_ROOT ??
				process.env.PI_CHAIN_ROOT ??
				""
			).trim();
			// 2026-12-30 用户改：前端渲染了的 tmux 会话也可以自封为根——
			// tmux 可以挂在前端渲染（attached client ≥ 1），软件重启后 pi 进程仍活在 tmux 里，
			// 根不会随重启丢失。只有「tmux 里但无前端客户端附着」的会话才仍按无根处理。
			let tmuxFrontRendered = false;
			if (process.env.TMUX) {
				try {
					const r = await pi.exec("tmux", ["display-message", "-p", "-t", process.env.TMUX_PANE ?? "", "#{session_attached}"], { timeout: 3_000 });
					tmuxFrontRendered = r.code === 0 && Number(String(r.stdout ?? "").trim()) > 0;
				} catch {
					tmuxFrontRendered = false;
				}
			}
			// 2026-12-30 用户提：把 root 持久化回填——进程环境丢了的恢复会话，从盘上自己那份节点记录里把 root 读回来，
			// 并写回 process.env.PI_PROCESS_ROOT，让它派生的子会话继续继承同一棵树。
			let restoredRoot = "";
			if (!inherited) {
				try {
					const rec = JSON.parse(readFileSync(join(TREE_DIR, `${id}.json`), "utf8")) as { root?: string };
					const r = String(rec.root ?? "").trim();
					// 只接受「自己就是根」或「根节点记录仍在」的回填，避免复活半死的树
					if (r && (r === id || existsSync(join(TREE_DIR, `${r}.json`)))) restoredRoot = r;
				} catch {
					// 没有旧记录：按新会话处理
				}
			}
			myTreeRoot = inherited || restoredRoot || (!process.env.TMUX || tmuxFrontRendered ? id : "");
			if (myTreeRoot && !process.env.PI_PROCESS_ROOT) process.env.PI_PROCESS_ROOT = myTreeRoot;
			const tmux = await ownTmuxName(pi);
			writeNode(id, { kind: "session", root: myTreeRoot, cwd: process.cwd(), tmux: tmux || undefined });
		} catch {
			// 防御性放行
		}
	});

	// intercom 工具的 send/ask 也登记任务摘要（agentCall 走的是上面的 recordTaskLabel；这里补 intercom 直发那条路）
	pi.on("tool_call", async (event) => {
		try {
			const name = String((event as { toolName?: string }).toolName ?? "");
			if (name !== "intercom") return undefined;
			const input = ((event as { input?: Record<string, unknown> }).input ?? {}) as Record<string, unknown>;
			const action = String(input.action ?? "");
			const to = String(input.to ?? "");
			const message = String(input.message ?? "");
			if ((action === "send" || action === "ask") && to && message) recordTaskLabel(to, message);
		} catch {
			// 摘要登记失败不影响工具调用
		}
		return undefined;
	});

	const pendingOutbox = new Map<string, (result: OutboxResult) => void>();
	pi.events.on(OUTBOX_RESULT_EVENT, (result: OutboxResult) => {
		if (!result || typeof result.requestId !== "string") return;
		const resolver = pendingOutbox.get(result.requestId);
		if (resolver) {
			pendingOutbox.delete(result.requestId);
			resolver(result);
		}
	});

	async function sendViaOutbox(to: string, message: string): Promise<{ ok: boolean; detail: string }> {
		const requestId = `agentCall-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
		return await new Promise((resolve) => {
			const timer = setTimeout(() => {
				pendingOutbox.delete(requestId);
				resolve({ ok: false, detail: "等待 pi-intercom 发送结果超时（请确认本会话已启用 pi-intercom）" });
			}, OUTBOX_TIMEOUT_MS);
			pendingOutbox.set(requestId, (result) => {
				clearTimeout(timer);
				if (result.status === "sent") {
					resolve({
						ok: true,
						detail: `消息已送达「${to}」（以本会话身份发送${result.messageId ? `，消息 id ${result.messageId}` : ""}）`,
					});
				} else {
					resolve({
						ok: false,
						detail: `发送失败（${result.code ?? result.status ?? "未知"}）${result.detail ? `：${result.detail}` : ""}`,
					});
				}
			});
			pi.events.emit(OUTBOX_REQUEST_EVENT, {
				version: 1,
				requestId,
				extensionId: "agentCall",
				extensionName: "Agent Call",
				to,
				message,
			});
		});
	}

	// ---------------------------------------------------------------------------
	// CLI 通道：ask 模式阻塞等待回复（自动附加发送者签名）
	// ---------------------------------------------------------------------------
	async function askViaCli(
		name: string,
		message: string,
		timeoutMs: number,
		signal?: AbortSignal,
	): Promise<{ ok: boolean; detail: string; reply?: string }> {
		const sessionName = pi.getSessionName()?.trim();
		const signed = sessionName
			? `${message}\n\n（来自 pi 会话「${sessionName}」；请直接回复本会话。）`
			: message;
		const cli = findIntercomCli();
		const result = await pi.exec(
			cli,
			["ask", "--to", name, "--text", signed, "--json", "--timeout-ms", String(timeoutMs)],
			{ signal, timeout: timeoutMs + 20_000 },
		);
		let parsed: { ok?: boolean; error?: string; reply?: string; text?: string } | undefined;
		try {
			parsed = JSON.parse(result.stdout);
		} catch {
			parsed = undefined;
		}
		if (result.code === 0 && (parsed?.ok ?? true)) {
			return { ok: true, detail: `「${name}」的回复已收到`, reply: parsed?.reply ?? parsed?.text };
		}
		if (result.code === 2) {
			return { ok: false, detail: `等待「${name}」回复超时（${Math.round(timeoutMs / 1000)} 秒）` };
		}
		const err = parsed?.error ?? (result.stderr || result.stdout).trim().slice(0, 300);
		return { ok: false, detail: `发送失败（退出码 ${result.code}）：${err}` };
	}

	// ---------------------------------------------------------------------------
	// 工具注册
	// ---------------------------------------------------------------------------
	pi.registerTool({
		name: "agentWake",
		label: "Agent Wake",
		description:
			"确保另一个 pi 会话（pi-intercom 互通）处于在线状态：若不在线，则在指定项目目录用 tmux 启动一个新 pi 会话（pi -n <名字>，名字即 intercom 别名）并等待其注册。dir 支持四类目录（按 ~/.pi/agent/docs/agents-registry.md 校验）：Agent 项目根（停在 main → agentLeader）；Agent 项目的 git worktree（agentWorker）；已登记子项目根（停在 main → projLeader，名字必须是 <项目名>-projLeader）；子项目的 git worktree（projWorker，名字必须是 <项目名>-projWorker-<编号>，如 cmux-projWorker-1）。角色由「项目类型 + 目标目录当前分支」判定，主工作区被切到非 main 分支也算 Worker。子项目只能由负责它的 Agent 或该项目自己的会话联系，其它会话会被拒绝（应 call 负责人）。启动命令带 -a 信任项目文件（子项目有 .pi/settings.json，不带会卡在信任提示上）。非以上四类目录会被拒绝。",
		parameters: Type.Object({
			name: Type.String({ description: "目标会话名字（pi-intercom 别名，与 /alias 或 pi -n 设置一致）——唤醒只认名字（新会话按此名字启动）" }),
			dir: Type.String({ description: "目标会话的启动工作目录：Agent 项目根（main → agentLeader）/ Agent 项目的 git worktree（agentWorker）/ 已登记子项目根（main → projLeader）/ 子项目的 git worktree（projWorker）——按 ~/.pi/agent/docs/agents-registry.md 校验、按当前分支判角色，其它目录会被拒绝；子项目会话名必须为 <项目名>-projLeader / <项目名>-projWorker-<编号>（Worker 带编号，跨会话联络用 session-id）；绝对路径或 ~ 开头" }),
			wait_seconds: Type.Optional(
				Type.Number({ description: `等待注册的最长秒数（默认 ${DEFAULT_WAIT_SECONDS}）`, minimum: 3, maximum: 120 }),
			),
		}),
		async execute(_toolCallId, params, signal) {
			const name = String(params.name ?? "").trim();
			const dir = String(params.dir ?? "").trim();
			if (!NAME_RE.test(name)) {
				return { content: [{ type: "text", text: `名字不合法：「${name}」——只允许字母、数字、点、下划线、连字符（首字符须为字母或数字）` }] };
			}
			if (!dir) {
				return { content: [{ type: "text", text: "缺少 dir：需要目标项目的目录路径才能启动会话。" }] };
			}
			// 呼叫协议（2026-12-18）：子项目只能由负责它的 Agent 或该项目自己的会话联系，
			// 且会话名必须是 <项目名>-projLeader / <项目名>-projWorker-<编号>。
			const target = checkSessionDir(dir);
			if (target.ok) {
				const denial = checkCallPermission(target, name);
				if (denial) return { content: [{ type: "text", text: `❌ ${denial}` }] };
			}
			try {
				const online = findSession(await listSessions(pi, signal), name);
				const treeDenied = treeDenial(online?.id, online?.name ?? name);
				if (treeDenied) return { content: [{ type: "text", text: `❌ ${treeDenied}` }] };
			} catch {
				// 列不出来就交给后续唤醒流程处理
			}
			const wait = Math.min(Math.max(Number(params.wait_seconds ?? DEFAULT_WAIT_SECONDS), 3), 120);
			try {
				const r = await wakeSession(pi, name, dir, wait, signal);
				return { content: [{ type: "text", text: r.ok ? `✅ ${r.detail}` : `❌ ${r.detail}` }] };
			} catch (error) {
				return { content: [{ type: "text", text: `❌ 唤醒失败：${error instanceof Error ? error.message : String(error)}` }] };
			}
		},
	});

	pi.registerTool({
		name: "agentCall",
		label: "Agent Call",
		description:
			"调用另一个 pi 会话（pi-intercom 互通）：先确保对方在线（不在线且提供了 dir 时自动唤醒），再发送消息。mode=send 以本会话身份发送通知（不等待）；mode=ask（默认）阻塞等待对方回复。消息为纯文本，对方看不到本会话上下文，请自带背景与明确请求。",
		parameters: Type.Object({
			name: Type.String({ description: "目标会话：pi-intercom 别名（人格名，如 Kit）或 session-id（或其短前缀，`pi-intercom list` 可见）——同一个 agent 可多开同名会话，此时用 session-id 唯一定位" }),
			message: Type.String({ description: "消息内容（对方看不到本会话上下文，请自带背景与明确请求）" }),
			dir: Type.Optional(Type.String({ description: "目标会话工作目录；对方不在线时用它自动唤醒。允许：Agent 项目根（main → agentLeader）/ Agent 项目的 git worktree（agentWorker）/ 已登记子项目根（main → projLeader）/ 子项目的 git worktree（projWorker）——按注册表校验、按当前分支判角色，其它目录会被拒绝；子项目会话名必须为 <项目名>-projLeader / <项目名>-projWorker-<编号>（Worker 带编号，跨会话联络用 session-id）；建议总是提供" })),
			mode: Type.Optional(
				StringEnum(["ask", "send"] as const, { description: "ask=阻塞等回复（默认）；send=仅通知、以本会话身份发送" }),
			),
			timeout_ms: Type.Optional(
				Type.Number({ description: `ask 等待回复的超时毫秒数（默认 ${DEFAULT_TIMEOUT_MS}）`, minimum: 10_000, maximum: 1_800_000 }),
			),
		}),
		async execute(_toolCallId, params, signal, onUpdate) {
			const name = String(params.name ?? "").trim();
			const message = String(params.message ?? "").trim();
			const dir = typeof params.dir === "string" ? params.dir.trim() : "";
			const mode = (params.mode === "send" ? "send" : "ask") as "ask" | "send";
			const timeoutMs = Math.min(Math.max(Number(params.timeout_ms ?? DEFAULT_TIMEOUT_MS), 10_000), 1_800_000);

			if (!NAME_RE.test(name)) {
				return { content: [{ type: "text", text: `名字不合法：「${name}」——只允许字母、数字、点、下划线、连字符（首字符须为字母或数字）` }] };
			}
			if (!message) {
				return { content: [{ type: "text", text: "消息内容不能为空。" }] };
			}
			try {
				const sessions = await listSessions(pi, signal);
				const found = findSession(sessions, name);
				// 呼叫许可（2026-12-18）：目标目录优先用调用方传的 dir，其次用在线会话自己的 cwd；
				// 命名比对用「会话的真实名字」（按 session-id 呼叫时 requestedName 是 id，不能拿去比）。
				const treeDenied = treeDenial(found?.id, found?.name ?? name);
				if (treeDenied) return { content: [{ type: "text", text: `❌ ${treeDenied}` }] };
				const targetDir = dir || found?.cwd;
				if (targetDir) {
					const target = checkSessionDir(targetDir);
					if (target.ok) {
						const denial = checkCallPermission(target, found?.name ?? name);
						if (denial) return { content: [{ type: "text", text: `❌ ${denial}` }] };
					}
				} else {
					const denial = checkCallPermissionByName(name);
					if (denial) return { content: [{ type: "text", text: `❌ ${denial}` }] };
				}
				if (!found) {
					if (!dir) {
						return {
							content: [{
								type: "text",
								text: `「${name}」当前不在线，且未提供 dir——无法自动唤醒。请提供目标 Agent 项目目录后重试，或等对方开启会话（若 ${name} 是 session-id，说明该会话已结束）。`,
							}],
						};
					}
					onUpdate?.({ content: [{ type: "text", text: `「${name}」不在线，正在唤醒…` }] });
					const woke = await wakeSession(pi, name, dir, DEFAULT_WAIT_SECONDS, signal);
					if (!woke.ok) {
						return { content: [{ type: "text", text: `❌ 无法联系「${name}」：${woke.detail}` }] };
					}
					onUpdate?.({ content: [{ type: "text", text: `✅ ${woke.detail}，正在发送消息…` }] });
				}
				recordTaskLabel(name, message);
				if (mode === "send") {
					const sent = await sendViaOutbox(name, message);
					return { content: [{ type: "text", text: sent.ok ? `✅ ${sent.detail}` : `❌ ${sent.detail}` }] };
				}
				const asked = await askViaCli(name, message, timeoutMs, signal);
				if (!asked.ok) {
					return { content: [{ type: "text", text: `❌ ${asked.detail}` }] };
				}
				const lines = [`✅ ${asked.detail}`];
				if (asked.reply) lines.push("", `「${name}」的回复：`, asked.reply);
				return { content: [{ type: "text", text: lines.join("\n") }] };
			} catch (error) {
				return { content: [{ type: "text", text: `❌ 调用失败：${error instanceof Error ? error.message : String(error)}` }] };
			}
		},
	});
}
