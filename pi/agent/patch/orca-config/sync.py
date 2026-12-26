#!/usr/bin/env python3
"""Orca 设置备份 / 恢复（2026-12-26 用户要求把 Orca 配置纳入基础设施备份）。

Orca 没有独立的设置文件：用户设置是 `profile-state.db` 里 `profile_state_documents`
表 domain='settings' 的一行 JSON（另有一行 'ui' 是界面布局偏好）。

用法：
  sync.py export [--out <path>]   把 domain='settings' 的 JSON 落成文件（默认 agents-infra/apps/orca/settings.json）
  sync.py check  [--out <path>]   比对库里的 payload 与镜像文件是否一致（退出码 0=一致 1=有差异）
  sync.py apply  <path>           把文件写回 Orca 库（**先退出 Orca**；写前自动备一份 .bak）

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
        out.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"[OK] 导出 {len(json.dumps(payload))} 字节 → {out}")
        return 0
    if cmd == "check":
        if not out.exists():
            print(f"[NEED] 镜像不存在：{out}")
            return 1
        cur = json.dumps(read_payload(), ensure_ascii=False, sort_keys=True)
        mir = json.dumps(json.loads(out.read_text(encoding="utf-8")), ensure_ascii=False, sort_keys=True)
        print("[OK] 一致" if cur == mir else "[NEED] 库里的设置与镜像不一致（跑 export 更新）")
        return 0 if cur == mir else 1
    if cmd == "apply":
        target = Path(sys.argv[2]) if len(sys.argv) > 2 else out
        write_payload(json.loads(target.read_text(encoding="utf-8")))
        return 0
    sys.exit(f"未知子命令：{cmd}")


if __name__ == "__main__":
    raise SystemExit(main())
