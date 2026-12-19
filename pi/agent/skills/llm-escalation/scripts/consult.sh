#!/usr/bin/env bash
# consult.sh — 请教外部模型（一次性子进程，不切换当前会话模型）
#
# 用法：
#   ./consult.sh --model wavespeed/openai/gpt-6.1-sol --level max < prompt.md
#   ./consult.sh --model wavespeed/anthropic/claude-fable-5.2 --level max --prompt-file /tmp/p.md
#   ./consult.sh --model ... --dry-run          # 只打印将执行的命令与 footer
#
# 三条硬规则（用户 2026-12-19 立）：
#   1. 调用前后打印英文 footer，说明当前正在请教哪个模型
#   2. 余额不足 → 立刻中断并提示充值，绝不回退到当前模型自己做
#   3. 不落会话、不加载本团队扩展/规则/技能（-ne -nc -ns），避免污染外援判断
#
# 退出码：0 成功；2 参数错误；3 凭据未就绪；4 余额不足（须充值）；5 调用失败

set -uo pipefail

MODEL=""; LEVEL="max"; PROMPT_FILE=""; DRY_RUN=0; TIMEOUT=900

while [ $# -gt 0 ]; do
  case "$1" in
    --model) MODEL="${2:-}"; shift 2 ;;
    --level) LEVEL="${2:-}"; shift 2 ;;
    --prompt-file) PROMPT_FILE="${2:-}"; shift 2 ;;
    --timeout) TIMEOUT="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
done

[ -z "$MODEL" ] && { echo "--model 必填，例：wavespeed/openai/gpt-6.1-sol" >&2; exit 2; }
case "$LEVEL" in off|minimal|low|medium|high|xhigh|max) ;; *) echo "--level 非法：$LEVEL" >&2; exit 2 ;; esac

PROVIDER="${MODEL%%/*}"
if [ -z "$PROVIDER" ] || [ "$PROVIDER" = "$MODEL" ]; then
  echo "--model 必须带平台前缀，例：wavespeed/openai/gpt-6.1-sol" >&2; exit 2
fi

# 提示词来源：文件 > 管道 > 报错
PROMPT=""
if [ -n "$PROMPT_FILE" ]; then
  [ -f "$PROMPT_FILE" ] || { echo "找不到提示词文件：$PROMPT_FILE" >&2; exit 2; }
  PROMPT="$(cat "$PROMPT_FILE")"
elif [ ! -t 0 ]; then
  PROMPT="$(cat)"
fi
[ -z "$PROMPT" ] && { echo "没有提示词：用 --prompt-file 或管道传入" >&2; exit 2; }

# 凭据就绪检查（缺 key 直接停，不要等调用失败）
if ! pi auth check --provider "$PROVIDER" --json 2>/dev/null | grep -q '"status":"ready"'; then
  echo "❌ 平台 ${PROVIDER} 凭据未就绪：pi auth check --provider ${PROVIDER}" >&2
  echo "   把 key 写入 ~/.pi/agent/auth.json 的 ${PROVIDER} 条目（type 必须是 api_key）后重试。" >&2
  exit 3
fi

FOOTER_OPEN="▶ Consulting external model: ${MODEL} (level=${LEVEL}) — current session model unchanged."
FOOTER_CLOSE_OK="■ External consult finished: ${MODEL} (level=${LEVEL}) — result returned, no fallback used."
FOOTER_CLOSE_BAL="■ External consult ABORTED: ${MODEL} — insufficient balance. Top up the provider, then retry. No fallback was attempted."

echo "$FOOTER_OPEN" >&2

CMD=(pi -p --no-session -ne -nc -ns --model "${MODEL}:${LEVEL}")
if [ "$DRY_RUN" -eq 1 ]; then
  printf 'DRY-RUN: %s\n' "${CMD[*]}"
  printf 'prompt bytes: %d\n' "${#PROMPT}"
  echo "$FOOTER_CLOSE_OK" >&2
  exit 0
fi

OUT_FILE="$(mktemp -t consult-out)"
ERR_FILE="$(mktemp -t consult-err)"
trap 'rm -f "$OUT_FILE" "$ERR_FILE"' EXIT

if [ -n "${CONSULT_FAKE_ERR:-}" ]; then
  # 仅测试用：伪造错误输出，验证「余额不足→中断」分支
  printf '%s' "$CONSULT_FAKE_ERR" >"$ERR_FILE"
  RC=1
else
  printf '%s' "$PROMPT" | timeout "$TIMEOUT" "${CMD[@]}" >"$OUT_FILE" 2>"$ERR_FILE"
  RC=$?
fi

# 余额 / 配额类失败：立刻中断，绝不回退
if grep -qiE 'insufficient|balance|credit|quota|exceeded your|payment|402|billing' "$OUT_FILE" "$ERR_FILE" 2>/dev/null; then
  [ -s "$OUT_FILE" ] && { cat "$OUT_FILE" >&2; echo >&2; }
  [ -s "$ERR_FILE" ] && { cat "$ERR_FILE" >&2; echo >&2; }
  echo "$FOOTER_CLOSE_BAL" >&2
  exit 4
fi

if [ "$RC" -ne 0 ]; then
  cat "$ERR_FILE" >&2
  echo "■ External consult FAILED: ${MODEL} (rc=${RC}) — 不自动回退，请判断是重试还是改档。" >&2
  exit 5
fi

cat "$OUT_FILE"
echo "$FOOTER_CLOSE_OK" >&2
exit 0
