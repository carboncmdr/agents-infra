#!/usr/bin/env bash
# cmux split-move：把已有 tab 搬到指定方向的新分屏（cmux split-off 的封装）。
# 供 pi 的 /split-move 斜杠命令（extensions/split-move.ts）与终端直接使用。用法见 -h。
set -euo pipefail

usage() {
  cat <<'EOF'
用法: split-move [left|right|up|down] [选项]（方向默认 right）

把一个已有 tab 搬到指定方向的新分屏，原 pane 保留其余 tab（不新建空终端）。

选项:
  --surface <id|ref>    要搬的 surface，默认 $CMUX_SURFACE_ID
  --workspace <id|ref>  解析引用 / 校验用的 workspace，默认 $CMUX_WORKSPACE_ID
  --focus <true|false>  搬完是否聚焦被搬的 surface，默认 true
  --dry-run             只校验并打印将执行的命令，不动布局
  -h, --help            打印本帮助

示例:
  split-move                                       # 当前 tab 搬到右边（默认），焦点跟随
  split-move left                                  # 搬到左边
  split-move --surface surface:7 --focus false     # 搬文档到右边，自己留在原处

退出码: 0 成功 / 2 参数错 / 3 找不到 surface 或 cmux / 4 源 pane 只剩一个 tab / 5 cmux 失败
EOF
}

die() {
  local code="$1"
  shift
  printf '%s\n' "$*" >&2
  exit "$code"
}

direction="right"
surface="${CMUX_SURFACE_ID:-}"
workspace="${CMUX_WORKSPACE_ID:-}"
workspace_explicit=""
focus="true"
dry_run="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    left|right|up|down) direction="$1"; shift ;;
    --surface)
      [[ $# -ge 2 ]] || { usage >&2; exit 2; }
      surface="$2"; shift 2 ;;
    --workspace)
      [[ $# -ge 2 ]] || { usage >&2; exit 2; }
      workspace="$2"; workspace_explicit="$2"; shift 2 ;;
    --focus)
      [[ $# -ge 2 ]] || { usage >&2; exit 2; }
      focus="$2"; shift 2 ;;
    --dry-run) dry_run="true"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf '未知参数：%s\n\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
done

case "$focus" in
  true|false) ;;
  *) die 2 "--focus 只接受 true 或 false，收到：$focus" ;;
esac

surface="${surface//[[:space:]]/}"
[[ -n "$surface" ]] || die 3 "拿不到要搬的 surface：没有 --surface，环境变量 CMUX_SURFACE_ID 也是空的（不在 cmux 终端里？）"

cmux_bin="${CMUX_BIN:-}"
if [[ -z "$cmux_bin" ]]; then
  if command -v cmux >/dev/null 2>&1; then
    cmux_bin="$(command -v cmux)"
  elif [[ -x /Applications/cmux.app/Contents/Resources/bin/cmux ]]; then
    cmux_bin=/Applications/cmux.app/Contents/Resources/bin/cmux
  else
    die 3 "找不到 cmux 可执行文件（PATH 里没有，/Applications/cmux.app 下也没有）"
  fi
fi

# ── 搬前校验：确认 surface 在哪个 pane、pane 里是否还有别的 tab ──────────────
# 纯数字（索引）无法稳定匹配，交给 cmux 自己解析。
pane_ref=""
surface_count=""
if command -v jq >/dev/null 2>&1 && [[ -n "$workspace" && ! "$surface" =~ ^[0-9]+$ ]]; then
  panes_json="$("$cmux_bin" list-panes --workspace "$workspace" --json 2>/dev/null || true)"
  if [[ -n "$panes_json" ]]; then
    pane_info="$(jq -r --arg s "$surface" '
      [ .panes[]
        | select(
            (((.surface_ids  // []) | map(ascii_downcase)) | index($s | ascii_downcase))
            or
            (((.surface_refs // []) | map(ascii_downcase)) | index($s | ascii_downcase))
          )
        | "\(.ref) \(.surface_count // ((.surface_ids // []) | length))"
      ] | first // ""' <<<"$panes_json")"
    if [[ -z "$pane_info" ]]; then
      die 3 "在 workspace $workspace 里找不到 surface ${surface}；它可能在别的 workspace（用 --workspace 指定），或不在当前窗口。"
    fi
    pane_ref="${pane_info%% *}"
    surface_count="${pane_info##* }"
  fi
fi

if [[ -n "$surface_count" && "$surface_count" -lt 2 ]]; then
  die 4 "✗ 源 pane（${pane_ref}）只有 1 个 tab，split-off 会拒绝搬走（原处会留下空 pane）。
两条出路：
  1. 先在源 pane 里再开一个 tab：cmux new-surface --type terminal --pane ${pane_ref}
  2. 改用内置快捷键 ⌥⇧⌘→（Move Surface to Pane on Right）：允许搬走并在原处补一个新终端"
fi

# ── 执行 ──────────────────────────────────────────────────────────────────────
cmd=("$cmux_bin" split-off --surface "$surface" "$direction" --focus "$focus")
if [[ -n "$workspace_explicit" ]]; then
  cmd+=(--workspace "$workspace_explicit")
fi

if [[ "$dry_run" == "true" ]]; then
  printf '将执行: '
  printf '%q ' "${cmd[@]}"
  printf '\n'
  if [[ -n "$pane_ref" ]]; then
    printf '校验通过: surface %s 在 %s（该 pane 共 %s 个 tab）\n' "$surface" "$pane_ref" "$surface_count"
  fi
  exit 0
fi

if ! output="$("${cmd[@]}" 2>&1)"; then
  die 5 "cmux split-off 失败：$output"
fi
printf '%s\n' "$output"

# ── 搬完回读布局，确认分屏真的生效 ──────────────────────────────────────────
if command -v jq >/dev/null 2>&1 && [[ -n "$workspace" ]]; then
  "$cmux_bin" list-panes --workspace "$workspace" --json 2>/dev/null \
    | jq -r '.panes | sort_by(.index) | .[]
             | "  \(.ref)  tabs=\(.surface_count)  selected=\(.selected_surface_ref)"' || true
fi
