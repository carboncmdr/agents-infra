#!/usr/bin/env python3
"""write-permission-guard —— 只读项目守护（2026-12-18 用户立规）

背景：`hyperliquid-research-trial`、`NewsScoreStudy` 两个项目**不允许任何 agent 或程序改动**
下面的文件；例外只有「经用户授权并加入白名单」的文件。

机制（三层，与 `~/.agents` 的 agents-dir-guard 同一套路）：

| 层 | 做什么 |
| --- | --- |
| 预防 | 对项目全树设 macOS 不可变标志 `uchg`（chflags）：create / write / unlink / rename 全部 EPERM，**不看进程名、不需要 root** |
| 授权 | `unlock --project X --ttl 600 --reason "..."` 临时摘标志并写带 TTL 的 token（只有 config 里 authorized 的身份能解） |
| 巡检 | LaunchAgent 每 60 秒跑 `check`：token 到期自动上锁；无 token 却有人摘了标志 → 重新上锁 + 通知 + 审计 |

白名单（用户授权后可写的文件，相对项目根的路径，支持 `*` 通配）在锁定时被跳过（保持可写）；
白名单之外的文件永远处于锁死状态。

用法：
    python3 guard.py status                       # 每个项目：锁定 / 未锁 / 白名单 / token
    python3 guard.py lock [--project X]           # 立刻上锁（默认全部项目）
    python3 guard.py unlock --project X --ttl 600 --reason "改文案"
    python3 guard.py check                        # 巡检（LaunchAgent 调用）
    python3 guard.py whitelist list
    python3 guard.py whitelist add NewsScoreStudy docs/note.md
    python3 guard.py whitelist remove NewsScoreStudy docs/note.md
    python3 guard.py audit --tail 20

身份识别（unlock 用）沿用 agents-dir-guard 的口径：`pi` / `cmux` / `ghostty` / `system`(LaunchAgent)。
"""

from __future__ import annotations

import fnmatch
import json
import os
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

STATE_DIR = Path.home() / ".pi" / "agent" / "state" / "write-permission"
CONFIG_FILE = STATE_DIR / "config.json"
TOKEN_FILE = STATE_DIR / "token.json"
AUDIT_FILE = STATE_DIR / "audit.log"

DEFAULT_CONFIG = {
    "projects": [
        {
            "name": "hyperliquid-research-trial",
            "path": "~/Developer/hyperliquid-research-trial",
            "whitelist": [],
            "note": "2026-12-18 用户要求只读",
        },
        {
            "name": "NewsScoreStudy",
            "path": "~/Developer/NewsScoreStudy",
            "whitelist": [],
            "note": "2026-12-18 用户要求只读",
        },
    ],
    "authorized": ["cmux", "ghostty", "pi"],
    "ttl_default": 600,
    "ttl_max": 3600,
}


# ---------------------------------------------------------------- 基础工具

def ensure_state() -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    if not CONFIG_FILE.exists():
        CONFIG_FILE.write_text(json.dumps(DEFAULT_CONFIG, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if not AUDIT_FILE.exists():
        AUDIT_FILE.touch()


def config() -> dict:
    ensure_state()
    try:
        return json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        print(f"[ERR] 配置读取失败：{exc}", file=sys.stderr)
        raise SystemExit(2)


def save_config(cfg: dict) -> None:
    CONFIG_FILE.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def audit(event: str, **kw) -> None:
    ensure_state()
    line = json.dumps({"ts": datetime.now().isoformat(timespec="seconds"), "event": event, **kw}, ensure_ascii=False)
    with AUDIT_FILE.open("a", encoding="utf-8") as fh:
        fh.write(line + "\n")


def notify(msg: str) -> None:
    try:
        subprocess.run(
            ["osascript", "-e", f'display notification "{msg}" with title "只读项目守护"'],
            check=False, capture_output=True, timeout=10,
        )
    except Exception:  # noqa: BLE001
        pass


def project_of(cfg: dict, name: str) -> dict:
    for p in cfg["projects"]:
        if p["name"].lower() == name.lower():
            return p
    print(f"[ERR] 未登记的项目：{name}（可选：{', '.join(p['name'] for p in cfg['projects'])}）", file=sys.stderr)
    raise SystemExit(2)


def root_of(project: dict) -> Path:
    return Path(os.path.expanduser(project["path"]))


def token() -> dict:
    ensure_state()
    try:
        return json.loads(TOKEN_FILE.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def save_token(data: dict) -> None:
    ensure_state()
    TOKEN_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def token_remaining(project_name: str) -> int:
    entry = token().get(project_name) or {}
    return max(0, int(entry.get("until", 0) - time.time()))


def caller_identities(explicit: str | None) -> list[str]:
    if explicit:
        return [explicit]
    ids: list[str] = []
    env = os.environ
    if env.get("CMUX_BUNDLE_ID") or env.get("CMUX_PANEL_ID"):
        ids.append("cmux")
    if env.get("TERM_PROGRAM") == "ghostty":
        ids.append("ghostty")
    if env.get("PI_SESSION_ID") or env.get("PI_CODING_AGENT") == "true":
        ids.append("pi")
    if env.get("WRITE_PERMISSION_GUARD_DAEMON") == "1":
        ids.append("system")
    return ids


# ---------------------------------------------------------------- 标志操作

def chflags_tree(path: Path, immutable: bool) -> bool:
    """整树设置/清除不可变标志（单个 chflags -R 进程，比逐文件快三个数量级）。"""
    flag = "uchg" if immutable else "nouchg"
    try:
        subprocess.run(["chflags", "-R", flag, str(path)], check=True, capture_output=True)
        return True
    except Exception:  # noqa: BLE001
        return False


def is_whitelisted(project: dict, rel: str) -> bool:
    for pattern in project.get("whitelist", []):
        if rel == pattern or fnmatch.fnmatch(rel, pattern) or rel.startswith(pattern.rstrip("/") + "/"):
            return True
    return False


def find_paths(root: Path, *, immutable: bool | None = None) -> list[str]:
    """用 find 扫一遍（单进程）：immutable=True 列出锁住的，False 列出未锁的。"""
    argv = ["find", str(root)]
    if immutable is True:
        argv += ["-flags", "uchg"]
    elif immutable is False:
        argv += ["-not", "-flags", "uchg"]
    argv += ["-print"]
    try:
        out = subprocess.run(argv, capture_output=True, text=True).stdout
    except Exception:  # noqa: BLE001
        return []
    return [line for line in out.splitlines() if line]


def whitelist_paths(project: dict) -> list[Path]:
    root = root_of(project)
    result: list[Path] = []
    for pattern in project.get("whitelist", []):
        if any(ch in pattern for ch in "*?["):
            for hit in root.glob(pattern):
                result.append(hit)
        else:
            candidate = root / pattern
            if candidate.exists():
                result.append(candidate)
    return result


def lock_project(project: dict, reason: str, who: str = "system") -> dict:
    root = root_of(project)
    if not root.exists():
        return {"project": project["name"], "skipped": "目录不存在"}
    if not chflags_tree(root, True):
        audit("lock_failed", project=project["name"], reason=reason, by=who)
        return {"project": project["name"], "locked": 0, "failed": 1, "error": "chflags -R uchg 失败"}
    # 白名单里的文件保持可写（父目录仍锁着：只能改已有文件，不能新建）
    for target in whitelist_paths(project):
        chflags_tree(target, False)
    locked = len(find_paths(root, immutable=True))
    audit("lock", project=project["name"], locked=locked, reason=reason, by=who)
    return {"project": project["name"], "locked": locked, "failed": 0}


def unlock_project(project: dict, ttl: int, reason: str, who: str) -> dict:
    root = root_of(project)
    if not root.exists():
        return {"project": project["name"], "skipped": "目录不存在"}
    if not chflags_tree(root, False):
        return {"project": project["name"], "unlocked": 0, "failed": 1, "error": "chflags -R nouchg 失败"}
    data = token()
    data[project["name"]] = {"until": time.time() + ttl, "by": who, "reason": reason}
    save_token(data)
    audit("unlock", project=project["name"], ttl=ttl, reason=reason, by=who)
    return {"project": project["name"], "unlocked": 1, "failed": 0, "ttl": ttl}


def unlocked_violations(project: dict) -> list[str]:
    """没有 token 覆盖时，找出「本该锁着却没锁」的路径（白名单除外）。"""
    root = root_of(project)
    whitelisted = {str(p) for p in whitelist_paths(project)}
    bad: list[str] = []
    for path in find_paths(root, immutable=False):
        if path in whitelisted:
            continue
        if any(path.startswith(w.rstrip("/") + "/") for w in whitelisted):
            continue
        bad.append(os.path.relpath(path, root))
    return bad


# ---------------------------------------------------------------- 命令

def cmd_status(args) -> int:
    cfg = config()
    for project in cfg["projects"]:
        root = root_of(project)
        if not root.exists():
            print(f"- {project['name']}: 目录不存在（{root}）")
            continue
        locked = len(find_paths(root, immutable=True))
        total = locked + len(unlocked_violations(project))
        remaining = token_remaining(project["name"])
        state = f"解锁中（剩 {remaining} 秒）" if remaining > 0 else "已上锁"
        wl = project.get("whitelist") or []
        print(f"- {project['name']}: {state} | 受保护条目 {locked}/{total} | 白名单 {len(wl)} 个")
        for item in wl:
            print(f"    白名单：{item}")
    return 0


def cmd_lock(args) -> int:
    cfg = config()
    targets = [project_of(cfg, args.project)] if args.project else cfg["projects"]
    for project in targets:
        result = lock_project(project, args.reason or "manual")
        print(f"✅ {result.get('project')}: 锁定 {result.get('locked', 0)} 项，失败 {result.get('failed', 0)} 项")
        data = token()
        data.pop(project["name"], None)
        save_token(data)
    return 0


def cmd_unlock(args) -> int:
    cfg = config()
    who = next((i for i in caller_identities(getattr(args, "ident", None)) if i in cfg["authorized"]), None)
    if not who:
        print("[ERR] 当前身份不在授权名单（config.authorized）内，拒绝解锁。", file=sys.stderr)
        audit("unlock_denied", ids=caller_identities(getattr(args, "ident", None)))
        return 3
    ttl = int(args.ttl or cfg.get("ttl_default", 600))
    ttl = max(30, min(ttl, int(cfg.get("ttl_max", 3600))))
    targets = [project_of(cfg, args.project)] if args.project else cfg["projects"]
    for project in targets:
        result = unlock_project(project, ttl, args.reason or "manual", who)
        print(f"✅ {result.get('project')}: 解锁 {result.get('unlocked', 0)} 项（{ttl} 秒），by={who}")
    return 0


def cmd_check(args) -> int:
    cfg = config()
    for project in cfg["projects"]:
        root = root_of(project)
        if not root.exists():
            continue
        remaining = token_remaining(project["name"])
        if remaining > 0:
            continue
        bad = unlocked_violations(project)
        if bad:
            lock_project(project, "check: 未授权解锁被重新上锁")
            audit("unauthorized_unlock_detected", project=project["name"], paths=bad[:20], count=len(bad))
            notify(f"{project['name']} 有 {len(bad)} 个文件被摘了只读标志，已重新上锁")
            print(f"⚠️  {project['name']}: 无 token 却被解锁 {len(bad)} 项 → 已重新上锁")
        else:
            print(f"✅ {project['name']}: 受保护（无 token，标志完整）")
    # 过期 token 清理
    data = token()
    expired = [name for name, entry in data.items() if int(entry.get("until", 0)) <= time.time()]
    if expired:
        for name in expired:
            data.pop(name, None)
        save_token(data)
        audit("token_expired", projects=expired)
    return 0


def cmd_whitelist(args) -> int:
    cfg = config()
    if args.action == "list":
        for project in cfg["projects"]:
            print(f"- {project['name']}:")
            for item in project.get("whitelist", []):
                print(f"    {item}")
        return 0
    project = project_of(cfg, args.project)
    rel = (args.path or "").strip()
    while rel.startswith("./"):
        rel = rel[2:]
    rel = rel.lstrip("/")
    if not rel:
        print("[ERR] 需要给出相对项目根的路径", file=sys.stderr)
        return 2
    items = project.setdefault("whitelist", [])
    if args.action == "add":
        if rel not in items:
            items.append(rel)
        save_config(cfg)
        target = root_of(project) / rel
        if target.exists():
            chflags_tree(target, False)
        audit("whitelist_add", project=project["name"], path=rel)
        print(f"✅ 已加入白名单：{project['name']} / {rel}（该文件现在可写）")
    else:
        if rel in items:
            items.remove(rel)
        save_config(cfg)
        audit("whitelist_remove", project=project["name"], path=rel)
        print(f"✅ 已移出白名单：{project['name']} / {rel}（下次 lock 后重新受保护）")
    return 0


def cmd_audit(args) -> int:
    ensure_state()
    lines = AUDIT_FILE.read_text(encoding="utf-8").splitlines()
    for line in lines[-int(args.tail or 20):]:
        print(line)
    return 0


def main(argv: list[str]) -> int:
    import argparse

    parser = argparse.ArgumentParser(prog="write-permission-guard", description="只读项目守护")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("status")
    p.set_defaults(func=cmd_status)

    p = sub.add_parser("lock")
    p.add_argument("--project")
    p.add_argument("--reason")
    p.set_defaults(func=cmd_lock)

    p = sub.add_parser("unlock")
    p.add_argument("--project")
    p.add_argument("--ttl", type=int)
    p.add_argument("--reason")
    p.add_argument("--as", dest="ident")
    p.set_defaults(func=cmd_unlock)

    p = sub.add_parser("check")
    p.set_defaults(func=cmd_check)

    p = sub.add_parser("whitelist")
    p.add_argument("action", choices=["add", "remove", "list"])
    p.add_argument("project", nargs="?")
    p.add_argument("path", nargs="?")
    p.set_defaults(func=cmd_whitelist)

    p = sub.add_parser("audit")
    p.add_argument("--tail", type=int, default=20)
    p.set_defaults(func=cmd_audit)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
