# agents-dir-guard —— 守护 `~/.agents/`

`~/.agents/` 是**第三方 agent / 技能安装器**的落点（Tabbit 曾在这里装过 skill）。本守护的
目的：**只让授权写入者（cmux / ghostty / orca / pi）往里写，其它程序 / App / 进程一律被内核拒绝**，
并且每次改动都留审计与快照，可回滚。

## 机制（三层）

| 层 | 做什么 | 谁在跑 |
| --- | --- | --- |
| 预防 | 对 `~/.agents` 全树设 macOS 不可变标志 `uchg`：create / write / unlink / rename 全部 `EPERM`，**不需要 root、不看进程名** | `chflags`（内核） |
| 授权 | `unlock` 临时摘标志并写带 TTL 的 token，只有 `policy.json` 里登记的身份能解锁 | `guard.py unlock` |
| 巡检 | 每 60 秒检查：token 到期 → 自动上锁；无 token 却有人摘了标志 → 重新上锁 + 弹通知 + 记审计 | LaunchAgent |

每次 `lock` 记一次树快照（`state/agents-guard/snapshots/`，保留 5 份），`restore` 可回滚。

## 谁能写

`state/agents-guard/policy.json`：

```json
{ "target": "~/.agents", "authorized": ["cmux", "ghostty", "orca", "pi"], "ttl_default": 600, "ttl_max": 3600 }
```

身份靠环境变量识别（`guard.py` 内 `caller_identities`）：

- `pi` —— `PI_SESSION_ID` / `PI_CODING_AGENT=true`
- `cmux` —— `CMUX_BUNDLE_ID` / `CMUX_PANEL_ID`（注意：cmux 基于 libghostty，会同时带 `TERM_PROGRAM=ghostty`，所以先判 CMUX_*）
- `ghostty` —— `TERM_PROGRAM=ghostty`
- `orca` —— `ORCA_PANE_KEY` 存在或 `TERM_PROGRAM=orca`（Stably Orca 的终端面板会注入 `TERM_PROGRAM=Orca` 与 `ORCA_*` 变量）
- `system` —— 仅 LaunchAgent（`AGENTS_GUARD_DAEMON=1`）

**诚实声明局限**：身份来自环境变量，不是内核级进程认证。任何由 cmux / Ghostty 里敲出来的
命令、以及 pi 自己执行的命令，都继承这些变量，因此都被视为「你本人在操作」——这是有意为之
的设计（授权即用户驱动）。真正的威胁模型是**没人敲命令就自己往里写的过程**（GUI App 自带
安装器、后台服务、被拉起的脚本），它们没有这些变量，`unlock` 会被拒（退出码 3），写操作直接
`EPERM`。绕过办法只有自己 `chflags nouchg` 摘标志——那样守护会在 60 秒内重新上锁并记
`unauthorized_unlock_detected`。

## 日常用法

```bash
G="$HOME/.pi/agent/patch/agents-dir-guard/guard.py"

python3 "$G" status                    # 看状态：锁没锁、token 还有多久、授权名单
python3 "$G" unlock --ttl 600 --reason "装某 skill"   # 临时解锁 10 分钟（cmux/ghostty/pi 内执行才允许）
python3 "$G" lock                      # 立刻收回
python3 "$G" audit --tail 20           # 最近 20 条审计
python3 "$G" restore --list            # 快照列表
python3 "$G" restore --from 20261215-190000
```

pi 会自己写 `~/.agents` 时，`extensions/agents-dir-guard.ts` 在写入前自动开 120 秒窗口，
不需要手动 unlock。

## 跨机同步：2026-12-23 已撤（保护恢复）

曾试过让 `~/.agents` 随 macmini 双向同步（Syncthing `agents` folder，两机 `sendreceive`）。后台服务必须能写，
与 `uchg` 不相容，当时置过 `"immutable": false`。**当日后来改为：macmini 临时化（像 worktree，用前推、用完清），
同步已撤、`immutable` 已改回 `true`，两台机器的 `~/.agents` 重新上锁**。
今后要与 macmini 同步 `~/.agents`，不要再走常驻双向——要么单向推，要么用授权中继脚本搬运。

## 安装 / 卸载

```bash
./install.sh              # 写策略 + 装 LaunchAgent + 立即上锁
./install.sh --uninstall  # 移除 LaunchAgent（目录仍锁着，按提示可临时解锁）
```

## 可选：升级到 root 级

`uchg` 属主自己就能解，因此对「同一用户、蓄意 `chflags nouchg` 的进程」只做到「60 秒内被发现」。
要连这个也堵死，用系统级标志 `schg`（只有 root / 恢复模式能解）：

```bash
sudo chflags -R schg ~/.agents           # 上锁
sudo chflags -R noschg ~/.agents         # 解锁（每次授权写入都要 sudo）
```

代价：每次授权写入都要 `sudo`，`guard.py unlock` 不再够用。日常不建议——除非确认不再需要
cmux / Ghostty / pi 往里写。

> **退役（2026-12-26 用户定）：`~/.agents/` 已彻底解锁，不再上锁、不再有写入白名单。** 本目录的脚本与快照保留作回滚手段；`AGENTS.md` 对应规则已删除，沿革见 `docs/rules-history.md`。重装：`install.sh` + `policy.json` 的 `immutable` 改回 `true`。
