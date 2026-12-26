#!/bin/bash
# Orca automation 的 precheck（2026-12-26 迁移 Orca）：只在「真有仓库不干净」时退出 0，
# 让 Orca 才去起 agent 处理；干净则退出 1，Orca 记 skipped_precheck、不烧 token。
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
