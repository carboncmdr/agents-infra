/**
 * macmini 夜间禁用（2026-12-07 用户立，2026-12-14 改时段）：北京时间 01:00 – 08:00 禁止使用 macmini。
 *
 * 沿革：2026-12-07 用户立「北京时间晚上21:30到第二天早上09:30禁止使用macmini」，
 * 2026-12-14 用户把窗口收窄为 01:00 – 08:00（凌晨才停、早上早点放开）。
 *
 * 适用范围：不发起任何新的 macmini 操作——`macmini_run`（同步 / 后台）、`macmini_status`、
 * `ssh mac-mini …`、本地 `macmini` CLI（macmini-tmux 的 ssh 封装）。一句话：夜里不往那台机器派活。
 *
 * 唯一放行：**收尾既有任务**——读远端日志（tail / cat / grep …）、探进程（pgrep / ps）、
 * 停掉禁时段前已经跑起来的远端 tmux 会话（tmux kill-session）。这些不产生新计算，只是把
 * 已经开出去的东西收干净；不放行的话，夜间一旦发现后台任务要停，就再也停不掉。
 *
 * 时间口径：北京时间 = UTC+8（中国无夏令时），用固定偏移算，不依赖本机时区设置。
 * 边界：01:00 进入禁区（含），08:00 解禁（不含）——即 [01:00, 08:00)。
 * 窗口形态：代码按「起点 ≥ 终点即跨午夜」通用处理（旧时段 21:30–09:30 就是跨午夜形态），
 * 改时段只需动下面两个常量与标签。
 *
 * 没有 AI 端逃生门：夜间确实要用 macmini，只能由用户本人手敲 `/macmini` 或在终端自行操作；
 * AI 不得用任何标记绕过（2026-12-07 用户立规时就没给例外）。
 */

/** 禁时段起点（北京时间的分钟数）：01:00 = 60。 */
export const NIGHT_START_MIN = 1 * 60;

/** 禁时段终点（北京时间的分钟数）：08:00 = 480。 */
export const NIGHT_END_MIN = 8 * 60;

/** 禁时段是否跨午夜（起点 ≥ 终点即跨，如 21:30–09:30；01:00–08:00 不跨）。 */
const SPANS_MIDNIGHT = NIGHT_START_MIN >= NIGHT_END_MIN;

/** 禁时段的人类可读标签（提示文案里共用，避免各处写法漂移）。 */
export const NIGHT_WINDOW_LABEL = "北京时间 01:00–08:00";

/** 北京时间固定偏移（毫秒）。 */
const BEIJING_OFFSET_MS = 8 * 3_600_000;

export interface BeijingClock {
	/** 北京时间的「当天分钟数」（0–1439）。 */
	minutes: number;
	/** 格式化后的 `HH:MM`。 */
	text: string;
}

/** 由时间戳算出北京时间（固定 UTC+8，不看本机时区）。 */
export function beijingClock(now: number = Date.now()): BeijingClock {
	const d = new Date(now + BEIJING_OFFSET_MS);
	const h = d.getUTCHours();
	const m = d.getUTCMinutes();
	return { minutes: h * 60 + m, text: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` };
}

/** 是否处于夜间禁时段（01:00 含、08:00 不含）。 */
export function inNightWindow(now: number = Date.now()): boolean {
	const { minutes } = beijingClock(now);
	return SPANS_MIDNIGHT
		? minutes >= NIGHT_START_MIN || minutes < NIGHT_END_MIN
		: minutes >= NIGHT_START_MIN && minutes < NIGHT_END_MIN;
}

/** 夜间说明：现在几点、距解禁还有多久（只在夜间用）。 */
export function nightNote(now: number = Date.now()): string {
	const { minutes, text } = beijingClock(now);
	const remain =
		SPANS_MIDNIGHT && minutes >= NIGHT_START_MIN
			? 24 * 60 - minutes + NIGHT_END_MIN
			: NIGHT_END_MIN - minutes;
	const h = Math.floor(remain / 60);
	const m = remain % 60;
	const left = h > 0 ? `${h} 小时 ${m} 分` : `${m} 分钟`;
	return `北京时间 ${text}，处于 macmini 夜间禁时段（${NIGHT_WINDOW_LABEL}），还有 ${left} 解禁`;
}

/** 收尾类命令的首词白名单（只读、不产生计算）。 */
const READ_ONLY_CMDS = new Set([
	"tail",
	"head",
	"cat",
	"wc",
	"ls",
	"echo",
	"printf",
	"pgrep",
	"ps",
	"date",
	"uptime",
	"grep",
	"awk",
	"true",
]);

/** 按 shell 连接符拆段（`&&` / `||` / `;` / `|`），引号内的连接符不拆。 */
function splitSegments(command: string): string[] {
	const out: string[] = [];
	let buf = "";
	let quote: string | null = null;
	let i = 0;
	while (i < command.length) {
		const ch = command[i];
		if (quote) {
			buf += ch;
			// 引号内的反斜杠转义：跳过下一个字符（避免把 `\'` 当成收尾引号）
			if (ch === "\\" && i + 1 < command.length) {
				buf += command[i + 1];
				i += 2;
				continue;
			}
			if (ch === quote) quote = null;
			i++;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			buf += ch;
			i++;
			continue;
		}
		if (ch === ";") {
			out.push(buf);
			buf = "";
			i++;
			continue;
		}
		if (ch === "|" || (ch === "&" && command[i + 1] === "&")) {
			out.push(buf);
			buf = "";
			i += command[i + 1] === ch ? 2 : 1; // `||` / `&&` 是两字符连接符
			continue;
		}
		buf += ch;
		i++;
	}
	if (buf.trim()) out.push(buf);
	return out.map((s) => s.trim()).filter(Boolean);
}

/** 整段是否为 ssh / 本地 macmini CLI 的透传（内部命令由递归判定）。 */
function isPassthroughSegment(segment: string): boolean {
	const s = stripRedirection(segment).trim().replace(/^!\s*/, "");
	return (
		/^(?:~\/\.local\/bin\/)?macmini(?:\s|$)/.test(s) ||
		/^(?:time\s+)?ssh\s+(?:-[^\s]+\s+)*mac-mini(?:\s|$)/.test(s)
	);
}

/** tmux 会话控制（列会话 / 停本工具起的 pi-mm-* / pi-nm-* 任务会话）。 */
function isTmuxControl(segment: string): boolean {
	const words = stripRedirection(segment).trim().split(/\s+/);
	if (words[0] !== "tmux") return false;
	const sub = words[1] ?? "";
	if (sub === "ls" || sub === "list-sessions" || sub === "list-windows") return true;
	if (sub === "kill-session") {
		const target = words[3] ?? "";
		return words[2] === "-t" && /^=?pi-(?:mm|nm)-/.test(target);
	}
	return false;
}

/** 剥掉「丢弃输出」的重定向（它们不写文件），留下真正的读写重定向供判定。 */
function stripRedirection(segment: string): string {
	return segment
		.replace(/&>\s*\/dev\/null/g, "")
		.replace(/\d?>>?\s*\/dev\/null/g, "")
		.replace(/\d?>&\d/g, "");
}

/** 单段命令是否属于收尾类（只读 / 探进程 / 停既有会话）。 */
function cleanupSegment(segment: string): boolean {
	let s = segment.trim().replace(/^!\s*/, "");
	if (!s) return true;
	// `cd <目录>` 本身只读（后续段已单独判定）
	if (/^cd\s+\S+$/.test(s)) return true;
	// 整段就是一段引号内容：按内容再判
	const quoted = /^(['"])([\s\S]*)\1$/.exec(s);
	if (quoted) return segmentsCleanup(quoted[2]);
	s = stripRedirection(s);
	// 有真实的写 / 读重定向：不是纯收尾
	if (/[<>]/.test(s)) return false;
	// 本地 macmini CLI 透传：`macmini tmux ls`、`macmini tail -n 60 …`
	const cli = /^(?:~\/\.local\/bin\/)?macmini(?:\s+([\s\S]*))?$/.exec(s);
	if (cli) {
		const inner = (cli[1] ?? "").trim();
		if (!inner) return false; // 只登录会话 = 使用 macmini，不算收尾
		return segmentsCleanup(inner);
	}
	// `ssh mac-mini '<远端命令>'`：看远端命令本身
	const ssh = /^(?:time\s+)?ssh\s+(?:-[^\s]+\s+)*mac-mini(?:\s+([\s\S]*))?$/.exec(s);
	if (ssh) {
		const inner = (ssh[1] ?? "").trim();
		if (!inner) return false;
		return segmentsCleanup(inner);
	}
	const words = s.split(/\s+/);
	const first = words[0];
	// tmux：列会话 / 停本工具起的任务会话算收尾；kill-server、new-session 等一律不算
	if (first === "tmux") return isTmuxControl(s);
	// pkill 只放行打 macmini-jobs 标记的（停后台任务脚本），其它 pkill 可能是杀别的
	if (first === "pkill") return words.slice(1).some((w) => w.includes("macmini-jobs"));
	return READ_ONLY_CMDS.has(first);
}

/** 多段命令是否全部属于收尾类（有一段不是就整体拒绝）。 */
export function segmentsCleanup(command: string): boolean {
	const trimmed = command.trim();
	// 整条命令被一层引号包着（`ssh mac-mini '…'` 的远端命令）：先剥引号再拆段，
	// 否则拆分会在引号内部乱切（`'pgrep … && echo …'` 会被切成两段残缺的字符串）。
	const quoted = /^(['"])([\s\S]*)\1$/.exec(trimmed);
	if (quoted) return segmentsCleanup(quoted[2]);
	const segs = splitSegments(trimmed);
	if (segs.length === 0) return false;
	if (!segs.every(cleanupSegment)) return false;
	// 透传段（ssh / macmini CLI）已在递归里验过内部命令的绑定门，这里直接放行
	if (segs.length === 1 && isPassthroughSegment(segs[0])) return true;
	// 收尾例外必须绑定既有后台任务：读的是 macmini-jobs 的日志 / 脚本，或整条只是
	// tmux 会话控制。光有 rm 以外的一条只读命令（echo / ls / ps …）不算收尾——
	// 否则「夜里 echo hi」也能拿到放行。
	return /macmini-jobs/.test(trimmed) || segs.every(isTmuxControl);
}

/**
 * 命令是否只是收尾禁时段前已经跑起来的远端任务（夜间唯一放行的形态）。
 * 注意：判定从严——任何一段越界（含写重定向、rm、新起 tmux、npm/brew 之类）整体拒绝。
 */
export function isCleanupOnly(command: string): boolean {
	return segmentsCleanup(command);
}
