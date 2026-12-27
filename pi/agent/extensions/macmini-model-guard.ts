/**
 * macmini 模型守卫（2026-11-11 立规；2026-11-12 清单驱动；2026-12-01 改为「两档名单」）。
 *
 * 用户规则（2026-12-01 最新）：
 *   「macmini 上面能够使用的模型设置两个名单：一个是无需用户授权即可使用的默认模型名单，
 *     另一个是需要用户授权才可以使用的模型名单。」
 *   默认名单当前：tokenplus/deepseek/deepseek-v4.1-flash-1017（思考等级 max）；
 *   授权名单当前：空（用户按需添加）。
 *   授权名单允许为空：只要求 defaultModels 非空，空授权名单不算格式错误。
 *
 * 判定（只认 ~/.pi/agent/patch/macmini-models/allowlist.json 的两个数组，不硬编码模型名）：
 *   - 命令带 `# AI_AUTHORIZED_MODEL`（用户当轮明确同意）：默认名单 + 授权名单里的模型都放行；
 *   - 命令不带标记：只有默认名单里的模型放行；授权名单里的模型拦下，提示先取得用户同意；
 *   - 两档名单之外的模型：即使带标记也拦下（要先由用户加进某个名单）；
 *   - 不带 --model：settings.json 的默认模型必须在默认名单里，否则等于绕过名单；
 *   - 名单缺失 / 格式错误 → 保守拦截，提示先修清单。
 * 授权名单条目可写 `thinking` 字段：放行时要求命令带该思考等级（`--thinking max` 或 `:max`）。
 *
 * 拦截范围（三处入口）：A. 本机 `ssh mac-mini '… pi …'`；
 * B. macmini 本机上的同类启动（本扩展随 ~/.pi/agent 同步过去）；
 * C. `macminiRun` 工具命令里的同类形态。
 *
 * 立规起因：2026-11-11 Atlas 为了让 cmux 的 Worker 在 macmini 上跑起来，自行测了一圈
 * provider 后给 7 个 Worker 指定 `deepseek/deepseek-flash` / `deepseek-v4-pro`，走了
 * 用户登录在 `~/.pi/agent/auth.json` 里的 DeepSeek 官方付费 Key（约 1,284 次请求、
 * 输入约 137 万 + 缓存读约 2.7 亿 token），并把做法写进了 `macmini-use` skill。
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";

const MARK = "AI_AUTHORIZED_MODEL";
const DIR = join(homedir(), ".pi", "agent", "patch", "macmini-models");
const ALLOWLIST = join(DIR, "allowlist.json");
const SETTINGS = join(homedir(), ".pi", "agent", "settings.json");

type Entry = { model?: string; display?: string; thinking?: string; note?: string };
type ModelRule = { model: string; thinking?: string };

interface Allowlist {
  defaults: ModelRule[];
  authorized: ModelRule[];
}

/** 读两档名单；文件缺失 / 解析失败返回 null（调用方按「保守拦截」处理）。 */
function loadAllowlist(): Allowlist | null {
  try {
    if (!existsSync(ALLOWLIST)) return null;
    const data = JSON.parse(readFileSync(ALLOWLIST, "utf8")) as {
      defaultModels?: Entry[];
      authorizedModels?: Entry[];
    };
    const parse = (entries: Entry[] | undefined): ModelRule[] =>
      (entries ?? [])
        .map((e) => ({
          model: String(e?.model ?? "").trim(),
          thinking: typeof e?.thinking === "string" ? e.thinking.trim() : undefined,
        }))
        .filter((e) => e.model);
    const defaults = parse(data.defaultModels);
    const authorized = parse(data.authorizedModels);
    if (!defaults.length) return null;
    return { defaults, authorized };
  } catch {
    return null;
  }
}

/** 当前默认模型（settings.json 的 provider/model 拼完整名）。 */
function defaultModelName(): string | null {
  try {
    const d = JSON.parse(readFileSync(SETTINGS, "utf8")) as {
      defaultProvider?: string;
      defaultModel?: string;
    };
    if (!d.defaultModel) return null;
    const m = String(d.defaultModel).trim();
    const p = d.defaultProvider ? String(d.defaultProvider).trim() : "";
    if (p && !m.startsWith(`${p}/`)) return `${p}/${m}`;
    return m;
  } catch {
    return null;
  }
}

function onMacmini(): boolean {
  return hostname().toLowerCase().includes("mac-mini");
}

const SSH_MACMINI_RE = /(?:^|[\s;&|(`])ssh\b[^\n;&|`]*?(?:\bmac-mini\b|\bmacmini\b)/i;

/** 段内是否在启动 pi（允许引号前缀，覆盖 tmux / ssh 包裹形态）。 */
const PI_LAUNCH_RE = /(?:^|[\s;&|(`"'])(?:[^\s;&|()`"']*\/)?pi\s/;

function modelOf(seg: string): string | null {
  const m = seg.match(/--model(?:=|\s+)([^\s;&|'"]+)/);
  return m ? m[1] : null;
}

const THINKING_LEVELS = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);

/** 拆出 `--model provider/id:max` 这种思考等级后缀（pi 原生支持的写法）。 */
function splitThinking(raw: string): { model: string; thinking?: string } {
  const idx = raw.lastIndexOf(":");
  if (idx <= 0) return { model: raw };
  const suffix = raw.slice(idx + 1);
  if (!THINKING_LEVELS.has(suffix)) return { model: raw };
  return { model: raw.slice(0, idx), thinking: suffix };
}

function hasThinking(seg: string, thinking: string, suffix?: string): boolean {
  return suffix === thinking || new RegExp(`--thinking(?:=|\\s+)${thinking}\\b`).test(seg);
}

function deny(reason: string, allow: Allowlist | null): string {
  const lines = [
    "⛔ 拦下：macmini 上启动 pi 时用的模型不符合两档名单。",
    "",
    "2026-12-01 用户立规：macmini 上能用的模型分两档——",
    "  默认名单：无需授权即可用；授权名单：需用户当轮明确同意才可用。",
    "  两档之外的模型一律不准用。",
  ];
  if (allow) {
    lines.push("", "默认名单：", ...allow.defaults.map((e) => `- ${e.model}`));
    lines.push(
      "",
      "授权名单（需授权）：",
      ...(allow.authorized.length ? allow.authorized.map((e) => `- ${e.model}`) : ["- （空）"]),
    );
  } else {
    lines.push(
      "",
      "⚠️ 清单文件缺失或格式错误，已保守拦截：",
      `  ${ALLOWLIST}`,
      "先修好清单（defaultModels / authorizedModels 两个数组），再起会话。",
    );
  }
  lines.push(
    "",
    `本次问题：${reason}`,
    "",
    "先跑一次选择器，它会给出默认名单里该用哪个：",
    "  `python3 ~/.pi/agent/patch/macmini-models/pick.py`",
    "默认名单里的模型跑不通（隧道 / 网络 / 模型报错）时，**停下来向用户汇报原因**，",
    "不得自行改用名单外的模型顶替。",
    "",
    "若用户当轮明确同意用授权名单里的模型，命令末尾加 `# AI_AUTHORIZED_MODEL` 再执行。",
  );
  return lines.join("\n");
}

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event) => {
    try {
      const toolName = event.toolName;
      if (toolName !== "bash" && toolName !== "macminiRun") return;
      const command = (event.input as { command?: string })?.command ?? "";
      if (!command) return;

      const macminiTarget =
        toolName === "macminiRun" || onMacmini() || SSH_MACMINI_RE.test(command);
      if (!macminiTarget) return;

      const authorizedByUser = command.includes(MARK);
      const allow = loadAllowlist();

      for (const raw of command.split(/&&|\|\||[;|\n]/)) {
        const seg = raw.replace(/^\s+/, "");
        if (!seg) continue;
        if (!PI_LAUNCH_RE.test(seg)) continue;

        const rawModel = modelOf(seg);
        if (rawModel) {
          const { model, thinking } = splitThinking(rawModel);
          if (!allow) return { block: true, reason: deny("清单文件缺失或格式错误", allow) };

          const def = allow.defaults.find((e) => e.model === model);
          if (def) continue; // 默认名单：无需授权

          const auth = allow.authorized.find((e) => e.model === model);
          if (!auth) {
            return {
              block: true,
              reason: deny(`模型 ${model} 不在两档名单里（即使用 ${MARK} 也不能放行）`, allow),
            };
          }
          if (!authorizedByUser) {
            return {
              block: true,
              reason: deny(`模型 ${model} 在授权名单里，需用户当轮明确同意（命令末尾加 # ${MARK}）`, allow),
            };
          }
          const want = auth.thinking;
          if (want && !hasThinking(seg, want, thinking)) {
            return {
              block: true,
              reason: deny(
                `用授权名单模型 ${model} 时必须带 --thinking ${want}（也可写成 --model ${model}:${want}）`,
                allow,
              ),
            };
          }
          continue;
        }

        // 不带 --model：默认模型必须在默认名单里（授权名单模型不能当默认，否则绕过授权）
        const dflt = defaultModelName();
        if (!allow || !dflt || !allow.defaults.some((e) => e.model === dflt)) {
          return {
            block: true,
            reason: deny(
              `没有 --model，而默认模型 ${dflt ?? "(读不到 settings.json)"} 不在默认名单里`,
              allow,
            ),
          };
        }
      }
    } catch {
      /* 判定异常时不阻塞会话 */
    }
  });
}
