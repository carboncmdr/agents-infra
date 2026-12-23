#!/usr/bin/env python3
"""用完清理 macmini（临时算力，像 worktree：用完就收）。

  python3 clean.py          # 清停下来：macmini 上 pi-* tmux 会话 + pi 运行时数据

清的东西：
  - macmini 上名字以 pi- 开头的 tmux 会话（后台 pi 会话，用完即清）
  - macmini ~/.pi/agent 下的运行时目录内容：sessions / logs / tmp / intercom
  - macmini /tmp/macmini-jobs 下的旧任务日志

不动：
  - ~/.pi/agent 的规则 / 技能 / 扩展（下次 push.py 再刷新，不必重推）
  - ~/Developer 下的仓库 clone（项目代码走 GitHub，各自 clone）
  - macmini 自己的 state/（模型缓存、信任等机器本地状态）
"""
import subprocess
import sys

REMOTE = "mac-mini"

SCRIPT = r"""
set -u
sessions=$(tmux ls 2>/dev/null | cut -d: -f1 | grep '^pi-' || true)
if [ -n "$sessions" ]; then
  for s in $sessions; do tmux kill-session -t "$s" 2>/dev/null || true; done
  echo "killed: $(echo $sessions | tr '\n' ' ')"
else
  echo "no pi-* tmux sessions"
fi
for d in sessions logs tmp intercom; do
  if [ -d "$HOME/.pi/agent/$d" ]; then
    find "$HOME/.pi/agent/$d" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null || true
  fi
done
rm -rf /tmp/macmini-jobs/* 2>/dev/null || true
du -sh "$HOME/.pi/agent" 2>/dev/null
echo cleaned
"""


def main() -> int:
    r = subprocess.run(["ssh", REMOTE, "bash -s"], input=SCRIPT, text=True)
    return r.returncode


if __name__ == "__main__":
    sys.exit(main())
