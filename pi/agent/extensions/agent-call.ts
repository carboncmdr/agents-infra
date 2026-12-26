/**
 * Agent Call Extension（agent-call）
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

import { existsSync, readFileSync, statSync } from "node:fs";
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
 * 呼叫协议（2026-12-18 用户立，工具强制）：
 *   - 子项目会话按 `<项目名>-projLeader` / `<项目名>-projWorker` 命名，不用负责人名字；
 *   - 只能 call 「自己负责的项目」的 projLeader / projWorker；别人的子项目一律不直接 contact，
 *     而是 call 它的负责人（该 Agent 的 agentLeader，在 Agent 项目根），由负责人建 worktree
 *     并派 `<项目名>-projWorker` 干活。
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

/** 子项目会话的约定名字：`<项目名>-projLeader` / `<项目名>-projWorker`。 */
function expectedSessionName(check: { role: Role; project: string }): string | undefined {
	if (check.role === "projLeader") return `${check.project}-projLeader`;
	if (check.role === "projWorker") return `${check.project}-projWorker`;
	return undefined;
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
	if (expected && requestedName !== expected) {
		return `子项目会话按约定命名为「${expected}」（当前传的是「${requestedName}」）。`;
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

/** 只给名字（没给 dir）时的兜底校验：按 `<项目>-projLeader|projWorker` 反查归属再判许可。 */
function checkCallPermissionByName(name: string): string | undefined {
	const m = /^(.+?)-(projLeader|projWorker)$/.exec(name);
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
		const start = await pi.exec(
			"tmux",
			// `-a` 必带：子项目有 .pi/settings.json，会触发「信任本项目」判定；tmux 后台会话没有
			// 人能应答信任提示，不带 -a 会卡死在提示上、永远不注册（2026-11-07 实测确认）。
			["new-session", "-d", "-s", tmuxSession, "-c", expandDir(dir), `${piBin} -n ${name} -a`],
			{ signal, timeout: 10_000 },
		);
		if (start.code !== 0) {
			return { ok: false, detail: `启动 tmux 会话失败：${(start.stderr || start.stdout).trim().slice(0, 300)}` };
		}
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
// Orca 通道（2026-12-26 加，迁移 Orca）：消息走 `orca orchestration send`，
// 目标是 Orca 的终端句柄（term_…）或结构化 chat 的 orcaSessionId。
// 只实现 `send`（单向）；`ask` 的 question/reply 语义尚未接，仍走 intercom。
// 仅当本会话跑在 Orca 里（环境里有 ORCA_TERMINAL_HANDLE）才启用。
// ---------------------------------------------------------------------------
type OrcaPeer = { address: string; label: string };

/** Orca CLI 可执行：优先 ORCA_CLI_BIN_DIR（Orca 终端里会设），否则 PATH 上的 orca。 */
function orcaBin(): string {
	const dir = (process.env.ORCA_CLI_BIN_DIR ?? "").trim();
	return dir ? join(dir, "orca") : "orca";
}

async function orcaTerminals(
	pi: ExtensionAPI,
	signal?: AbortSignal,
): Promise<Array<{ handle?: string; title?: string; worktreePath?: string }>> {
	try {
		const r = await pi.exec(orcaBin(), ["terminal", "list", "--json"], { signal, timeout: 15_000 });
		if (r.code !== 0) return [];
		const d = JSON.parse(r.stdout) as { result?: { terminals?: Array<{ handle?: string; title?: string; worktreePath?: string }> } };
		return d.result?.terminals ?? [];
	} catch {
		return [];
	}
}

async function orcaChats(
	pi: ExtensionAPI,
	signal?: AbortSignal,
): Promise<Array<{ orcaSessionId?: string | null; agent?: string; workspace?: string; repo?: string }>> {
	try {
		const r = await pi.exec(orcaBin(), ["agent", "list", "--json"], { signal, timeout: 15_000 });
		if (r.code !== 0) return [];
		const d = JSON.parse(r.stdout) as {
			result?: { agents?: Array<{ orcaSessionId?: string | null; agent?: string; workspace?: string; repo?: string }> };
		};
		return d.result?.agents ?? [];
	} catch {
		return [];
	}
}

/** 把名字解析成 Orca 地址：term_ 句柄 / orca_session_id:<id> / 终端标题 / workspace 名。 */
async function resolveOrcaPeer(
	pi: ExtensionAPI,
	name: string,
	dir: string,
	signal?: AbortSignal,
): Promise<OrcaPeer | undefined> {
	if (/^term_[0-9a-f-]+$/i.test(name)) return { address: name, label: name };
	if (/^orca_session_id:/.test(name)) return { address: name, label: name };
	const wantDir = dir ? expandDir(dir) : "";
	const selfHandle = (process.env.ORCA_TERMINAL_HANDLE ?? "").trim();
	for (const t of await orcaTerminals(pi, signal)) {
		const handle = t.handle ?? "";
		if (!handle) continue;
		const title = (t.title ?? "").trim();
		const wt = (t.worktreePath ?? "").trim();
		const base = wt ? (wt.split("/").filter(Boolean).pop() ?? "") : "";
		const hit = title === name || base === name || handle === name || (name.length >= 8 && handle.startsWith(`term_${name}`));
		if (!hit) continue;
		if (selfHandle && handle === selfHandle) continue; // 不发给自己
		if (wantDir && wt && wt !== wantDir) continue;
		return { address: handle, label: `${title || base || handle}（${handle}）` };
	}
	for (const a of await orcaChats(pi, signal)) {
		const id = a.orcaSessionId ?? "";
		if (!id) continue;
		if (id === name || (name.length >= 8 && id.startsWith(name)) || a.workspace === name || a.repo === name) {
			return { address: `orca_session_id:${id}`, label: `${a.workspace ?? a.repo ?? id}` };
		}
	}
	return undefined;
}

async function sendViaOrca(
	pi: ExtensionAPI,
	address: string,
	message: string,
	signal?: AbortSignal,
): Promise<{ ok: boolean; detail: string }> {
	const firstLine = message.split("\n")[0] ?? "";
	const subject = firstLine.length > 80 ? `${firstLine.slice(0, 77)}…` : firstLine || "消息";
	const r = await pi.exec(
		orcaBin(),
		["orchestration", "send", "--to", address, "--subject", subject, "--body", message, "--json"],
		{ signal, timeout: 30_000 },
	);
	try {
		const d = JSON.parse(r.stdout) as {
			ok?: boolean;
			error?: string | { message?: string };
			result?: { messageId?: string; id?: string };
		};
		if (r.code === 0 && d.ok !== false) {
			const id = d.result?.messageId ?? d.result?.id;
			return { ok: true, detail: `已通过 Orca 投递到 ${address}${id ? `（消息 id ${id}）` : ""}` };
		}
		const msg = typeof d.error === "string" ? d.error : (d.error?.message ?? JSON.stringify(d.error ?? {}));
		return { ok: false, detail: `Orca 发送失败：${msg.slice(0, 200)}` };
	} catch {
		return { ok: false, detail: `Orca 发送失败（退出码 ${r.code}）：${(r.stderr || r.stdout).trim().slice(0, 200)}` };
	}
}

/** Orca 版 ask：发 `--type question` → 轮询 `orca orchestration check` 等回复。
 *  实测（2026-12-26）：发 question 后对方会收到一条“你有 1 条 orchestration 消息”的提示，
 *  对方跑 check → 读到 → `orca orchestration reply --id <msg>`；回复落地时 subject 变成 `Re: <原 subject>`、
 *  type=status、from=对方地址。所以用带 reqId 的 subject 匹配回复。
 *  注意：check 会取走（消费）收件箱里的消息，并发 ask 会互相抢。*/ 
async function askViaOrca(
	pi: ExtensionAPI,
	address: string,
	message: string,
	timeoutMs: number,
	signal?: AbortSignal,
): Promise<{ ok: boolean; detail: string; reply?: string }> {
	const reqId = `ac${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
	const firstLine = message.split("\n")[0] ?? "";
	const subject = `[${reqId}] ${firstLine.length > 60 ? `${firstLine.slice(0, 57)}…` : firstLine || "问题"}`;
	const sent = await pi.exec(
		orcaBin(),
		["orchestration", "send", "--to", address, "--type", "question", "--subject", subject, "--body", message, "--json"],
		{ signal, timeout: 30_000 },
	);
	try {
		const d = JSON.parse(sent.stdout) as { ok?: boolean; error?: unknown };
		if (sent.code !== 0 || d.ok === false) {
			return { ok: false, detail: `Orca 发送失败：${JSON.stringify(d.error ?? {}).slice(0, 200)}` };
		}
	} catch {
		return { ok: false, detail: `Orca 发送失败（退出码 ${sent.code}）：${(sent.stderr || sent.stdout).trim().slice(0, 200)}` };
	}
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (signal?.aborted) return { ok: false, detail: "已取消" };
		await sleep(3_000);
		const c = await pi.exec(orcaBin(), ["orchestration", "check", "--json"], { signal, timeout: 15_000 });
		try {
			const d = JSON.parse(c.stdout) as { result?: { messages?: Array<{ from?: string; subject?: string; body?: string }> } };
			for (const m of d.result?.messages ?? []) {
				const subj = String(m.subject ?? "");
				if ((m.from === address || !m.from) && (subj.includes(reqId) || subj === `Re: ${subject}`)) {
					return { ok: true, detail: `「${address}」的回复已收到`, reply: String(m.body ?? "") };
				}
			}
		} catch {
			// 解析失败继续轮询
		}
	}
	return { ok: false, detail: `等待「${address}」回复超时（${Math.round(timeoutMs / 1000)} 秒）` };
}

/** Orca 版唤醒：`orca agent launch --agent pi --surface terminal --worktree path:<dir>`，
 *  实测（2026-12-26）能拉起一个 pi 终端并返回 handle（term_…），可直接当邮箱地址用。*/
async function launchOrcaAgent(pi: ExtensionAPI, dir: string, signal?: AbortSignal): Promise<{ ok: boolean; handle?: string; detail: string }> {
	try {
		const r = await pi.exec(
			orcaBin(),
			["agent", "launch", "--agent", "pi", "--surface", "terminal", "--worktree", `path:${dir}`, "--json"],
			{ signal, timeout: 60_000 },
		);
		const d = JSON.parse(r.stdout) as {
			ok?: boolean;
			error?: string | { message?: string };
			result?: { outcome?: { kind?: string; handle?: string; sessionId?: string } };
		};
		if (r.code === 0 && d.ok !== false) {
			const o = d.result?.outcome ?? {};
			if (o.handle) return { ok: true, handle: o.handle, detail: `已通过 Orca 启动 pi 终端（${o.handle}）` };
			if (o.sessionId) return { ok: true, handle: `orca_session_id:${o.sessionId}`, detail: `已通过 Orca 启动 pi 会话（${o.sessionId}）` };
			return { ok: false, detail: `Orca 已响应但没返回会话句柄：${r.stdout.slice(0, 160)}` };
		}
		const msg = typeof d.error === "string" ? d.error : (d.error?.message ?? JSON.stringify(d.error ?? {}));
		return { ok: false, detail: `Orca 启动失败：${msg.slice(0, 200)}` };
	} catch {
		return { ok: false, detail: "Orca 启动失败（解析响应出错或命令超时）" };
	}
}

export default function agentCallExtension(pi: ExtensionAPI) {
	// ---------------------------------------------------------------------------
	// Outbox 通道：send 模式以「本会话」身份发送（pi-intercom 扩展 API）
	// ---------------------------------------------------------------------------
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
		const requestId = `agent-call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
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
				extensionId: "agent-call",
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
		name: "agent_wake",
		label: "Agent Wake",
		description:
			"确保另一个 pi 会话（pi-intercom 互通）处于在线状态：若不在线，则在指定项目目录用 tmux 启动一个新 pi 会话（pi -n <名字>，名字即 intercom 别名）并等待其注册。dir 支持四类目录（按 ~/.pi/agent/docs/agents-registry.md 校验）：Agent 项目根（停在 main → agentLeader）；Agent 项目的 git worktree（agentWorker）；已登记子项目根（停在 main → projLeader，名字必须是 <项目名>-projLeader）；子项目的 git worktree（projWorker，名字必须是 <项目名>-projWorker）。角色由「项目类型 + 目标目录当前分支」判定，主工作区被切到非 main 分支也算 Worker。子项目只能由负责它的 Agent 或该项目自己的会话联系，其它会话会被拒绝（应 call 负责人）。启动命令带 -a 信任项目文件（子项目有 .pi/settings.json，不带会卡在信任提示上）。非以上四类目录会被拒绝。",
		parameters: Type.Object({
			name: Type.String({ description: "目标会话名字（pi-intercom 别名，与 /alias 或 pi -n 设置一致）——唤醒只认名字（新会话按此名字启动）" }),
			dir: Type.String({ description: "目标会话的启动工作目录：Agent 项目根（main → agentLeader）/ Agent 项目的 git worktree（agentWorker）/ 已登记子项目根（main → projLeader）/ 子项目的 git worktree（projWorker）——按 ~/.pi/agent/docs/agents-registry.md 校验、按当前分支判角色，其它目录会被拒绝；子项目会话名必须为 <项目名>-projLeader / <项目名>-projWorker；绝对路径或 ~ 开头" }),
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
			// 且会话名必须是 <项目名>-projLeader / <项目名>-projWorker。
			const target = checkSessionDir(dir);
			if (target.ok) {
				const denial = checkCallPermission(target, name);
				if (denial) return { content: [{ type: "text", text: `❌ ${denial}` }] };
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
		name: "agent_call",
		label: "Agent Call",
		description:
			"调用另一个 pi 会话（pi-intercom 互通）：先确保对方在线（不在线且提供了 dir 时自动唤醒），再发送消息。mode=send 以本会话身份发送通知（不等待）；mode=ask（默认）阻塞等待对方回复。消息为纯文本，对方看不到本会话上下文，请自带背景与明确请求。",
		parameters: Type.Object({
			name: Type.String({ description: "目标会话：pi-intercom 别名（人格名，如 Kit）或 session-id（或其短前缀，`pi-intercom list` 可见）——同一个 agent 可多开同名会话，此时用 session-id 唯一定位" }),
			message: Type.String({ description: "消息内容（对方看不到本会话上下文，请自带背景与明确请求）" }),
			dir: Type.Optional(Type.String({ description: "目标会话工作目录；对方不在线时用它自动唤醒。允许：Agent 项目根（main → agentLeader）/ Agent 项目的 git worktree（agentWorker）/ 已登记子项目根（main → projLeader）/ 子项目的 git worktree（projWorker）——按注册表校验、按当前分支判角色，其它目录会被拒绝；子项目会话名必须为 <项目名>-projLeader / <项目名>-projWorker；建议总是提供" })),
			mode: Type.Optional(
				StringEnum(["ask", "send"] as const, { description: "ask=阻塞等回复（默认）；send=仅通知、以本会话身份发送" }),
			),
			transport: Type.Optional(
				StringEnum(["auto", "intercom", "orca"] as const, {
					description:
						"传输通道：auto（默认，跑在 Orca 里且 mode=send 时优先走 `orca orchestration send`）/ intercom / orca。ask 仍走 intercom（Orca 的 question/reply 语义尚未接入）。",
				}),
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
			const transport = (params.transport === "intercom" || params.transport === "orca" ? params.transport : "auto") as
				| "auto"
				| "intercom"
				| "orca";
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
				if (transport !== "intercom" && process.env.ORCA_TERMINAL_HANDLE) {
					let peer = await resolveOrcaPeer(pi, name, dir, signal);
					if (!peer && dir) {
						onUpdate?.({ content: [{ type: "text", text: `「${name}」不在 Orca 里，正在用 Orca 启动 pi 终端…` }] });
						const launched = await launchOrcaAgent(pi, dir, signal);
						if (launched.ok && launched.handle) {
							peer = { address: launched.handle, label: launched.handle };
						} else if (transport === "orca") {
							return { content: [{ type: "text", text: `❌ 无法联系「${name}」：${launched.detail}` }] };
						}
					}
					if (peer) {
						if (mode === "send") {
							const sent = await sendViaOrca(pi, peer.address, message, signal);
							return { content: [{ type: "text", text: sent.ok ? `✅ ${sent.detail}` : `❌ ${sent.detail}` }] };
						}
						const asked = await askViaOrca(pi, peer.address, message, timeoutMs, signal);
						if (!asked.ok) return { content: [{ type: "text", text: `❌ ${asked.detail}` }] };
						const lines = [`✅ ${asked.detail}`];
						if (asked.reply) lines.push("", `「${name}」的回复：`, asked.reply);
						return { content: [{ type: "text", text: lines.join("\n") }] };
					}
					if (transport === "orca") {
						return {
							content: [
								{
									type: "text",
									text: `❌ Orca 里没找到「${name}」对应的会话。可先 \`orca terminal list --json\` 看句柄，或把名字写成 term_句柄 / orca_session_id:<id> / 终端标题 / workspace 名。`,
								},
							],
						};
					}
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
