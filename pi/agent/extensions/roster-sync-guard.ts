/**
 * 名册同步守卫（pi 端扩展）——registry 改了，carboncmdr 主页 README 名册必须同批跟上。
 *
 * 2026-10-26 用户立规（由 Victor 转达给 Kit）：`~/.pi/agent/docs/agents-registry.md`
 * 的任何改动——新增 / 删除项目或 Agent、子项目归属变更——必须**第一时间**同步更新
 * `carboncmdr` 仓库 README 里的名册表格（那张「Subprojects (🌐 public · 🔒 private)」），
 * 不是「下次顺手改」，而是和 registry 改动在同一批里做完。
 *
 * 为什么要有工具强制：这规矩 2026-10-26 立规当天就已经漂了三项（diff-view /
 * ark-key-pool / NewsScoreStudy 都在 registry 里、README 名册全无），纯文本规矩衰减得
 * 比人记得快。本扩展 = 该规矩的硬提醒层，判定逻辑全在
 * `~/.pi/agent/patch/roster-sync/roster-sync-check.py`（registry 表格 ↔ 两份 README
 * 名册的集合比对，缺 / 多都报，`allowlist.json` 登记有意豁免）。
 *
 * 任务归属（2026-12-29 用户立，取代「在 Kit 会话里每轮兜底提醒」的旧做法）：
 *   名册同步是 Kit 的活，但**由谁改的 registry，就由谁的会话树承担这件事**——不能把提醒
 *   甩给「碰巧是 Kit 会话」的那个前端会话（实测：别的会话改完 registry，提醒落到另一个
 *   与本次任务无关的 Kit 会话里，等于把别人的任务塞给它）。
 *   所以：
 *   1. 写了 registry 的会话是 Kit 会话（cwd 在 assistant-agent / carboncmdr）→ 当场插话，
 *      让它在同一批里补齐（本来就是它自己的任务、自己的树）。
 *   2. 写了 registry 的会话不是 Kit 会话 → **在它的 process-tree 内部新开一个 Kit 子会话**
 *      （`pi -n Kit`，继承 `PI_PROCESS_ROOT`（旧名 `PI_TREE_ROOT` / `PI_CHAIN_ROOT` 兼容）），
 *      把漂移内容与处理规矩交给它；
 *      原会话只弹一行「已交给树内 Kit 子会话」，**不插话、不写任务内容**。
 *   3. 每轮收尾（agent_settled）**不再做跨会话兜底提醒**——只有本会话自己写过 registry
 *      时才复核一次；与自己无关的漂移一律不通知（避免再次打扰无关会话）。
 *
 * 防循环 / 防噪音：同一批漂移只处理一次（签名去重），同一棵树同一批漂移 12 小时内不重复
 * 拉起子会话（标记文件 `state/roster-sync-spawn.json`）。检查不出结果（registry 缺失、
 * 脚本不存在、python 报错）时一律静默放过——守卫不该因为环境问题卡住正常工作。
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const CHECKER = join(homedir(), ".pi", "agent", "patch", "roster-sync", "roster-sync-check.py");
const REGISTRY = join(homedir(), ".pi", "agent", "docs", "agents-registry.md");
const STATE_DIR = join(homedir(), ".pi", "agent", "state");
const LOG_FILE = join(STATE_DIR, "roster-sync.log");
const SPAWN_MARK = join(STATE_DIR, "roster-sync-spawn.json");
const INTERCOM_CLI =
	process.env.PI_INTERCOM_CLI ?? join(homedir(), ".pi", "agent", "npm", "node_modules", ".bin", "pi-intercom");

/** Kit 自己的项目目录（名册由 Kit 维护）。 */
const KIT_DIRS = [
	join(homedir(), "Developer", "assistant-agent"),
	// 名册仓库：GitHub 名与账号名同为 carboncmdr，本机目录 2026-12-15 起也为 carboncmdr
	join(homedir(), "Developer", "carboncmdr"),
];
/** 被拉起的 Kit 子会话落在 assistant-agent（项目主工作区）。 */
const KIT_CHILD_CWD = KIT_DIRS[0];

type Drift = {
	missing_agents: { project: string; persona?: string }[];
	extra_agents: { project: string }[];
	missing_subprojects: { agent: string; repo: string }[];
	extra_subprojects: { agent: string; repo: string }[];
};

type Report = Drift & { readme: string; allowlisted: unknown[] };

/** 注册表登记的 Agent 项目必须挂 Type-AI Agent 徽章（2026-11-09 用户立，判据看徽章不看名字）。 */
type BadgeIssue = { project: string; reason: string };

type Found = { sig: string; text: string };

/** 跑一次比对；返回漂移摘要（无漂移 / 出错返回 null）。 */
function runCheck(): Found | null {
	if (!existsSync(CHECKER)) return null;
	let out: string;
	try {
		out = execFileSync("python3", [CHECKER, "--json"], { encoding: "utf8", timeout: 30000 });
	} catch (err) {
		// 有漂移时脚本以退出码 1 结束，stdout 仍是完整 JSON——先把 stdout 捞出来
		const stdout = (err as { stdout?: string }).stdout;
		if (!stdout) return null; // 真出错（registry 缺失 / 解析失败）：静默放过
		out = stdout;
	}

	let data: { ok?: boolean; reports?: Report[]; badge_issues?: BadgeIssue[] };
	try {
		data = JSON.parse(out);
	} catch {
		return null;
	}
	if (!data.reports || data.ok) return null;

	const lines: string[] = [];
	const sigParts: string[] = [];
	for (const r of data.reports) {
		for (const a of r.missing_agents) {
			lines.push(`${r.readme}：缺 Agent 行 ${a.project}`);
			sigParts.push(`agent+${a.project}`);
		}
		for (const a of r.extra_agents) {
			lines.push(`${r.readme}：多出 Agent 行 ${a.project}`);
			sigParts.push(`agent-${a.project}`);
		}
		for (const s of r.missing_subprojects) {
			lines.push(`${r.readme}：${s.agent} 缺子项目 ${s.repo}`);
			sigParts.push(`sub+${s.repo}`);
		}
		for (const s of r.extra_subprojects) {
			lines.push(`${r.readme}：${s.agent} 多出子项目 ${s.repo}`);
			sigParts.push(`sub-${s.repo}`);
		}
	}
	for (const b of data.badge_issues ?? []) {
		lines.push(`Agent 项目徽章：${b.project} — ${b.reason}`);
		sigParts.push(`badge+${b.project}`);
	}
	if (lines.length === 0) return null;
	return { sig: sigParts.sort().join("|"), text: lines.join("；") };
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function logLine(line: string) {
	try {
		mkdirSync(STATE_DIR, { recursive: true });
		writeFileSync(LOG_FILE, `${new Date().toISOString()}\t${line}\n`, { flag: "a" });
	} catch {
		// 日志失败不影响主流程
	}
}

function kitOwned(cwd: string): boolean {
	return KIT_DIRS.some((d) => cwd === d || cwd.startsWith(`${d}/`));
}

/** 本会话 id 与 tree-root（与 agent-call.ts 同口径：环境变量继承，没有就是自己）。 */
function identity(): { id: string; root: string } {
	const id = (process.env.PI_INTERCOM_SESSION_ID ?? process.env.PI_SESSION_ID ?? "").trim();
	const root = (
		process.env.PI_PROCESS_ROOT ??
		process.env.PI_TREE_ROOT ??
		process.env.PI_CHAIN_ROOT ??
		""
	).trim() || id;
	return { id, root };
}

type IntercomSession = { name?: string; id?: string; cwd?: string };

async function listSessions(pi: ExtensionAPI): Promise<IntercomSession[]> {
	const res = await pi.exec(INTERCOM_CLI, ["list", "--json"], { timeout: 15_000 });
	if (res.code !== 0) return [];
	try {
		const data = JSON.parse(res.stdout) as { sessions?: IntercomSession[] };
		return data.sessions ?? [];
	} catch {
		return [];
	}
}

type SpawnMark = { key: string; ts: number; tmux: string; root: string };

function readMark(): SpawnMark | null {
	try {
		return JSON.parse(readFileSync(SPAWN_MARK, "utf8")) as SpawnMark;
	} catch {
		return null;
	}
}

function writeMark(mark: SpawnMark) {
	try {
		mkdirSync(STATE_DIR, { recursive: true });
		writeFileSync(SPAWN_MARK, JSON.stringify(mark, null, 2));
	} catch {
		// 标记写不了最多重复拉起一次，不影响正确性
	}
}

const CHILD_TASK =
	`[roster-sync] 名册同步任务（由 pi 扩展 roster-sync-guard 自动派给你，你是这个会话树内的临时 Kit 子会话）。\n` +
	`触发来源：\`~/.pi/agent/docs/agents-registry.md\` 被改动后，carboncmdr 主页 README 名册与 registry 不一致：\n` +
	`{{DRIFT}}\n\n` +
	`按用户 2026-10-26 的规矩，registry 的改动必须在同一批里同步到 carboncmdr 仓库的 README 名册：\n` +
	`\`~/Developer/carboncmdr/README.md\` 与 \`README_cn.md\` 两份都要改（双语文档同步，中文为权威方向、英文按英文习惯表达但信息点对齐），` +
	`改完走 \`/add\` → \`/commit\`（该仓库的常设授权流程）。\n` +
	`有意暂不同步的（如描述语待用户确认）写进 \`~/.pi/agent/patch/roster-sync/allowlist.json\` 并注明理由。\n\n` +
	`注意：不修改 registry（那不属于你）、不碰别人的项目；做完直接结束本会话，不要向根会话发消息。`;

/** 在「写了 registry 的那个会话」的 process-tree 内新开一个 Kit 子会话，把名册同步交给它。 */
async function spawnKitChild(
	pi: ExtensionAPI,
	ctx: { cwd: string; ui: { notify: (msg: string, level?: string) => void } },
	drift: Found,
): Promise<string> {
	const { id, root } = identity();
	if (!root) return "无法确定本会话的 tree-root，未拉起子会话（已记日志）";

	const key = `${root}:${drift.sig}`;
	const mark = readMark();
	if (mark && mark.key === key && Date.now() - mark.ts < 12 * 3600_000) {
		const alive = await pi.exec("tmux", ["has-session", "-t", mark.tmux], { timeout: 5_000 });
		if (alive.code === 0) return `同一棵树同一批漂移已交给 ${mark.tmux}，不重复拉起`;
	}

	const before = new Set((await listSessions(pi)).map((s) => s.id));
	const tmuxName = `pi-Kit-roster-${Date.now().toString(36)}`;
	const bin = process.env.PI_AGENT_BIN ?? "pi";
	const envPrefix = `env PI_PROCESS_ROOT=${root} PI_TREE_ROOT=${root} PI_CHAIN_ROOT=${root} `;
	const start = await pi.exec(
		"tmux",
		// `-a` 必带：后台 tmux 会话没人应答「信任本项目」提示，不带会卡死（2026-11-07 实测）
		["new-session", "-d", "-s", tmuxName, "-c", KIT_CHILD_CWD, `${envPrefix}${bin} -n Kit -a`],
		{ timeout: 15_000 },
	);
	if (start.code !== 0) return `拉起 Kit 子会话失败：${(start.stderr || start.stdout).trim().slice(0, 200)}`;

	let target: IntercomSession | undefined;
	for (let i = 1; i <= 30; i++) {
		await sleep(1_000);
		target = (await listSessions(pi)).find(
			(s) => s.name === "Kit" && typeof s.id === "string" && !before.has(s.id) && s.cwd === KIT_CHILD_CWD,
		);
		if (target?.id) break;
	}
	if (!target?.id) return `Kit 子会话（${tmuxName}）30 秒内未注册到 intercom，任务未送达`;

	const task = CHILD_TASK.replace("{{DRIFT}}", drift.text);
	const send = await pi.exec(INTERCOM_CLI, ["send", "--to", target.id, "--text", task], { timeout: 20_000 });
	writeMark({ key, ts: Date.now(), tmux: tmuxName, root });
	logLine(`spawned ${tmuxName} (${target.id}) root=${root} src=${ctx.cwd} sig=${drift.sig}`);
	return send.code === 0
		? `已在会话树内新开 Kit 子会话（${tmuxName}），名册同步已交给它`
		: `Kit 子会话（${tmuxName}）已起，但任务消息发送失败：${(send.stderr || send.stdout).trim().slice(0, 200)}`;
}

/**
 * 处理一批漂移：Kit 会话自己补齐；其它会话的树里开 Kit 子会话。
 * 两种情况都只「一行通知」，不把别人的任务内容塞进当前会话。
 */
async function handoff(
	pi: ExtensionAPI,
	ctx: { cwd: string; ui: { notify: (msg: string, level?: string) => void } },
	drift: Found,
): Promise<void> {
	if (kitOwned(ctx.cwd)) {
		// 本会话就是 Kit：任务在自己树里，直接插话促其同一批补齐
		ctx.ui.notify(`[roster-sync-guard] registry 改了但 carboncmdr README 名册没跟上：${drift.text}`, "warning");
		inject(
			pi,
			`[roster-sync-guard] 刚改了 agents-registry，但 carboncmdr 主页 README 名册不一致：${drift.text}。${ADVICE}`,
			true,
		);
		return;
	}
	// 不是 Kit 会话：名册同步不属于这个 agent，把任务落在它自己的会话树里
	const outcome = await spawnKitChild(pi, ctx, drift);
	logLine(`${kitOwned(ctx.cwd) ? "kit" : "handoff"} cwd=${ctx.cwd} ${outcome}`);
	ctx.ui.notify(`[roster-sync-guard] ${outcome}`, "info");
}

const ADVICE =
	`按用户 2026-10-26 的规矩，registry 的改动必须在同一批里同步到 carboncmdr 仓库的 README 名册：` +
	`~/Developer/carboncmdr/README.md 与 README_cn.md 两份都要改（双语文档同步）、改完走 /add → /commit。` +
	`有意暂不同步的（如描述语待用户确认）写进 ~/.pi/agent/patch/roster-sync/allowlist.json 并注明理由。`;

let nudged = "";

function inject(pi: ExtensionAPI, content: string, triggerTurn: boolean) {
	const send = (
		pi as unknown as {
			sendMessage?: (
				message: { customType: string; content: string; display: boolean },
				options?: { triggerTurn?: boolean },
			) => void;
		}
	).sendMessage;
	send?.({ customType: "roster-sync-guard", content, display: true }, { triggerTurn });
}

export default function (pi: ExtensionAPI) {
	// 记录「这次工具调用写了 registry」的 toolCallId
	const touched = new Set<string>();
	// 本会话这一轮/本次运行内是否写过 registry——收尾复核只看这个，绝不为别人的漂移打扰本会话
	let wroteRegistry = false;

	pi.on("tool_execution_start", async (event) => {
		const args = (event.args ?? {}) as Record<string, unknown>;
		const pathish = [args.path, args.file_path, args.filePath].filter((v) => typeof v === "string") as string[];
		const cmd = typeof args.command === "string" ? args.command : "";
		const writesRegistry =
			pathish.some((p) => p === REGISTRY || p.endsWith("/.pi/agent/docs/agents-registry.md")) ||
			(cmd.includes("agents-registry.md") && /(>|sed -i|tee|cp|mv|python|perl)/.test(cmd));
		if (writesRegistry) {
			touched.add(event.toolCallId);
			wroteRegistry = true;
		}
	});

	pi.on("tool_execution_end", async (event, ctx) => {
		if (!touched.delete(event.toolCallId)) return;
		const drift = runCheck();
		if (!drift || drift.sig === nudged) return;
		nudged = drift.sig;
		await handoff(pi, ctx as never, drift);
	});

	pi.on("agent_settled", async (_event, ctx) => {
		if (!wroteRegistry) return; // 不是本会话改的 registry → 一律不管，避免跨会话打扰
		const drift = runCheck();
		if (!drift) {
			nudged = "";
			return;
		}
		if (drift.sig === nudged) return;
		nudged = drift.sig;
		await handoff(pi, ctx as never, drift);
	});
}
