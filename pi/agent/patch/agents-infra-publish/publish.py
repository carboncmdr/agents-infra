#!/usr/bin/env python3
"""把全局 `~/.pi/agent` 单向发布到 agents-infra 开源仓库（单 pusher：默认只在本机 / MacBook 上跑）。

为什么需要
----------
`agents-infra`（沿革：CapabilityManagerAgent → 2026-11-05 更名 TeamToolkit → 2026-11-11 更名
 agents-infra）是团队通用能力的唯一开源出口。镜像内容是从全局
`~/.pi/agent` **确定性生成**的，所以只能有一个机器生成并推送——两台机器都推就会造出两个
提交、两个 PR，互相 rebase 纯属浪费；更麻烦的是全局目录里有若干「各机自维护」的配置，
两边同时生成可能把对端的本机配置推上公网。

它做什么（顺序固定）
--------------------
1. **等 Syncthing 收敛**：查本机 Syncthing 的 `pi-agent` 目录状态，不是 `idle` 就等；
   否则会把「只同步到一半的全局目录」发布出去（最坑的是 AGENTS.md 引用了还没到的 skill）。
2. **拒绝发布冲突副本**：发现 `*.sync-conflict-*` 直接退出（能力层本身需要人管）。
3. **单向 rsync** 六部分（含 `settings.json`）+ npm 清单到仓库 `pi/agent/`（排除本机产物与本机私有配置）。
4. **写 CHANGELOG**：自动生成本次变更的文件清单（生成物不靠手写，否则必飘）。
5. **提交 → 推分支 → 开 PR → `gh pr merge --auto`**（remote main 锁定，不直推）。
6. 合并完成后快进本地 main（异步，脚本只提示）。

用法
----
  publish.py            # 正常发布（无变化则直接退出）
  publish.py --check    # 只检查是否已一致，不写任何东西
  publish.py --dry-run  # 显示会同步哪些文件，不提交
  publish.py --dir <仓库路径>   # 指定 agents-infra 仓库位置

应急：本机（MacBook）不可达、且用户当轮明确要求确保 GitHub 同步时，在 macmini 上
      用 PI_PUBLISH_FROM_MACMINI=1 python3 ... publish.py；用完整局唯一 pusher 纪律。
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

HOME = Path.home()
GLOBAL = HOME / ".pi" / "agent"
REPO_DEFAULT = HOME / "Developer" / "agents-infra"
MIRROR_SUB = Path("pi") / "agent"

# 进镜像的部分（顺序固定，便于 diff 阅读）。settings.json 是单文件，不是目录；
# 它不含任何凭证（凭证在 auth.json，未进镜像），只是默认模型 / 外观 / 包清单等偏好设置。
PARTS = ["AGENTS.md", "settings.json", "skills", "docs", "patch", "extensions"]

# 镜像里允许存在、但不归 rsync 管的顶层条目：npm 清单（由本机 note_npm 维护 / 发布机不生成）
MIRROR_KEEP = {"npm"}

# 发布闸门用的「本机私有文件」特征：排除表（EXCLUDES）靠人工维护，新出现的私有文件
# 未必登记；镜像里一旦出现这些名字，一律按问题处理（2026-11-08 立，见 scan_mirror）。
PRIVATE_FILE_PATTERNS = [
    re.compile(r"(^|/)\.env(\.|$)"),
    re.compile(r"(^|/)[^/]*\.local\.(md|json|ya?ml|txt|csv)$"),
    re.compile(r"(^|/)(endpoints|credentials|secrets)\.json$"),
]

# 不进镜像：本机私有配置 + 本机产物 + 运行时目录
# 不进镜像：本机私有配置 + 本机产物 + 运行时目录。
# 另一条硬边界（2026-11-23）：**私有仓库的业务内容永远不进镜像**——镜像源只有 `~/.pi/agent`，
# 私有仓库（代码 / 数据 / 结论 / 客户 / 账户）不在源里；不要为了「自己人要用」把私有项目的东西
# 拷进全局目录（写进公网仓库就进了 git 历史，撤不回来）。
EXCLUDES = [
    # 运行时 / 架构相关
    "sessions/", "state/", "logs/", "tmp/", "intercom/", "npm/", "bin/",
    # 本机私有配置
    "trust.json", "mcp-project-approvals.json",
    "skills/anysearch/.env", "skills/anysearch/runtime.conf",
    "skills/backup/endpoints/",
    "patch/session-link/config.json", "patch/session-link/local-links.json",
    "patch/session-link/chain-registry.json",
    # skill-custom 的运行时目录（冲突暂存，恒为空；git 不跟踪空目录，同步过去只会造永久 diff）
    "patch/skill-custom/conflicts/",
    # 本机产物
    "*.log", "*.lock", "__pycache__/", "*.pyc", ".DS_Store", "*.sync-conflict-*",
]


def sh(cmd, cwd=None, check=True):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if check and r.returncode != 0:
        raise SystemExit(f"[ERR] {' '.join(cmd)}\n{r.stdout}\n{r.stderr}")
    return r


def is_macmini() -> bool:
    """macmini 上不发布：发布机是本机（用户 2026-11-16 决定，macmini 上的仓库已删除）。"""
    h = platform.node().lower()
    return "mac-mini" in h or "macmini" in h


def syncthing_key() -> tuple[str, str] | None:
    cfg = HOME / "Library" / "Application Support" / "Syncthing" / "config.xml"
    if not cfg.exists():
        return None
    try:
        tree = ET.parse(cfg)
    except ET.ParseError:
        return None
    gui = tree.getroot().find("gui")
    if gui is None:
        return None
    apikey = gui.findtext("apikey") or ""
    node = gui.find("address")
    addr = node.text if node is not None and node.text else "127.0.0.1:8384"
    return apikey, f"http://{addr}"


def wait_idle(timeout_s: int = 180) -> bool:
    """等 Syncthing 的 pi-agent 目录收敛到 idle。

    2026-12-23 起 macmini 改为临时化（不再常驻同步），`pi-agent` folder 已撤：
    查不到该 folder（404）就直接跳过收敛检查，不报 WARN。
    """
    info = syncthing_key()
    if not info:
        print("[INFO] 无 Syncthing 配置，跳过收敛检查")
        return True
    key, base = info
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            req = urllib.request.Request(f"{base}/rest/db/status?folder=pi-agent",
                                         headers={"X-API-Key": key})
            st = json.loads(urllib.request.urlopen(req, timeout=10).read())
        except urllib.error.HTTPError as e:  # noqa: PERF203
            if e.code == 404:
                print("[INFO] 没有 pi-agent 共享（按需推送模式），跳过收敛检查")
                return True
            print(f"[WARN] 查询 Syncthing 状态失败（{e}），跳过收敛检查")
            return True
        except Exception as e:  # noqa: BLE001
            print(f"[WARN] 查询 Syncthing 状态失败（{e}），跳过收敛检查")
            return True
        if st.get("state") == "idle" and not st.get("needTotalItems"):
            return True
        print(f"[WAIT] Syncthing 仍在同步（state={st.get('state')} 待传={st.get('needTotalItems')}）…")
        time.sleep(5)
    print("[ERR] 等待 Syncthing 收敛超时；稍后重跑（或先查 status.py）")
    return False


def find_conflicts() -> list[str]:
    hits = []
    for part in PARTS:
        root = GLOBAL / part
        if not root.exists():
            continue
        for p in root.rglob("*sync-conflict-*"):
            hits.append(str(p.relative_to(GLOBAL)))
    return hits


def sync_part(part: str, mirror: Path, dry: bool) -> None:
    src = GLOBAL / part
    dst = mirror / part
    if not src.exists():
        return
    excludes = []
    for pat in EXCLUDES:
        excludes += ["--exclude", pat]
    cmd = ["rsync", "-a", "-c", "--delete", *excludes, f"{src}", f"{dst.parent}/"]
    if dry:
        cmd.insert(1, "--dry-run")
        cmd.insert(1, "-v")
    sh(cmd)


def dry_run_diff(part: str, mirror: Path) -> list[str]:
    """rsync --dry-run 比对某一部分（不落盘），返回变更条目。"""
    src = GLOBAL / part
    dst = mirror / part
    if not src.exists():
        return []
    excludes = []
    for pat in EXCLUDES:
        excludes += ["--exclude", pat]
    cmd = ["rsync", "-a", "-c", "--delete", "--dry-run", "--itemize-changes",
           *excludes, f"{src}", f"{dst.parent}/"]
    out = sh(cmd, check=False).stdout
    keep = []
    for ln in out.splitlines():
        if not ln or ln.startswith("sending"):
            continue
        # itemize 格式（11 列）：YXcstpoguax。只有「时间」这一位不同（`.f..t` / `.d..t`）不算内容变更，
        # 否则每台机器 mtime 不同就会造出空提交；内容/大小变化是 `>f.st....` 这类，必须保留。
        if re.match(r"^[.>][fd]\.\.[t.]", ln):
            continue
        keep.append(ln)
    return keep


def prune_orphans(mirror: Path, dry: bool) -> list[str]:
    """删掉镜像里的「孤儿顶层条目」（已不属于 PARTS、也不在 MIRROR_KEEP 里）。

    为什么需要：rsync 只同步 PARTS 内部、负责不了「整个条目从清单里消失」的情况。
    2026-11-05 全局规则文件由 CLAUDE.md 改名为 AGENTS.md 时就碰上了：新文件能同步过去，
    旧文件却永远留在镜像里，读者会以为仍有两份规则。
    """
    removed = []
    for entry in sorted(mirror.iterdir()):
        if entry.name in PARTS or entry.name in MIRROR_KEEP:
            continue
        removed.append(entry.name)
        if dry:
            continue
        if entry.is_dir() and not entry.is_symlink():
            shutil.rmtree(entry)
        else:
            entry.unlink()
    return removed


def scan_mirror(mirror: Path) -> list[str]:
    """发布闸门：镜像落盘后、提交前做一次确定性扫描（2026-11-08 立）。

    为什么需要：发布链路原来是「rsync → 直接提交推送」，本机私有文件只靠 EXCLUDES
    这张手维护的排除表挡。表里漏登记一个 .env / 本机配置，就等于把密钥直接开源出去，
    而且全程没有任何检查会提醒。

    为什么 fail-closed：这是对外发布出口，"没扫成"不能当"扫干净"。gitleaks 未安装时
    拒绝发布（先 brew install gitleaks），而不是跳过后照常推。
    """
    problems: list[str] = []

    if shutil.which("gitleaks") is None:
        problems.append("gitleaks 未安装：发布闸门要求先装（brew install gitleaks）")
    else:
        cfg = HOME / ".gitleaks.toml"
        fd, report_name = tempfile.mkstemp(suffix=".json")
        os.close(fd)
        report = Path(report_name)
        try:
            cmd = ["gitleaks", "dir", str(mirror), "--no-banner",
                   "--report-format", "json", "--report-path", str(report)]
            if cfg.exists():
                cmd += ["--config", str(cfg)]
            subprocess.run(cmd, capture_output=True, text=True)
            try:
                hits = json.loads(report.read_text(encoding="utf-8") or "[]")
            except (json.JSONDecodeError, OSError, UnicodeDecodeError):
                hits = [{"RuleID": "report-unreadable", "File": str(report), "StartLine": 0}]
            for h in hits:
                rel = str(h.get("File", "")).replace(str(mirror) + "/", "")
                problems.append(
                    f"gitleaks 命中 {h.get('RuleID')} @ pi/agent/{rel}:{h.get('StartLine', '?')}"
                )
        finally:
            report.unlink(missing_ok=True)

    for path in mirror.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(mirror).as_posix()
        if any(pat.search(rel) for pat in PRIVATE_FILE_PATTERNS):
            problems.append(f"疑似本机私有文件（未在 EXCLUDES 登记）：pi/agent/{rel}")

    return problems


def note_npm() -> None:
    """npm 清单不由发布机生成。

    `~/.pi/agent/npm/` 是**架构相关**目录、不参与两机同步，所以清单必须在**装了包的那台机器**
    （发布机，即本机）上生成——不同机器装的包版本可能不同（2026-11-05 实测：macmini 上是
    pi-mcp-adapter 7.0.0、本机是 7.0.1），在别处生成会把版本号写回去。
    """
    print("[INFO] 跳过 npm 清单（该清单用 patch/npm-manifest/refresh.py 单独生成，见 README）")


def changed_files(repo: Path) -> list[str]:
    out = sh(["git", "-C", str(repo), "status", "--porcelain"], check=False).stdout
    files = []
    for line in out.splitlines():
        if len(line) > 3:
            files.append(line[3:].strip().strip('"'))
    return files


def append_changelog(repo: Path, files: list[str]) -> None:
    """在 CHANGELOG 当前日期节里插一条「镜像同步」记录（生成式，不手写）。"""
    cl = repo / "CHANGELOG.md"
    today = dt.date.today().isoformat()
    listing = "\n".join(f"  - `{f}`" for f in files[:40])
    if len(files) > 40:
        listing += f"\n  - ……（共 {len(files)} 个文件）"
    entry = (
        f"- **镜像同步（{today}）**：从全局 `~/.pi/agent` 单向发布。\n"
        f"  **为什么改**：全局能力层有改动，本仓库是它的开源镜像，必须保持一致。\n"
        f"  **改了什么**：{len(files)} 个文件——\n{listing}\n"
        f"  **回归风险**：无（只同步内容，不改本仓库自身逻辑）。\n"
    )
    if not cl.exists():
        cl.write_text(f"# CHANGELOG\n\n## {today}\n\n{entry}", encoding="utf-8")
        return
    text = cl.read_text(encoding="utf-8")
    heading = f"## {today}"
    if heading in text:
        idx = text.index(heading) + len(heading)
        nl = text.index("\n", idx) + 1
        text = text[:nl] + "\n" + entry + text[nl:]
    else:
        # 插在第一个 `## ` 之前（新日期在上）
        m = re.search(r"^## ", text, re.M)
        block = f"## {today}\n\n{entry}\n"
        text = (text[: m.start()] + block + text[m.start():]) if m else (text + "\n" + block)
    cl.write_text(text, encoding="utf-8")


def commit_and_pr(repo: Path, files: list[str], branch: str) -> None:
    sh(["git", "-C", str(repo), "checkout", "-q", "-b", branch])
    sh(["git", "-C", str(repo), "add", "-A"])
    msg = f"chore: sync global capability layer ({len(files)} files)"
    sh(["git", "-C", str(repo), "commit", "-q", "-m", msg])
    sh(["git", "-C", str(repo), "push", "-q", "-u", "origin", branch])
    title = f"chore: 镜像同步 {dt.date.today().isoformat()}（{len(files)} 个文件）"
    body = "从全局 `~/.pi/agent` 单向发布，由 `patch/agents-infra-publish/publish.py` 生成。\n\n" + \
           "\n".join(f"- `{f}`" for f in files[:40])
    out = sh(["gh", "pr", "create", "--title", title, "--body", body, "--base", "main",
              "--head", branch], cwd=repo, check=False)
    print(out.stdout.strip() or out.stderr.strip())
    sh(["gh", "pr", "merge", "--squash", "--auto", "--delete-branch"], cwd=repo, check=False)
    print("[DONE] 已开 PR 并设置自动合并（CI 通过后自动合入 main）")


def main() -> int:
    ap = argparse.ArgumentParser(description="发布全局能力层镜像到 agents-infra")
    ap.add_argument("--dir", default=str(REPO_DEFAULT), help="agents-infra 仓库路径")
    ap.add_argument("--check", action="store_true", help="只检查是否一致")
    ap.add_argument("--dry-run", action="store_true", help="演示同步内容，不提交")
    ap.add_argument("--allow-non-macmini", action="store_true",
                    help="（已废弃，保留兼容）发布机已改成本机")
    args = ap.parse_args()

    if is_macmini() and os.environ.get("PI_PUBLISH_FROM_MACMINI") != "1":
        print("[ERR] 不要在 macmini 上发布：默认发布机是本机（MacBook）。\n"
              "      本机不可达且用户明确要求应急同步时，命令前加 PI_PUBLISH_FROM_MACMINI=1；"
              "      此开关仅限当次，切勿常态化（两机同时发布会造重复 PR）。")
        return 2

    repo = Path(args.dir).expanduser()
    if not (repo / ".git").exists():
        print(f"[ERR] 找不到仓库：{repo}（本机应先 git clone github.com/carboncmdr/agents-infra）")
        return 2

    mirror = repo / MIRROR_SUB
    mirror.mkdir(parents=True, exist_ok=True)

    conflicts = find_conflicts()
    if conflicts and not args.check:
        print("[ERR] 全局能力层里有 Syncthing 冲突副本，先人工合并再发布：")
        for c in conflicts:
            print("  -", c)
        return 3

    if not args.check and not args.dry_run and not wait_idle():
        return 4

    sh(["git", "-C", str(repo), "fetch", "-q", "origin"])
    head_branch = sh(["git", "-C", str(repo), "rev-parse", "--abbrev-ref", "HEAD"]).stdout.strip()
    if head_branch != "main":
        # 上一轮发布留下的 chore/sync-* 分支是常态：工作区干净就自动切回 main
        dirty = sh(["git", "-C", str(repo), "status", "--porcelain"]).stdout.strip()
        if dirty:
            print(f"[ERR] 当前在 {head_branch} 且工作区不干净，先处理干净再发布")
            return 2
        sh(["git", "-C", str(repo), "checkout", "-q", "main"])
        print(f"[INFO] 已从 {head_branch} 切回 main")
    sh(["git", "-C", str(repo), "merge", "--ff-only", "-q", "origin/main"], check=False)

    if args.check:
        items: list[str] = []
        for part in PARTS:
            items += dry_run_diff(part, mirror)
        if items:
            print(f"[DIFF] 有 {len(items)} 处内容未同步（只读检查，未改动任何文件）：")
            for it in items[:60]:
                print("  ", it)
            return 1
        print("[OK] 全局与镜像内容一致")
        orphans = prune_orphans(mirror, dry=True)
        if orphans:
            print(f"[DIFF] 镜像里有 {len(orphans)} 个孤儿条目待清理：{'、'.join(orphans)}")
            return 1
        dirty = changed_files(repo)
        if dirty:
            print(f"[NOTE] 仓库工作区另有 {len(dirty)} 处改动（非镜像内容，未纳入比对）")
        return 0

    if args.dry_run:
        # dry 模式下 rsync 不落盘，git 看不到任何改动——必须用 rsync 自己的 dry-run 比对
        # 来统计变更（2026-11-08 修：原先用 changed_files() 统计，永远报 0 个文件，误导使用者）
        items: list[str] = []
        for part in PARTS:
            items += dry_run_diff(part, mirror)
        orphans = prune_orphans(mirror, dry=True)
        if orphans:
            print(f"[PRUNE] 将清理镜像孤儿条目：{'、'.join(orphans)}")
        print(f"[DRY] 将变更 {len(items)} 个文件：")
        for it in items[:60]:
            print("  ", it)
        return 0

    for part in PARTS:
        sync_part(part, mirror, False)
    orphans = prune_orphans(mirror, dry=False)
    if orphans:
        print(f"[PRUNE] 清理镜像孤儿条目：{'、'.join(orphans)}")
    note_npm()

    # 发布前闸门（2026-11-08 立）：镜像里发现密钥或未登记的本机私有文件，直接拒绝发布。
    problems = scan_mirror(mirror)
    if problems:
        print("[ERR] 发布闸门未通过，已拒绝提交：")
        for p in problems[:40]:
            print("  -", p)
        if len(problems) > 40:
            print(f"  ……（共 {len(problems)} 条）")
        print("  处理：把对应内容从全局 ~/.pi/agent 移除，或在 EXCLUDES 里登记本机私有文件；"
              "确认可公开的再重新发布。")
        return 5

    files = changed_files(repo)
    if not files:
        print("[OK] 全局与镜像已一致，无需发布")
        return 0

    append_changelog(repo, files)
    branch = "chore/sync-" + dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    commit_and_pr(repo, files, branch)
    return 0


if __name__ == "__main__":
    sys.exit(main())
