#!/usr/bin/env python3
"""按需把全局能力层推送到 macmini（macmini 是临时算力，像 worktree：用完就清）。

2026-12-23 起撤销了常驻的 Syncthing 共享，改成「用之前 push、用完 clean」：
  python3 push.py            # 推 ~/.pi/agent（约 4 MB，1~2 秒）
  python3 push.py private    # 另外推 ~/.dev/private（任务确实要私有内容时才推）
  python3 push.py all        # 两个都推

排除项沿用 stignore-pi-agent / stignore-private：macmini 自己的 sessions/state/logs/tmp/
intercom/npm/bin（架构相关）以及机器本地配置不会被覆盖。
"""
import subprocess
import sys
import time
from pathlib import Path

HOME = Path.home()
HERE = Path(__file__).resolve().parent
REMOTE = "mac-mini"

TARGETS = {
    "pi-agent": {
        "src": HOME / ".pi/agent",
        "dst": "/Users/mac/.pi/agent",
        "ignore": HERE / "stignore-pi-agent",
    },
    "private": {
        "src": HOME / ".dev/private",
        "dst": "/Users/mac/.dev/private",
        "ignore": HERE / "stignore-private",
    },
}


def excludes_from(stignore: Path) -> list[str]:
    out = []
    for raw in stignore.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("//"):
            continue
        line = line.replace("(?d)", "")
        out.append(f"--exclude={line}")
    out.append("--exclude=.stfolder")
    out.append("--exclude=.stignore")
    out.append("--exclude=.DS_Store")
    return out


def push(name: str) -> None:
    spec = TARGETS[name]
    cmd = ["rsync", "-az", "--delete", *excludes_from(spec["ignore"]),
           f"{spec['src']}/", f"{REMOTE}:{spec['dst']}/"]
    print(f"→ 推送 {name}: {spec['src']} → {REMOTE}:{spec['dst']}")
    subprocess.run(cmd, check=True)
    if name == "pi-agent":
        stamp = f"date +%s > {spec['dst']}/state/pushed-from-local-at"
        subprocess.run(["ssh", REMOTE, stamp], check=False)
    print(f"✅ {name} 已推送（{time.strftime('%Y-%m-%d %H:%M:%S')}）")


def main(argv: list[str]) -> int:
    which = argv[1] if len(argv) > 1 else "pi-agent"
    names = ["pi-agent", "private"] if which == "all" else [which]
    for n in names:
        if n not in TARGETS:
            print(f"用法：{argv[0]} [pi-agent|private|all]", file=sys.stderr)
            return 2
        push(n)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
