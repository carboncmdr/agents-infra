#!/usr/bin/env python3
"""守护 ~/.agents/ 目录：只有授权写入者能往里写，其余程序一律被内核拒绝。

机制（三层）
1. 预防：对 ~/.agents 全树设 macOS 不可变标志 `uchg`。内核级拦截，任何进程
   （GUI App / 后台安装器 / 脚本）往里 create / write / unlink / rename 一律 EPERM，
   不需要 root、也不依赖进程名。
2. 授权：`unlock` 临时摘除标志并写 token（带 TTL 与调用者身份）。只有 policy.json
   `authorized` 里登记的身份才能解锁；pi 侧扩展会在自己写入前自动解锁，cmux / Ghostty / Orca
   里的用户命令手动执行 unlock。到期由守护进程自动 re-lock。
3. 巡检：LaunchAgent 每 60 秒跑 `check`——token 过期就 re-lock；token 不存在但标志被人
   摘掉了（说明有进程主动绕过）→ 立即 re-lock + 记审计 + 弹通知；每次 lock 记一次树快照，
   `restore` 可回滚到任一快照。

子命令
  status [--json]              查看当前状态（标志 / token / 授权名单 / 最近审计）
  lock [--reason R]            立即上锁并记快照
  unlock [--ttl 秒] [--reason R] [--as 身份]   临时解锁（须授权身份）
  check                        守护进程入口：策略巡检（LaunchAgent 每 60 秒调用）
  snapshot                     只记快照，不动标志
  restore --list | --from TS   列出快照 / 回滚到某个快照
  audit [--tail N]             打印审计日志

退出码：0 成功；2 用法错误；3 调用者不是授权写入者；4 目标目录不存在。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import traceback
from dataclasses import dataclass, field
from pathlib import Path

STATE_DIR = Path.home() / ".pi" / "agent" / "state" / "agents-guard"
POLICY_FILE = STATE_DIR / "policy.json"
TOKEN_FILE = STATE_DIR / "token.json"
AUDIT_FILE = STATE_DIR / "audit.log"
SNAPSHOT_DIR = STATE_DIR / "snapshots"

DEFAULT_POLICY = {
    "target": "~/.agents",
    "authorized": ["cmux", "ghostty", "orca", "pi"],
    "ttl_default": 600,
    "ttl_max": 3600,
    "snapshots_keep": 5,
    # 2026-12-23：~/.agents 改为跨机双向同步后，后台服务（Syncthing）必须能写，
    # uchg 与双向同步不兼容 → 置 false 时只保留快照 / 审计，不上不可变标志。
    "immutable": True,
}

UCHG = 0x00000002  # UF_IMMUTABLE


# ---------------------------------------------------------------- 基础工具


def policy() -> dict:
    p = dict(DEFAULT_POLICY)
    try:
        p.update(json.loads(POLICY_FILE.read_text(encoding="utf-8")))
    except Exception:
        pass
    p["target"] = str(Path(p["target"]).expanduser())
    return p


def target_path() -> Path:
    return Path(policy()["target"])


def audit(event: str, **kw) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    rec = {"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "event": event, **kw}
    with AUDIT_FILE.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    # 日志只留最近 1000 行
    try:
        lines = AUDIT_FILE.read_text(encoding="utf-8").splitlines()
        if len(lines) > 1000:
            AUDIT_FILE.write_text("\n".join(lines[-1000:]) + "\n", encoding="utf-8")
    except Exception:
        pass


def notify(msg: str) -> None:
    """系统通知（不抢焦点）。仅 LaunchAgent 里调用。"""
    safe = msg.replace('"', "'").replace("\\", "/")
    try:
        subprocess.run(
            ["/usr/bin/osascript", "-e", f'display notification "{safe}" with title "~/.agents 守护"'],
            check=False,
            capture_output=True,
            timeout=10,
        )
    except Exception:
        pass


def read_token() -> dict | None:
    try:
        tok = json.loads(TOKEN_FILE.read_text(encoding="utf-8"))
        return tok
    except Exception:
        return None


def token_valid(tok: dict | None) -> bool:
    if not tok:
        return False
    if tok.get("as") not in policy()["authorized"]:
        return False
    return float(tok.get("expires_at", 0)) > time.time()


# ---------------------------------------------------------------- 标记操作


def walk_paths(root: Path) -> list[Path]:
    """root 全树路径（含 root 自身，不跟随符号链接）。"""
    out = [root]
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        for name in dirnames + filenames:
            out.append(Path(dirpath) / name)
    return out


def set_flags(root: Path, immutable: bool) -> tuple[int, list[str]]:
    """全树设置/清除 uchg。返回 (成功数, 失败项)。"""
    ok, failed = 0, []
    for p in walk_paths(root):
        try:
            st = os.lstat(p)
            # 符号链接不支持 chflags，跳过（改指向目标的内容由目标自身守护）
            if os.path.islink(p):
                ok += 1
                continue
            cur = st.st_flags
            new = (cur | UCHG) if immutable else (cur & ~UCHG)
            if new != cur:
                os.chflags(p, new)
            ok += 1
        except Exception as exc:  # noqa: BLE001
            failed.append(f"{p}: {exc}")
    return ok, failed


def flags_state(root: Path) -> dict:
    immutable = writable = 0
    for p in walk_paths(root):
        try:
            if os.path.islink(p):
                continue
            if os.lstat(p).st_flags & UCHG:
                immutable += 1
            else:
                writable += 1
        except Exception:
            pass
    return {"immutable": immutable, "writable": writable}


# ---------------------------------------------------------------- 快照


def digest(p: Path) -> dict:
    try:
        st = os.lstat(p)
    except FileNotFoundError:
        return {}
    if os.path.islink(p):
        return {"t": "l", "to": os.readlink(p)}
    if p.is_dir():
        return {"t": "d", "mode": oct(st.st_mode & 0o777)}
    h = hashlib.sha256()
    try:
        with p.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                h.update(chunk)
    except Exception as exc:  # noqa: BLE001
        return {"t": "f", "err": str(exc), "mode": oct(st.st_mode & 0o777), "size": st.st_size}
    return {"t": "f", "sha": h.hexdigest(), "size": st.st_size, "mode": oct(st.st_mode & 0o777)}


def build_manifest(root: Path) -> dict[str, dict]:
    man: dict[str, dict] = {}
    for p in walk_paths(root):
        rel = "." if p == root else str(p.relative_to(root))
        man[rel] = digest(p)
    return man


def latest_snapshot() -> Path | None:
    snaps = sorted([p for p in SNAPSHOT_DIR.glob("*") if p.is_dir()])
    return snaps[-1] if snaps else None


def snapshot(root: Path, note: str = "") -> Path:
    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    ts = time.strftime("%Y%m%d-%H%M%S")
    dest = SNAPSHOT_DIR / ts
    n = 1
    # 先取上一份快照再建新目录（否则 latest_snapshot 会指向刚建的 dest，导致全量误报为新增）
    prev = latest_snapshot()
    prev_man = {}
    if prev and (prev / "manifest.json").exists():
        prev_man = json.loads((prev / "manifest.json").read_text(encoding="utf-8"))
    while dest.exists():
        n += 1
        dest = SNAPSHOT_DIR / f"{ts}-{n}"
    dest.mkdir(parents=True)
    man = build_manifest(root)
    (dest / "manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding="utf-8")
    # 拷一份内容，供 restore 用（目录通常极小；超过 50MB 只留清单不拷内容）
    total = 0
    for p in walk_paths(root):
        try:
            total += os.lstat(p).st_size if not p.is_dir() and not p.is_symlink() else 0
        except Exception:
            pass
    if total <= 50 * 1024 * 1024:
        try:
            shutil.copytree(root, dest / "tree", symlinks=True)
            # 拷贝会带上源文件的 uchg 标志，会让后续 prune 的 rmtree 静默失败——先把副本标志清干净
            for p in walk_paths(dest / "tree"):
                try:
                    if not os.path.islink(p):
                        os.chflags(p, os.lstat(p).st_flags & ~UCHG)
                except Exception:
                    pass
        except Exception as exc:  # noqa: BLE001
            audit("snapshot_copy_failed", error=str(exc))
    else:
        audit("snapshot_tree_skipped", bytes=total)
    added = sorted(set(man) - set(prev_man))
    removed = sorted(set(prev_man) - set(man))
    changed = sorted(k for k in set(man) & set(prev_man) if man[k] != prev_man[k])
    audit(
        "snapshot",
        dir=dest.name,
        note=note,
        files=len(man),
        added=added[:20],
        removed=removed[:20],
        changed=changed[:20],
        added_n=len(added),
        removed_n=len(removed),
        changed_n=len(changed),
    )
    prune()
    return dest


def prune() -> None:
    keep = int(policy().get("snapshots_keep", 5))
    snaps = sorted([p for p in SNAPSHOT_DIR.glob("*") if p.is_dir()])
    for old in snaps[:-keep] if len(snaps) > keep else []:
        # 快照副本里可能留着 uchg（旧版本遗留），先清再删
        for p in walk_paths(old):
            try:
                if not os.path.islink(p):
                    os.chflags(p, os.lstat(p).st_flags & ~UCHG)
            except Exception:
                pass
        shutil.rmtree(old, ignore_errors=True)


# ---------------------------------------------------------------- 身份


def caller_identities(explicit: str | None) -> list[str]:
    ids: list[str] = []
    if explicit:
        ids.append(explicit)
    env = os.environ
    if env.get("PI_SESSION_ID") or env.get("PI_CODING_AGENT") == "true":
        ids.append("pi")
    if env.get("CMUX_BUNDLE_ID") or env.get("CMUX_PANEL_ID"):
        ids.append("cmux")
    if env.get("TERM_PROGRAM", "").lower() == "ghostty":
        ids.append("ghostty")
    if env.get("ORCA_PANE_KEY") or env.get("TERM_PROGRAM", "").lower() == "orca":
        ids.append("orca")
    if env.get("AGENTS_GUARD_DAEMON") == "1":
        ids.append("system")
    return ids


def authorized_identity(explicit: str | None) -> str | None:
    pol = policy()
    allowed = set(pol["authorized"]) | {"system"}
    for ident in caller_identities(explicit):
        if ident in allowed:
            return ident
    return None


# ---------------------------------------------------------------- 子命令


def cmd_status(args) -> int:
    root = target_path()
    pol = policy()
    st = {"target": str(root), "exists": root.exists()}
    if root.exists():
        st["flags"] = flags_state(root)
    tok = read_token()
    st["token"] = tok
    st["token_valid"] = token_valid(tok)
    st["authorized"] = pol["authorized"]
    st["ttl_default"] = pol["ttl_default"]
    snap = latest_snapshot()
    st["latest_snapshot"] = snap.name if snap else None
    st["blocked"] = bool(st.get("flags", {}).get("writable", 0) == 0 and root.exists())
    if args.json:
        print(json.dumps(st, ensure_ascii=False, indent=1))
        return 0
    print(f"目标目录      : {root}{'' if root.exists() else '（不存在）'}")
    if root.exists():
        f = st["flags"]
        print(f"不可变标志    : {f['immutable']} 个路径已锁 / {f['writable']} 个可写")
    if not pol.get("immutable", True):
        print("当前状态      : ⚠️  保护降级（policy.immutable=false：只快照 / 审计，不上标志——跨机双向同步需要）")
    else:
        print(f"当前状态      : {'🔒 已守护（外部写入被拒）' if st['blocked'] else '⚠️  未完全锁定'}")
    if tok:
        left = int(float(tok.get("expires_at", 0)) - time.time())
        print(f"写入令牌      : {tok.get('as')} / 剩余 {max(left, 0)} 秒 / 理由：{tok.get('reason') or '（未填）'}")
    else:
        print("写入令牌      : 无")
    print(f"授权写入者    : {', '.join(pol['authorized'])}")
    print(f"最近快照      : {st['latest_snapshot'] or '（无）'}")
    print(f"审计日志      : {AUDIT_FILE}")
    return 0


def do_lock(root: Path, reason: str, who: str = "system") -> int:
    immutable = bool(policy().get("immutable", True))
    if not immutable:
        # 保护降级：只保快照与审计，不上标志（否则 Syncthing 等后台服务写不进来）
        ok, failed = set_flags(root, False)
        TOKEN_FILE.unlink(missing_ok=True)
        snap = snapshot(root, note=f"lock-no-immutable:{reason}")
        audit("lock_immutable_off", by=who, reason=reason, cleared=ok, failed=len(failed), snapshot=snap.name)
        return 0
    ok, failed = set_flags(root, True)
    TOKEN_FILE.unlink(missing_ok=True)
    snap = snapshot(root, note=f"lock:{reason}")
    audit("lock", by=who, reason=reason, paths=ok, failed=len(failed), snapshot=snap.name)
    return 0 if not failed else 1


def cmd_lock(args) -> int:
    root = target_path()
    if not root.exists():
        print(f"[ERR] 目标目录不存在：{root}", file=sys.stderr)
        return 4
    rc = do_lock(root, args.reason or "manual")
    st = flags_state(root)
    if not policy().get("immutable", True):
        print(f"ℹ️  保护降级中（policy.immutable=false）：未上标志，{st['writable']} 个路径可写；已记快照与审计")
        return rc
    print(f"🔒 已上锁：{st['immutable']} 个路径不可变")
    return rc


def cmd_unlock(args) -> int:
    root = target_path()
    if not root.exists():
        print(f"[ERR] 目标目录不存在：{root}", file=sys.stderr)
        return 4
    who = authorized_identity(args.ident)
    if who is None:
        pol = policy()
        print(
            "[REFUSED] 当前进程不是授权写入者，不能解锁 "
            f"{root}。\n授权名单：{', '.join(pol['authorized'])}\n"
            "（识别方式：pi 会话的 PI_* 环境变量 / cmux 的 CMUX_* 环境变量 / Ghostty 的 TERM_PROGRAM）",
            file=sys.stderr,
        )
        audit("unlock_refused", candidates=caller_identities(None))
        return 3
    pol = policy()
    ttl = int(args.ttl if args.ttl is not None else pol["ttl_default"])
    ttl = max(1, min(ttl, int(pol["ttl_max"])))
    snapshot(root, note=f"pre-unlock:{args.reason or ''}")
    ok, failed = set_flags(root, False)
    tok = {
        "as": who,
        "reason": args.reason or "",
        "created_at": time.time(),
        "expires_at": time.time() + ttl,
        "pid": os.getpid(),
        "ttl": ttl,
    }
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    TOKEN_FILE.write_text(json.dumps(tok, ensure_ascii=False, indent=1), encoding="utf-8")
    audit("unlock", by=who, reason=tok["reason"], ttl=ttl, failed=len(failed))
    left = int(tok["expires_at"] - time.time())
    print(f"🔓 已解锁 {ttl} 秒（{who}），到期自动上锁；立即上锁：guard.py lock")
    print(f"   剩余约 {left} 秒；目标：{root}")
    return 0


def cmd_check(args) -> int:
    """LaunchAgent 入口：策略巡检，返回 0 表示无需人工介入。"""
    root = target_path()
    if not root.exists():
        audit("check_missing_target", target=str(root))
        return 4
    if not policy().get("immutable", True):
        # 保护降级（immutable=false）：不巡检、不上锁；若残留标志就清掉，保证后台服务可写
        st = flags_state(root)
        if st["immutable"] > 0:
            set_flags(root, False)
            audit("immutable_off_cleared_stale_flags", paths=st["immutable"])
            print("ℹ️  保护降级中：已清掉残留的不可变标志")
        return 0
    tok = read_token()
    st = flags_state(root)

    # 1) 有有效 token：允许处于解锁状态，但若到达 TTL 之后的第一次巡检就 re-lock
    if token_valid(tok):
        if st["writable"] == 0:
            # token 有效但标志仍全在——说明 unlock 之后又被人重新上锁，正常
            pass
        return 0

    # 2) token 过期或不存在
    if tok and not token_valid(tok):
        do_lock(root, f"token expired ({tok.get('as')})", who="system")
        audit("auto_relock", cause="ttl_expired", by=tok.get("as"))
        print("⏱  token 到期，已自动上锁")
        return 0

    if st["writable"] > 0:
        # 无 token 却有可写路径 = 有人绕过 guard.py 直接摘了标志
        do_lock(root, "flags cleared without token", who="system")
        audit("unauthorized_unlock_detected", writable=st["writable"])
        notify("检测到未授权摘除不可变标志，已自动重新上锁")
        print("🚨 检测到未授权解锁，已重新上锁")
        return 0

    return 0


def cmd_snapshot(args) -> int:
    root = target_path()
    dest = snapshot(root, note="manual")
    print(f"✅ 快照：{dest}")
    return 0


def cmd_restore(args) -> int:
    root = target_path()
    snaps = sorted([p for p in SNAPSHOT_DIR.glob("*") if p.is_dir()])
    if args.list or not args.src:
        if not snaps:
            print("（无快照）")
        for s in snaps:
            man = s / "manifest.json"
            n = len(json.loads(man.read_text(encoding="utf-8"))) if man.exists() else "?"
            print(f"{s.name:24s} 条目 {n}")
        if not args.list and not args.src:
            print("\n用法：guard.py restore --from <快照名>")
        return 0
    src = SNAPSHOT_DIR / args.src
    if not (src / "tree").exists():
        print(f"[ERR] 快照不存在或无内容：{src}", file=sys.stderr)
        return 2
    set_flags(root, False)
    for child in root.iterdir():
        if os.path.isdir(child) and not os.path.islink(child):
            shutil.rmtree(child, ignore_errors=True)
        else:
            child.unlink(missing_ok=True)
    for child in (src / "tree").iterdir():
        dst = root / child.name
        if child.is_dir() and not child.is_symlink():
            shutil.copytree(child, dst, symlinks=True)
        else:
            shutil.copy2(child, dst, follow_symlinks=False)
    ok, failed = set_flags(root, True)
    TOKEN_FILE.unlink(missing_ok=True)
    audit("restore", snapshot=src.name, by=authorized_identity(args.ident) or "unknown", failed=len(failed))
    print(f"✅ 已回滚到快照 {src.name}，并重新上锁（{ok} 个路径）")
    return 0


def cmd_audit(args) -> int:
    if not AUDIT_FILE.exists():
        print("（无审计记录）")
        return 0
    lines = AUDIT_FILE.read_text(encoding="utf-8").splitlines()
    for line in lines[-int(args.tail) :]:
        print(line)
    return 0


# ---------------------------------------------------------------- 入口


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(prog="guard.py", description="守护 ~/.agents/ 目录")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("status", help="查看状态")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_status)

    p = sub.add_parser("target", help="打印守护目标目录")
    p.set_defaults(func=lambda _a: (print(target_path()) or 0))

    p = sub.add_parser("lock", help="立即上锁")
    p.add_argument("--reason")
    p.set_defaults(func=cmd_lock)

    p = sub.add_parser("unlock", help="临时解锁（须授权身份）")
    p.add_argument("--ttl", type=int)
    p.add_argument("--reason")
    p.add_argument("--as", dest="ident")
    p.set_defaults(func=cmd_unlock)

    p = sub.add_parser("check", help="守护巡检（LaunchAgent 用）")
    p.set_defaults(func=cmd_check)

    p = sub.add_parser("snapshot", help="记一次快照")
    p.set_defaults(func=cmd_snapshot)

    p = sub.add_parser("restore", help="回滚")
    p.add_argument("--list", action="store_true")
    p.add_argument("--from", dest="src")
    p.add_argument("--as", dest="ident")
    p.set_defaults(func=cmd_restore)

    p = sub.add_parser("audit", help="查看审计日志")
    p.add_argument("--tail", type=int, default=20)
    p.set_defaults(func=cmd_audit)

    args = ap.parse_args(argv)
    try:
        return args.func(args)
    except Exception:  # noqa: BLE001
        traceback.print_exc()
        audit("error", cmd=args.cmd, tb=traceback.format_exc()[-800:])
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
