#!/usr/bin/env python3
"""Orca 设置备份 / 恢复（2026-12-26 用户要求把 Orca 配置纳入基础设施备份）。

Orca 没有独立的设置文件：用户设置是 `profile-state.db` 里 `profile_state_documents`
表 domain='settings' 的一行 JSON（另有一行 'ui' 是界面布局偏好）。

用法：
  sync.py export [--out <path>]   把 domain='settings' 的 JSON 落成文件（默认 agents-infra/apps/orca/settings.json）
  sync.py check  [--out <path>]   比对库里的 payload 与镜像文件是否一致（退出码 0=一致 1=有差异）
  sync.py apply  <path>           把文件写回 Orca 库（**先退出 Orca**；写前自动备一份 .bak）
  sync.py watch                   版本巡检：Orca 版本变化就记一条历史 + 存一份该版本的设置快照
                                  （LaunchAgent 每 10 分钟跑；状态在 ~/.pi/agent/state/orca-config/）

导出格式（2026-12-26 起带版本信息）：
  { "_meta": { "orcaVersion": "1.4.321", "exportedAt": "2026-12-26T..." }, "settings": { ...312 键... } }
  恢复时按 _meta.orcaVersion 对齐 Orca 版本再 apply；check 只比 settings 部分。

注意：只备份 settings，不备份 orca-e2ee-keypair.json / orca-devices.json / 账号 token 这类凭证。
"""
from __future__ import annotations
import json, os, shutil, sqlite3, sys, time
from pathlib import Path

HOME = Path.home()
DB = HOME / "Library/Application Support/orca/profiles/local-default/profile-state.db"
DEFAULT_OUT = HOME / "Developer/agents-infra/apps/orca/settings.json"


def db_path() -> Path:
    if not DB.exists():
        sys.exit(f"[ERR] 找不到 Orca 设置库：{DB}（Orca 未安装或用的是别的 profile？）")
    return DB


def orca_version() -> str:
    """本机实际在用的 Orca 版本：优先取运行中的 runtime 版本（orca status --json 的 appVersion），
    其次 /Applications/Orca.app 的 Info.plist，再回退 `orca --version`。"""
    try:
        import subprocess
        out = subprocess.run(["orca", "status", "--json"], capture_output=True, text=True, timeout=15).stdout
        v = (json.loads(out).get("result") or {}).get("appVersion")
        if v:
            return str(v)
    except Exception:
        pass
    try:
        import plistlib
        with open("/Applications/Orca.app/Contents/Info.plist", "rb") as f:
            v = plistlib.load(f).get("CFBundleShortVersionString")
            if v:
                return str(v)
    except Exception:
        pass
    try:
        import subprocess
        out = subprocess.run(["orca", "--version"], capture_output=True, text=True, timeout=10).stdout.strip()
        return out.splitlines()[-1] if out else "unknown"
    except Exception:
        return "unknown"


def read_payload() -> dict:
    con = sqlite3.connect(f"file:{db_path()}?mode=ro", uri=True)
    try:
        row = con.execute("select payload from profile_state_documents where domain='settings'").fetchone()
    finally:
        con.close()
    if not row:
        sys.exit("[ERR] 库里没有 domain='settings' 的记录")
    return json.loads(row[0])


def write_payload(payload: dict) -> None:
    text = json.dumps(payload, ensure_ascii=False, indent=1, sort_keys=False)
    bak = db_path().with_suffix(f".db.bak-{time.strftime('%Y%m%d-%H%M%S')}")
    shutil.copy2(db_path(), bak)
    con = sqlite3.connect(db_path())
    try:
        con.execute(
            "update profile_state_documents set payload=?, revision=revision+1, updated_at=? where domain='settings'",
            (text, int(time.time() * 1000)),
        )
        con.commit()
    finally:
        con.close()
    print(f"[OK] 已写回 {db_path()}（备份：{bak.name}）——请重启 Orca 让设置生效")


def main() -> int:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd = sys.argv[1]
    out = DEFAULT_OUT
    if "--out" in sys.argv:
        out = Path(sys.argv[sys.argv.index("--out") + 1])
    if cmd == "export":
        payload = read_payload()
        out.parent.mkdir(parents=True, exist_ok=True)
        doc = {
            "_meta": {
                "orcaVersion": orca_version(),
                "exportedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
                "dbSchema": "profile_state_documents/domain=settings",
            },
            "settings": payload,
        }
        out.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"[OK] 导出 {len(json.dumps(payload))} 字节（Orca {doc['_meta']['orcaVersion']}）→ {out}")
        return 0
    if cmd == "check":
        if not out.exists():
            print(f"[NEED] 镜像不存在：{out}")
            return 1
        cur = json.dumps(read_payload(), ensure_ascii=False, sort_keys=True)
        doc = json.loads(out.read_text(encoding="utf-8"))
        mirp = doc.get("settings", doc) if isinstance(doc, dict) else doc
        mir = json.dumps(mirp, ensure_ascii=False, sort_keys=True)
        ver = (doc.get("_meta", {}) or {}).get("orcaVersion", "未知") if isinstance(doc, dict) else "未知"
        if cur == mir:
            print(f"[OK] 一致（镜像记录的 Orca 版本：{ver}；当前安装：{orca_version()}）")
            return 0
        print("[NEED] 库里的设置与镜像不一致（跑 export 更新）")
        return 1
    if cmd == "watch":
        state = HOME / ".pi/agent/state/orca-config"
        state.mkdir(parents=True, exist_ok=True)
        hist = state / "versions.jsonl"
        cur = orca_version()
        last = ""
        if hist.exists():
            for line in reversed(hist.read_text(encoding="utf-8").splitlines()):
                try:
                    last = json.loads(line).get("orcaVersion", "")
                except Exception:
                    continue
                break
        if last == cur:
            return 0
        payload = read_payload()
        snap = state / f"settings-{cur}.json"
        snap.write_text(
            json.dumps({"_meta": {"orcaVersion": cur, "exportedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z")}, "settings": payload},
                       ensure_ascii=False, indent=1) + "\n",
            encoding="utf-8",
        )
        with hist.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"orcaVersion": cur, "at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
                                "previous": last or None, "snapshot": snap.name}, ensure_ascii=False) + "\n")
        # 同步更新 agents-infra 里的镜像（仓库里有无由 publish/commit 决定，这里只落文件）
        mirror = DEFAULT_OUT
        mirror.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(snap, mirror)
        print(f"[OK] Orca 版本 {last or '（首次）'} → {cur}：已记历史 + 快照 {snap.name}，镜像已更新（待提交）")
        return 0
    if cmd == "apply":
        target = Path(sys.argv[2]) if len(sys.argv) > 2 else out
        doc = json.loads(target.read_text(encoding="utf-8"))
        if isinstance(doc, dict) and "settings" in doc:
            ver = (doc.get("_meta") or {}).get("orcaVersion")
            cur = orca_version()
            if ver and ver != cur:
                print(f"[WARN] 镜像记录的 Orca 版本是 {ver}，本机装的是 {cur}——跨版本恢复可能被忽略未知键，先确认再继续")
            doc = doc["settings"]
        write_payload(doc)
        return 0
    sys.exit(f"未知子命令：{cmd}")


if __name__ == "__main__":
    raise SystemExit(main())
