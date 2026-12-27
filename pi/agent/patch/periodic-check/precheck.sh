#!/bin/bash
# 全队仓库巡检的 precheck：只在「真有仓库不干净」时退出 0，
# 有问题的才去起 agent 处理；干净则退出 1，不烧 token（现由 launchd 的 periodic-check 主流程直接判定，本脚本保留供手动/外部调度使用）。
# 规则口径同 settle-repo-check：只扫 ~/Developer 下的 git 仓库主工作区。
set -u
found=1
for d in "$HOME"/Developer/*/; do
  [ -d "$d/.git" ] || continue
  if [ -n "$(git -C "$d" status --porcelain 2>/dev/null | head -1)" ]; then
    echo "dirty: $d"
    found=0
  fi
done
exit $found
