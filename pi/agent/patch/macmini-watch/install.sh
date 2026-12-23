#!/bin/bash
# 安装 macmini-watch 的 LaunchAgent（本机每 60 秒探测一次 macmini）
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
PLIST_SRC="$DIR/com.xhq.macmini-watch.plist"
PLIST_DST="$HOME/Library/LaunchAgents/com.xhq.macmini-watch.plist"
UID_NUM="$(id -u)"

mkdir -p "$HOME/.pi/agent/state"
sed "s|__HOME__|$HOME|g" "$PLIST_SRC" > "$PLIST_DST"

launchctl bootout "gui/$UID_NUM/com.xhq.macmini-watch" 2>/dev/null || true
launchctl bootstrap "gui/$UID_NUM" "$PLIST_DST"
launchctl enable "gui/$UID_NUM/com.xhq.macmini-watch"
launchctl list | grep macmini-watch || true
echo "已安装：$PLIST_DST"
