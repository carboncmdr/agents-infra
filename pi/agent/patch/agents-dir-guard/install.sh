#!/usr/bin/env bash
# 安装 ~/.agents 目录守护：写策略文件 + 装 LaunchAgent（每 60 秒巡检）+ 立即上锁。
#
# 用法：./install.sh            （安装；已有安装会重装并保留策略）
#       ./install.sh --uninstall
# 需要：python3（本机已有）。不需要 root —— 用的是用户级不可变标志 uchg
#      （chflags 对属主自己即可设置）。若要升级成 root 级 schg（连 root 都改不了、
#      必须 sudo 才能解），见 README「可选：升级到 root 级」。
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GUARD="$HERE/guard.py"
STATE="$HOME/.pi/agent/state/agents-guard"
PLIST="$HOME/Library/LaunchAgents/com.carboncmdr.agents-dir-guard.plist"
LABEL="com.carboncmdr.agents-dir-guard"

PY="$(command -v python3 || true)"
[ -n "$PY" ] || { echo "[ERR] 找不到 python3"; exit 1; }

if [ "${1:-}" = "--uninstall" ]; then
  launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "✅ 已卸载 LaunchAgent（目录当前仍处于锁死状态；解除：${GUARD} unlock --ttl 300 --reason uninstall）"
  exit 0
fi

mkdir -p "$STATE" "$HOME/Library/LaunchAgents"

# 1) 策略（已存在则保留，不覆盖用户改动）
if [ ! -f "$STATE/policy.json" ]; then
  cat > "$STATE/policy.json" <<'JSON'
{
  "target": "~/.agents",
  "authorized": ["cmux", "ghostty", "pi"],
  "ttl_default": 600,
  "ttl_max": 3600,
  "snapshots_keep": 5
}
JSON
  echo "✅ 写入策略 $STATE/policy.json（授权写入者：cmux / ghostty / pi）"
else
  echo "✅ 保留已有策略 $STATE/policy.json"
fi

# 2) 目标目录（不存在就建空目录再锁——否则以后任何程序都能直接建出来写内容）
# 兼容旧版本 guard.py（无 target 子命令）时回落到 $HOME/.agents
TARGET="$("$PY" "$GUARD" target 2>/dev/null || true)"
[ -n "$TARGET" ] || TARGET="$HOME/.agents"
mkdir -p "$TARGET" && chmod 755 "$TARGET"
echo "✅ 目标目录就绪：$TARGET"

# 3) LaunchAgent
cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$PY</string>
    <string>$GUARD</string>
    <string>check</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>AGENTS_GUARD_DAEMON</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>60</integer>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key><string>$STATE/daemon.out.log</string>
  <key>StandardErrorPath</key><string>$STATE/daemon.err.log</string>
</dict>
</plist>
PLISTEOF

plutil -lint "$PLIST" >/dev/null

launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UID" "$PLIST"
launchctl enable "gui/$UID/$LABEL"
echo "✅ LaunchAgent 已加载（${LABEL}，每 60 秒巡检）"

# 4) 立即上锁 + 建基线快照
"$PY" "$GUARD" lock --reason install
echo
"$PY" "$GUARD" status
