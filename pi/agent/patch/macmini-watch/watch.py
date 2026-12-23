#!/usr/bin/env python3
"""macmini-watch —— 监测 macmini 开机 / 关机（或不可达）状态，变化时推飞书通知。

做法（纯标准库）：
  * 本机 LaunchAgent 每 60 秒探测一次：TCP 连 macmini 的 22 端口
    （Tailscale IP 100.109.98.106 与局域网 IP 192.168.1.103 任一成功即算在线）；
  * 连续 FAIL_THRESHOLD 次失败 → 判定「关机或不可达」，发通知（飞书优先，桌面通知兜底）；
  * 恢复在线 → 再发一条恢复通知（含离线时长、uptime、本次重启方式线索）；
  * 状态落盘 ~/.pi/agent/state/macmini-watch.json，关机期间不重复轰炸。

用法：
  watch.py            # 跑一次检查（LaunchAgent 入口）
  watch.py check      # 同上
  watch.py status     # 看当前状态（只读）
  watch.py test       # 发一条测试通知，验证推送链路
  watch.py log [-n]   # 最近日志

边界：本机（MacBook）睡眠时不探测，醒来后继续——长时间睡眠期间 macmini 若已关机，
会在唤醒后约 1 分钟补报，通知里写明「最后可达时间」。
"""

from __future__ import annotations

import importlib.util
import json
import os
import socket
import subprocess
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

HOME = Path.home()
STATE_DIR = HOME / ".pi/agent/state"
STATE_FILE = Path(os.environ.get("MACMINI_WATCH_STATE", str(STATE_DIR / "macmini-watch.json")))
LOG_FILE = Path(os.environ.get("MACMINI_WATCH_LOG", str(STATE_DIR / "macmini-watch.log")))
CONFIG_FILE = Path(__file__).resolve().parent / "config.json"
GHOSTTY_WATCH = HOME / ".pi/agent/patch/ghostty-watch/watch.py"
SSH_HOST = "mac-mini"

# 默认探测目标（host, port）：任一 TCP 可连即算在线
DEFAULT_TARGETS = [
    ["100.109.98.106", 22],   # Tailscale IP
    ["192.168.1.103", 22],    # 局域网 IP（同网时可用）
]
DEFAULT_CONFIG = {
    "targets": DEFAULT_TARGETS,
    "connect_timeout": 4,
    "fail_threshold": 2,       # 连续失败次数（每 60 秒一次 → 约 1 分钟确认）
    "gap_fast": 300,           # 距上次检查超过这么多秒（本机睡过）→ 首次失败即按差一次确认算
    "renotify_hours": 0,       # 关机期间重复提醒间隔（小时），0 = 不重复
}
MAX_LOG_BYTES = 512 * 1024


# ---------- 基础工具 ----------

def now() -> datetime:
    return datetime.now()


def ts(dt: datetime | None = None) -> str:
    return (dt or now()).strftime("%Y-%m-%d %H:%M:%S")


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def save_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def log(line: str) -> None:
    line = f"[{ts()}] {line}"
    try:
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        if LOG_FILE.exists() and LOG_FILE.stat().st_size > MAX_LOG_BYTES:
            LOG_FILE.write_text(LOG_FILE.read_text(encoding="utf-8", errors="replace")[-MAX_LOG_BYTES // 2:], encoding="utf-8")
        with LOG_FILE.open("a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def load_config() -> dict:
    cfg = dict(DEFAULT_CONFIG)
    user = load_json(CONFIG_FILE, {})
    if isinstance(user, dict):
        cfg.update(user)
    return cfg


def human_dur(seconds: float) -> str:
    seconds = max(0, int(seconds))
    d, rem = divmod(seconds, 86400)
    h, rem = divmod(rem, 3600)
    m, s = divmod(rem, 60)
    parts = []
    if d:
        parts.append(f"{d} 天")
    if h:
        parts.append(f"{h} 小时")
    if m:
        parts.append(f"{m} 分钟")
    if not parts:
        parts.append(f"{s} 秒")
    return " ".join(parts)


def parse_ts(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.strptime(s, "%Y-%m-%d %H:%M:%S")
    except Exception:
        return None


# ---------- 探测 ----------

def probe(cfg: dict) -> tuple[bool, str]:
    """任一目标 TCP 可连即在线。返回 (online, detail)。"""
    timeout = float(cfg.get("connect_timeout", 4))
    tried = []
    for host, port in cfg.get("targets") or DEFAULT_TARGETS:
        try:
            with socket.create_connection((str(host), int(port)), timeout=timeout):
                return True, f"{host}:{port} 可连"
        except Exception as e:
            tried.append(f"{host}:{port} {type(e).__name__}")
    return False, "；".join(tried) or "无探测目标"


def ssh_run(remote_cmd: str, timeout: float = 12.0) -> str:
    try:
        r = subprocess.run(
            ["ssh", "-o", "ConnectTimeout=6", "-o", "BatchMode=yes", SSH_HOST, remote_cmd],
            capture_output=True, text=True, timeout=timeout,
        )
        return (r.stdout or "").strip()
    except Exception:
        return ""


def boot_diagnosis() -> str:
    """尽量取本次开机的线索：uptime、是否正常关机、有无 panic 报告。失败返回空串。"""
    out = ssh_run(
        "uptime | sed 's/^ *//'; "
        "echo '---last'; last reboot 2>/dev/null | head -1; last shutdown 2>/dev/null | head -1; "
        "echo '---panic'; ls -t /Library/Logs/DiagnosticReports/*.panic 2>/dev/null | head -2"
    )
    if not out:
        return ""
    lines = [l.strip() for l in out.splitlines() if l.strip()]
    info = {}
    cur = "uptime"
    info["uptime"] = []
    info["reboot"] = []
    info["shutdown"] = []
    info["panic"] = []
    for l in lines:
        if l == "---last":
            cur = "reboot"
            continue
        if l == "---panic":
            cur = "panic"
            continue
        if cur == "reboot" and l.startswith("shutdown time"):
            info["shutdown"].append(l)
            cur = "shutdown"
            continue
        info[cur].append(l)
    parts = []
    if info["uptime"]:
        up = info["uptime"][0]
        if " up " in up:
            parts.append("已开机 " + up.split(" up ", 1)[1].split(",", 2)[0].strip())
    if info["reboot"]:
        parts.append("最近开机 " + info["reboot"][0].replace("reboot time", "").strip())
    if info["shutdown"]:
        parts.append("有正常关机记录（" + info["shutdown"][0].replace("shutdown time", "").strip() + "）")
    elif info["reboot"]:
        parts.append("无正常关机记录（硬断电 / panic / 强关）")
    if info["panic"]:
        parts.append("panic 报告 " + Path(info["panic"][0]).name)
    return "；".join(parts)


# ---------- 通知 ----------

def notify(title: str, body: str) -> str:
    """复用 ghostty-watch 的通知链（飞书 → terminal-notifier → 桌面通知），失败兜底 osascript。"""
    if GHOSTTY_WATCH.exists():
        try:
            spec = importlib.util.spec_from_file_location("ghostty_watch_for_notify", GHOSTTY_WATCH)
            mod = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
            spec.loader.exec_module(mod)  # type: ignore[union-attr]
            how = mod.notify(title, body)
            if how:
                return f"ghostty-watch: {how}"
        except Exception as exc:
            log(f"复用 ghostty-watch 通知失败：{exc}")
    one_line = " ".join(body.split())
    script = (
        'display notification ' + json.dumps(one_line, ensure_ascii=False)
        + ' with title ' + json.dumps(title, ensure_ascii=False)
    )
    env = dict(os.environ)
    env.setdefault("__CFBundleIdentifier", "com.xhqing.cmux")
    try:
        subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=10, env=env)
        return "桌面通知兜底"
    except Exception as exc:
        return f"通知全部失败：{exc}"


# ---------- 状态机 ----------

def do_check() -> dict:
    cfg = load_config()
    st = load_json(STATE_FILE, {})
    t = now()
    prev_state = st.get("state") or "unknown"
    last_check = parse_ts(st.get("last_check"))
    gap = (t - last_check).total_seconds() if last_check else None

    online, detail = probe(cfg)

    if online:
        was_down = prev_state == "down"
        last_ok = st.get("last_ok")
        new_st = {
            "state": "up",
            "fail_count": 0,
            "last_check": ts(t),
            "last_ok": ts(t),
            "last_detail": detail,
            "down_since": None,
        }
        if was_down:
            since = parse_ts(st.get("first_fail") or st.get("down_since")) or last_check
            dur = human_dur((t - since).total_seconds()) if since else "未知时长"
            diag = boot_diagnosis()
            body = [
                f"macmini 已恢复在线（探测 {detail}）。",
                f"检测到离线时段：约 {dur}（最早失败 {ts(since) if since else '未知'}，最后可达 {last_ok or '未知'}）。",
            ]
            if diag:
                body.append(f"本次开机线索：{diag}。")
            body.append("若确认是自动关机：缺正常关机记录多为硬断电 / panic，可查 panic 报告。")
            how = notify("macmini 已恢复在线", "\n".join(body))
            log(f"状态变化：down → up（离线约 {dur}，{detail}）；通知：{how}")
            new_st["last_notify"] = ts(t)
        else:
            log(f"在线（{detail}）" + ("" if prev_state == "up" else f"（首次确认，原状态 {prev_state}）"))
        new_st["first_fail"] = None
        save_json(STATE_FILE, new_st)
        return new_st

    # ---- 探测失败 ----
    fail_count = int(st.get("fail_count") or 0) + 1
    if gap is not None and gap > float(cfg.get("gap_fast", 300)) and fail_count < int(cfg.get("fail_threshold", 2)):
        # 本机睡了一段时间刚醒：Wi-Fi 可能还没恢复，不直接报，但也别当第一下失败
        fail_count = max(fail_count, int(cfg.get("fail_threshold", 2)) - 1)

    new_st = dict(st)
    new_st.update({
        "state": prev_state,
        "fail_count": fail_count,
        "last_check": ts(t),
        "last_detail": detail,
    })
    if prev_state != "down":
        new_st["first_fail"] = st.get("first_fail") or ts(t)

    threshold = int(cfg.get("fail_threshold", 2))
    renotify = float(cfg.get("renotify_hours", 0)) * 3600

    if fail_count >= threshold and prev_state != "down":
        # 首次判定关机 / 不可达
        last_ok = st.get("last_ok")
        since = parse_ts(new_st.get("first_fail"))
        body = [
            f"连续 {fail_count} 次探测 macmini 无响应（{detail}）。",
            f"最后可达：{last_ok or '未知'}" + (f"（距首次失败约 {human_dur((t - since).total_seconds())}）" if since else ""),
            "状态：疑似已关机（或 Tailscale / 网络断了，可先在手机上看看 Tailscale 里 macmini 是否离线）。",
        ]
        how = notify("macmini 疑似已关机", "\n".join(body))
        new_st["state"] = "down"
        new_st["down_since"] = new_st.get("first_fail") or ts(t)
        new_st["last_notify"] = ts(t)
        log(f"状态变化：{prev_state} → down（连续失败 {fail_count} 次，{detail}，最后可达 {last_ok}）；通知：{how}")
    elif prev_state == "down" and renotify > 0:
        last_notify = parse_ts(st.get("last_notify"))
        if not last_notify or (t - last_notify).total_seconds() >= renotify:
            last_ok = st.get("last_ok")
            how = notify(
                "macmini 仍不可达",
                f"macmini 仍无响应（连续 {fail_count} 次失败，最后可达 {last_ok or '未知'}）。",
            )
            new_st["last_notify"] = ts(t)
            log(f"关机中，重复提醒（连续失败 {fail_count} 次）；通知：{how}")
        else:
            log(f"仍不可达（连续失败 {fail_count} 次，{detail}），不重复通知")
    else:
        log(f"探测失败 {fail_count}/{threshold}（{detail}）")

    save_json(STATE_FILE, new_st)
    return new_st


# ---------- 命令 ----------

def cmd_status() -> None:
    st = load_json(STATE_FILE, {})
    if not st:
        print("尚无状态记录（watch.py 还未跑过）")
        return
    print(json.dumps(st, ensure_ascii=False, indent=2))


def cmd_test() -> None:
    how = notify("macmini-watch 测试", "这是一条测试通知：macmini 状态监测已就绪，状态变化时会这样提醒你。")
    print("通知结果：", how)


def cmd_log(n: int = 20) -> None:
    if not LOG_FILE.exists():
        print("（无日志）")
        return
    for line in LOG_FILE.read_text(encoding="utf-8", errors="replace").splitlines()[-n:]:
        print(line)


def main() -> None:
    args = sys.argv[1:]
    if not args or args[0] == "check":
        st = do_check()
        print(f"state={st.get('state')} fail_count={st.get('fail_count')} last_ok={st.get('last_ok')}")
    elif args[0] == "status":
        cmd_status()
    elif args[0] == "test":
        cmd_test()
    elif args[0] == "log":
        n = 20
        for i, a in enumerate(args):
            if a == "-n" and i + 1 < len(args):
                n = int(args[i + 1])
        cmd_log(n)
    else:
        print(__doc__)
        sys.exit(2)


if __name__ == "__main__":
    main()
