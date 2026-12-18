# write-permission-guard —— 只读项目守护

**目的**（2026-12-18 用户立）：`hyperliquid-research-trial`、`NewsScoreStudy` 两个项目
**不允许任何 agent 或程序改动**下面的文件；唯一例外是「经用户授权并加入白名单」的文件。

## 机制（三层）

| 层 | 做什么 | 谁在跑 |
| --- | --- | --- |
| 预防 | 对项目全树设 macOS 不可变标志 `uchg`：create / write / unlink / rename 全部 `EPERM`，**不看进程名、不需要 root** | `chflags -R`（内核） |
| 授权 | `unlock --project X --ttl 600 --reason "…"` 临时摘标志并写带 TTL 的 token；只有 `config.json` 里 `authorized` 列出的身份能解 | `guard.py unlock` |
| 巡检 | LaunchAgent 每 60 秒跑 `check`：token 到期自动上锁；**无 token 却有人摘了标志 ⇒ 重新上锁 + 桌面通知 + 审计** | `com.carboncmdr.write-permission-guard` |

pi 端另有 `~/.pi/agent/extensions/write-permission-guard.ts`：把 `write` / `edit` 的目标路径、
以及与这两个项目相关的 `bash` 写命令**在执行前**拦下，直接给出「找用户授权」的提示，
不必等它撞 `EPERM` 再猜。

## 配置与白名单

`~/.pi/agent/state/write-permission/config.json`：

```json
{
  "projects": [
    { "name": "hyperliquid-research-trial", "path": "~/Developer/hyperliquid-research-trial", "whitelist": [] },
    { "name": "NewsScoreStudy", "path": "~/Developer/NewsScoreStudy", "whitelist": [] }
  ],
  "authorized": ["cmux", "ghostty", "pi"],
  "ttl_default": 600,
  "ttl_max": 3600
}
```

白名单写**相对项目根的路径**，支持 `*` 通配（如 `docs/*.md`）。白名单文件在「已锁定」状态下
仍可写；白名单之外的路径一律锁死。新增文件也要先允许写（目录锁着，新建需要 unlock）。

## 常用命令

```bash
G="$HOME/.pi/agent/patch/write-permission-guard/guard.py"

python3 "$G" status                                  # 每个项目：锁定条目数 / 白名单 / token 剩余
python3 "$G" whitelist add NewsScoreStudy docs/a.md  # 用户授权：这个文件可写
python3 "$G" whitelist remove NewsScoreStudy docs/a.md
python3 "$G" whitelist list
python3 "$G" unlock --project NewsScoreStudy --ttl 600 --reason "改一段文案"   # 整项目临时可写
python3 "$G" lock [--project X]                      # 立刻收回（并清 token）
python3 "$G" check                                   # 手工巡检一次（LaunchAgent 每分钟跑它）
python3 "$G" audit --tail 20                         # 审计
```

`unlock` 需要操作者身份在 `authorized` 里（由环境变量识别：`pi` / `cmux` / `ghostty`；
LaunchAgent 为 `system`）。**由 GUI App、后台服务、脚本自己去 unlock 会被拒绝**（退出码 3），
写操作则直接 `EPERM`。

## 安装 / 卸载

```bash
cd ~/.pi/agent/patch/write-permission-guard
./install.sh              # 写配置（已有则保留）+ 装 LaunchAgent + 立即上锁
./install.sh --uninstall  # 卸载 LaunchAgent（目录仍保持锁定，需要手动 unlock 才能改）
```

## 注意

- 锁定包含 `.git`：这两个仓库里任何 git 写操作（add / commit / checkout / merge …）都会失败，
  这是刻意的；需要时用 `unlock` 开窗口。
- 只保护这两个**主目录**；同名的其它 worktree 目录（如 `~/Developer/hyperliquid-research-trial-*`）
  不在保护范围内——要一起保护就把它们加进 `config.json` 的 `projects`。
- 恢复办法：`unlock` 后用 git 历史回滚（两个仓库都有完整 git 历史，本守护不做快照）。
