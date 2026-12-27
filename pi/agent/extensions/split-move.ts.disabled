/**
 * split-move.ts — 人用的斜杠命令 `/split-move`：把一个 cmux tab 搬到指定方向的新分屏。
 *
 * 为什么是命令而不是 skill：这是给人敲的操作入口，模型没必要知道，也不该占用每轮常驻的
 * skill description 预算。命令只在本机调 cmux 控制接口，不产生任何 LLM 上下文。
 *
 * 用法：
 *   /split-move                       当前 tab 搬到右边（默认方向），焦点跟随
 *   /split-move left|up|down          搬到对应方向
 *   /split-move --focus false         搬完不夺焦点（搬文档、自己留在原 pane）
 *   /split-move --surface surface:7   搬指定的 tab
 *   /split-move --dry-run             只校验并显示将执行的命令
 *
 * 实现在 ~/.pi/agent/patch/split-move/move.sh（同一个脚本可在终端直接跑，也能被别的脚本调用；
 * 放在 patch/ 是因为 bin/ 不进 agents-infra 镜像）。脚本负责校验「源 pane 不会变空」并给出
 * 可操作提示，本扩展只做参数透传与结果展示。
 */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { AutocompleteItem } from "@earendil-works/pi-tui";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const execFileAsync = promisify(execFile);

const SCRIPT = join(homedir(), ".pi", "agent", "patch", "split-move", "move.sh");
const DIRECTIONS = ["right", "left", "up", "down"];

/** 当前会话是否跑在 cmux 里（cmux 注入 CMUX_* 环境变量；Ghostty 等其它终端没有）。 */
function inCmux(): boolean {
  return Boolean(
    process.env.CMUX_WORKSPACE_ID ||
      process.env.CMUX_SURFACE_ID ||
      process.env.CMUX_PANEL_ID ||
      process.env.CMUX_SOCKET ||
      process.env.CMUX_SOCKET_PATH,
  );
}

const USAGE = [
  "/split-move                       当前 tab 搬到右边（默认方向，焦点跟随）",
  "/split-move left                  搬到左边（up / down 同理）",
  "/split-move --focus false         搬完不夺焦点：适合搬文档、自己留在原 pane",
  "/split-move --surface surface:7   搬指定的 tab（surface 用 cmux list-panes 查）",
  "/split-move --dry-run             只校验并显示将执行的命令，不动布局",
].join("\n");

function parseArgs(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** 把 execFile 的失败（含退出码与 stderr）压成一行可读文本。 */
function failureText(err: unknown): string {
  if (typeof err === "object" && err !== null) {
    const boxed = err as { stderr?: string; stdout?: string; message?: string };
    const text = (boxed.stderr || boxed.stdout || boxed.message || "").trim();
    if (text) return text;
  }
  return String(err);
}

export default function (pi: ExtensionAPI) {
  pi.registerCommand("split-move", {
    description: "把当前 cmux tab 搬到左/右/上/下新分屏，方向默认 right（人用命令，不经过模型）",

    getArgumentCompletions: (prefix: string): AutocompleteItem[] | null => {
      const items: AutocompleteItem[] = [
        ...DIRECTIONS.map((direction) => ({ value: direction, label: direction })),
        { value: "--focus false", label: "--focus false（不夺焦点）" },
        { value: "--dry-run", label: "--dry-run（只校验）" },
        { value: "--help", label: "--help（用法）" },
      ];
      const filtered = items.filter((item) => item.value.startsWith(prefix));
      return filtered.length > 0 ? filtered : null;
    },

    handler: async (args: string, ctx: any) => {
      const tokens = parseArgs(args ?? "");

      if (tokens.includes("-h") || tokens.includes("--help")) {
        ctx?.ui?.notify?.(USAGE, "info");
        return;
      }

      if (!inCmux()) {
        ctx?.ui?.notify?.(
          "/split-move 只在 cmux 里可用（它是 cmux 的分屏控制接口）。当前终端不是 cmux：Ghostty 请用自身的分屏快捷键（默认 Cmd+D 向右、Cmd+Shift+D 向下）。",
          "info",
        );
        return;
      }

      if (!existsSync(SCRIPT)) {
        ctx?.ui?.notify?.(
          `找不到 ${SCRIPT}：全局能力层没同步完整（agents-infra 镜像没拉到？）`,
          "error"
        );
        return;
      }

      try {
        const { stdout, stderr } = await execFileAsync(SCRIPT, tokens, {
          env: process.env,
          timeout: 15000,
        });
        const output = [stdout, stderr]
          .map((part) => part.trim())
          .filter(Boolean)
          .join("\n");
        ctx?.ui?.notify?.(output || "已分屏", "info");
      } catch (err) {
        ctx?.ui?.notify?.(`分屏失败：${failureText(err)}`, "error");
      }
    },
  });
}
