/**
 * 跨项目写权守卫（2026-12-18 用户立规，pi 端扩展）
 *
 * 规则：**Agent 项目由各自的 agent 自己管理——任何 agent 都不得修改其它 agent 项目的任何内容**
 * （代码、`AGENTS.md` / `.pi/` 下的规则文件、CHANGELOG、TODO 全算），没有「接触时顺手改」的例外。
 * 需要它变：`agent_call` 那个 agent，由它建 worktree、再 call 它自己的 agentWorker 去改；
 * 子项目同理走它的负责人。
 *
 * 本扩展覆盖的是**确定性最强的一层**：`write` / `edit` 工具的目标路径。
 * `bash` 里的写操作（`>` / `tee` / `sed -i` / `cp` / `mv` …）无法可靠解析，仍靠文本规则与人工审阅；
 * 遇到本扩展误判时用逃生门（用户当轮明确授权）：
 *   - `write` / `edit`：本次调用无法加注释，改用 `touch ~/.pi/agent/state/write-scope-allow`（10 分钟有效）。
 *
 * 判定口径（与 `agent_call` 的角色判定共用同一套注册表）：
 *   - 目标路径落在「已登记的 Agent 项目」或「其名下子项目」内 → 属于某人的项目；
 *   - 目标在本会话自己的项目里、或在共享区（`~/.pi/agent`、`~/.dev/private`、`/tmp`、家目录散文件）
 *     → 放行；
 *   - 目标在别人的项目里 → 拦下，并给出「call 谁」的路径。
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { homedir } from "node:os";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const REGISTRY = join(homedir(), ".pi", "agent", "docs", "agents-registry.md");
const ALLOW_FILE = join(homedir(), ".pi", "agent", "state", "write-scope-allow");
const ALLOW_TTL_MS = 10 * 60_000;
/** 共享区：任何会话都能写（各自还有专门的守卫）。 */
const SHARED_PREFIXES = [join(homedir(), ".pi", "agent"), join(homedir(), ".dev", "private"), "/tmp", "/private/tmp", "/var/folders"];

interface Registry {
	/** 已登记的 Agent 项目目录名（原大小写）。 */
	agents: string[];
	/** 子项目目录名（小写）→ 负责的 Agent 项目名。 */
	subprojects: Map<string, string>;
}

function cleanCell(raw: string): string {
	return raw.replace(/\*\*/g, "").replace(/`/g, "").trim();
}

function projectNameOf(cell: string): string | undefined {
	const name = cleanCell(cell).split(/[（(]/)[0]?.trim() ?? "";
	return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) ? name : undefined;
}

/** 解析注册表：Agent 名单 + 子项目 → 负责 Agent。 */
function readRegistry(): Registry | undefined {
	try {
		const text = readFileSync(REGISTRY, "utf8");
		const agents: string[] = [];
		const subprojects = new Map<string, string>();
		let table: "agents" | "subprojects" | undefined;
		for (const line of text.split("\n")) {
			const trimmed = line.trim();
			if (!trimmed.startsWith("|")) {
				table = undefined;
				continue;
			}
			const cells = trimmed.split("|").slice(1, -1).map(cleanCell);
			if (cells.every((c) => c === "" || /^:?-{2,}:?$/.test(c))) continue;
			if (/^名称$/.test(cells[0] ?? "") && /项目/.test(cells[1] ?? "")) {
				table = "agents";
				continue;
			}
			if (/^Agent/.test(cells[0] ?? "") && /子项目/.test(cells[1] ?? "")) {
				table = "subprojects";
				continue;
			}
			if (table === "agents") {
				// 「名称」列是人格名（Kit / Atlas…），项目目录名在第二列「项目（仓库）」。
				const name = projectNameOf(cells[1] ?? "");
				if (name) agents.push(name);
			} else if (table === "subprojects") {
				const owner = projectNameOf(cells[0] ?? "");
				const sub = projectNameOf(cells[1] ?? "");
				if (owner && sub) subprojects.set(sub.toLowerCase(), owner);
			}
		}
		if (agents.length === 0) return undefined;
		return { agents, subprojects };
	} catch {
		return undefined;
	}
}

/** 从某路径向上找最近的 git 仓库根（worktree 用 `.git` 里的 gitdir 反查主仓库），返回主仓库目录名。 */
function nearestRepoName(path: string): string | undefined {
	let dir = resolve(path);
	for (let i = 0; i < 16; i++) {
		const dotGit = join(dir, ".git");
		if (existsSync(dotGit)) {
			try {
				if (statSync(dotGit).isDirectory()) return basename(dir);
				const m = /^\s*gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"));
				if (!m) return basename(dir);
				const gitdir = m[1].startsWith("/") ? m[1] : join(dir, m[1]);
				const marker = `${sep}.git${sep}worktrees${sep}`;
				const idx = gitdir.lastIndexOf(marker);
				return idx >= 0 ? basename(gitdir.slice(0, idx)) : basename(dir);
			} catch {
				return basename(dir);
			}
		}
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return undefined;
}

type Home = { kind: "agent" | "sub"; project: string; owner: string; role: "leader" | "worker" } | { kind: "none" };

/** 本会话的「本家」：cwd 落在哪个已登记项目 + 是不是 main 分支。 */
function currentHome(registry: Registry): Home {
	const name = nearestRepoName(process.cwd());
	if (!name) return { kind: "none" };
	const lower = name.toLowerCase();
	const isAgent = registry.agents.some((a) => a.toLowerCase() === lower);
	const owner = isAgent ? name : registry.subprojects.get(lower);
	if (!owner) return { kind: "none" };
	let onMain = true;
	try {
		const dotGit = join(process.cwd(), ".git");
		let headPath = join(dotGit, "HEAD");
		if (statSync(dotGit).isFile()) {
			const m = /^\s*gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"));
			if (m) headPath = join(m[1].startsWith("/") ? m[1] : join(process.cwd(), m[1]), "HEAD");
		}
		onMain = /^ref: refs\/heads\/(main|master)$/.test(readFileSync(headPath, "utf8").trim());
	} catch {
		onMain = true;
	}
	return { kind: isAgent ? "agent" : "sub", project: name, owner, role: onMain ? "leader" : "worker" };
}

/** 目标路径归属的项目（决策用）：按最近的 git 仓库根名查注册表。 */
function targetProject(path: string, registry: Registry): { project: string; kind: "agent" | "sub"; owner: string } | undefined {
	const name = nearestRepoName(path);
	if (!name) return undefined;
	const lower = name.toLowerCase();
	if (registry.agents.some((a) => a.toLowerCase() === lower)) return { project: name, kind: "agent", owner: name };
	const owner = registry.subprojects.get(lower);
	return owner ? { project: name, kind: "sub", owner } : undefined;
}

function isShared(path: string): boolean {
	const p = resolve(path);
	return SHARED_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

function allowWindowOpen(): boolean {
	try {
		return Date.now() - statSync(ALLOW_FILE).mtimeMs < ALLOW_TTL_MS;
	} catch {
		return false;
	}
}

export default function projectWriteScopeGuard(pi: ExtensionAPI) {
	pi.on("tool_call", async (event) => {
		try {
			const toolName = String((event as { toolName?: string }).toolName ?? "");
			if (toolName !== "write" && toolName !== "edit") return;
			const input = ((event as { input?: Record<string, unknown> }).input ?? {}) as Record<string, unknown>;
			const rawPath = typeof input.path === "string" ? input.path : "";
			if (!rawPath) return;
			const target = rawPath.startsWith("~") ? join(homedir(), rawPath.slice(1)) : resolve(process.cwd(), rawPath);

			if (isShared(target) || allowWindowOpen()) return;
			const registry = readRegistry();
			if (!registry) return;
			const owner = targetProject(target, registry);
			if (!owner) return;

			const home = currentHome(registry);
			const sameProject = home.kind !== "none" && home.project.toLowerCase() === owner.project.toLowerCase();
			// agentLeader / agentWorker 可写自己 Agent 项目 + 名下全部子项目；子项目会话只写自己那个项目。
			const ownsSubproject =
				home.kind === "agent" && home.owner.toLowerCase() === owner.owner.toLowerCase();
			if (sameProject || ownsSubproject) return;

			const hint =
				owner.project === owner.owner
					? `请 call ${owner.owner}（Agent 项目根，dir: ~/Developer/${owner.owner}），由它建 worktree 并 call 它自己的 agentWorker 去改。`
					: `请 call ${owner.owner}（Agent 项目根，dir: ~/Developer/${owner.owner}），由它建 worktree 并派「${owner.project}-projWorker-<编号>」去改。`;
			return {
				block: true,
				reason:
					`「${owner.project}」${owner.project === owner.owner ? "是 " + owner.owner + " 的 Agent 项目" : "归 " + owner.owner + " 负责"}，` +
					`本会话不能修改它的内容（2026-12-18 全局规则：没有「接触时顺手改」的例外）。\n${hint}\n` +
					`（用户当轮明确授权时可 \`touch ${ALLOW_FILE}\` 开 10 分钟窗口。）`,
			};
		} catch {
			// 防御性放行
		}
	});
}
