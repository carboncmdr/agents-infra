#!/usr/bin/env bash
# 安装「只读项目守护」：写配置 + 装 LaunchAgent（每 60 秒巡检）+ 立即上锁。
#
# 用法：./install.sh              （安装 / 重装；已有配置会保留）
#       ./install.sh --uninstall  （卸载 LaunchAgent；目录当前仍锁着，需手动 unlock）
#
# 保护对象与白名单都在 ~/.pi/agent/state/write-permission/config.json 里改，不需要改本脚本。
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GUARD="$HERE/guard.py"
STATE="$HOME/.pi/agent/state/write-permission"
PLIST="$HOME/Library/LaunchAgents/com.carboncmdr.write-permission-guard.plist"
LABEL="com.carboncmdr.write-permission-guard"

PY="$(command -v python3 || true)"
[ -n "$PY" ] || { echo "[ERR] 找不到 python3"; exit 1; }

if [ "${1:-}" = "--uninstall" ]; then
  launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "✅ 已卸载 LaunchAgent（受保护目录当前仍处于锁定状态；解除：python3 $GUARD unlock --ttl 300 --reason uninstall）"
  exit 0
fi

mkdir -p "$STATE" "$HOME/Library/LaunchAgents"

# 1) 配置（已存在则保留，不覆盖用户的保护清单与白名单）
"$PY" - <<'PYEOF'
import json, os, pathlib
state = pathlib.Path.home() / ".pi" / "agent" / "state" / "write-permission"
cfg = state / "config.json"
if cfg.exists():
    print(f"✅ 保留已有配置 {cfg}")
else:
    cfg.write_text(json.dumps({
        "projects": [
            {"name": "hyperliquid-research-trial",
             "path": "~/Developer/hyperliquid-research-trial",
             "whitelist": [], "note": "2026-12-18 用户要求只读"},
            {"name": "NewsScoreStudy",
             "path": "~/Developer/NewsScoreStudy",
             "whitelist": [], "note": "2026-12-18 用户要求只读"}
        ],
        "authorized": ["cmux", "ghostty", "pi"],
        "ttl_default": 600,
        "ttl_max": 3600
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"✅ 写入配置 {cfg}")
PYEOF

# 2) LaunchAgent（每 60 秒巡检：token 过期自动上锁；无 token 被摘标志则重新上锁 + 通知）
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
  <dict><key>WRITE_PERMISSION_GUARD_DAEMON</key><string>1</string></dict>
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

# 3) 立即上锁
"$PY" "$GUARD" lock --reason "install"
echo
"$PY" "$GUARD" status
