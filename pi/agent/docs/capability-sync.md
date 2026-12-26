# 全局通用能力的开源出口：agents-infra（2026-11-05 起单 pusher；2026-11-11 更名）

> 本文件由全局 `~/.pi/agent/AGENTS.md`「团队结构参考」指针节指向。**何时读**：维护全局 `~/.pi/agent/`
> 的通用能力（skills / AGENTS.md / docs / patch / pi 扩展）时、装 / 删 / 升级 pi 第三方包后刷新清单时、
> 需要发布 / 排查镜像分叉时。

## 一、它是什么、归谁

`agents-infra`（2026-11-11 定现名；本项目的沿革是 `CapabilityManagerAgent` → 2026-11-05 降级更名 `TeamToolkit` → 2026-11-11 更名 `agents-infra`，原因是「TeamToolkit」读起来像某个 agent 的专属工具箱、看不出它是全队共用的基础设施）是**智能体团队通用能力底座的唯一开源出口**。
它已经从「Agent 项目」降级为**普通项目**，归 **Kit**（assistant）负责；原来的 Prometheus
会话不再维护它，发布动作由脚本完成。

- 仓库：`github.com/carboncmdr/agents-infra`（旧地址 `TeamToolkit` / `CapabilityManagerAgent` 由 GitHub 自动重定向）
- 权威源：全局 `~/.pi/agent/`（两机之间用 Syncthing 双向同步，逐字节一致）
- 镜像位置：仓库里的 `pi/agent/`，路径与全局一一对应
- 另一半是 `apps/`：承载 agent 会话的终端 App（ghostty、cmux）配置的**镜像**，以及 `install.sh` / `publish.sh` / `check.sh` 三个脚本
  （2026-11-16 从原 `dotfiles` 仓库迁入，理由：这两个终端是 agent 的运行载体，终端配错所有 agent 一起错；同日改为镜像制）
- `apps/` 的**权威源是家目录里生效的文件**（`~/.config/ghostty/config`、`~/.config/cmux/*`）：不建软链，
  改完配置在本机跑 `apps/publish.sh` 收进镜像；换新机器用 `apps/install.sh` 反向部署
- 两半都**不在仓库里直接改**：`pi/agent/` 改全局源、`apps/` 改生效文件，镜像各由发布动作生成

## 二、为什么是「单 pusher」

镜像内容是**从全局确定性生成**的。如果两台机器都能生成并推送，同一份内容会造出两个提交、两个 PR，
互相 rebase，纯属浪费；更糟的是 macbook 与 macmini 的 `~/.pi/agent` 有若干「各机自维护」的配置，
两边同时生成还可能把对端的本机配置推上公网。

所以约定：**`pi/agent/` 的镜像只由本机（MacBook）生成并推送**。

- 本机：`~/Developer/agents-infra`——唯一的 clone、唯一的 pusher，`pi/agent/` 与 `apps/` 都从这里发
- macmini：**不持有这个仓库**（2026-11-16 用户决定：agents-infra 只在本机同步与 PR，macmini 上的副本已删除）；
  脚本在 macmini 上跑会被 hostname 校验直接拒绝
- 需要在新机器上重建发布能力：本机 `git clone` + 配好 `gh` 认证即可，脚本不需要改

## 三、发不发布、怎么发

**本镜像就是全局能力层改动的唯一兜底（2026-12-04 用户改规）**：`~/.pi/agent` 不再要求飞书云端快照——改完立即发布本镜像（已授权、不用问），GitHub 提交历史用于回溯与回滚。`~/.dev/private` 不属于全局能力层，仍保留改前飞书快照。

**发布 = 单向镜像全局 → 仓库 → 提交 → 推送 → PR → 自动合并。**

```bash
# pi/agent：在本机跑（发布机＝MacBook；macmini 上已无此仓库，脚本也拒绝在那边跑）
python3 ~/.pi/agent/patch/agents-infra-publish/publish.py            # 发布（无变化则什么都不做）
python3 ~/.pi/agent/patch/agents-infra-publish/publish.py --check    # 只检查是否已一致
python3 ~/.pi/agent/patch/agents-infra-publish/publish.py --dry-run  # 看会改哪些文件
```

脚本做的事（顺序固定）：

1. **等 Syncthing 收敛**：查 `/rest/db/status?folder=pi-agent`，两边都 `idle` 才继续——否则会把
   「只同步到一半的全局目录」发布出去（最坑的形态是 `AGENTS.md` 引用了还没到的 skill）。
2. **拒绝发布冲突副本**：发现 `*.sync-conflict-*` 直接报错退出（说明能力层本身要人管了）。
3. **单向 rsync** 五部分 + npm 清单到仓库的 `pi/agent/`（排除本机产物与本机私有配置）。
4. **生成 CHANGELOG 条目**（列出本次变更文件）+ 按需 bump 版本号。
5. **提交 → 推分支 → 开 PR → `gh pr merge --auto`**（remote main 锁定，不允许直推）。
6. 合并后快进本地 main。

## 四、范围与排除（哪些进镜像、哪些不进）

**进镜像（五部分 + 生成式清单）**：

| 全局 | 镜像 | 说明 |
|---|---|---|
| `AGENTS.md` | `pi/agent/AGENTS.md` | 全局规则（含「工作规则」各节；`CLAUDE.md` 已弃用，镜像里不再有该文件） |
| `skills/` | `pi/agent/skills/` | 所有**通用** skill |
| `docs/` | `pi/agent/docs/` | 参考文档（agents-registry、capability-sync、macmini-mirror 等） |
| `patch/` | `pi/agent/patch/` | 自研补丁 / 辅助脚本 |
| `extensions/` | `pi/agent/extensions/` | 工具强制类扩展 |
| `npm/`（清单） | `pi/agent/npm/` | `package.json` / `package-lock.json` + `PACKAGES.md`（`patch/npm-manifest/refresh.py` 生成） |

**镜像只有这一个子树**：`pi/agent/`。镜像范围只由「它是不是全局能力层」决定，**与仓库可见性无关**：私有仓库（及其代码 / 数据 / 结论）永远不会因为「自己人要用」而被带进镜像——镜像只来自 `~/.pi/agent`。

仓库根的 `apps/` 不在 `publish.py` 的范围：它不来自全局目录、脚本也不写它（只 rsync `pi/agent/` 并清理该目录下的孤儿条目）。`apps/` 是另一套镜像：权威源是 `~/.config/…` 下生效的文件，`apps/publish.sh` 收集、`apps/install.sh` 部署、`apps/check.sh` 比对；不建软链（App 的原子写会把链接默默换成普通文件）。细则见 `apps/README_cn.md`。

**不进镜像**：

- **私有仓库的业务内容**：代码、数据、结论、客户 / 账户 / 报价——只留在私有仓库本身，任何情况下不进镜像（与「可见性」无关，是镜像范围本身就只有全局能力层）
- 运行时与架构相关：`sessions/`、`state/`、`logs/`、`tmp/`、`intercom/`、`npm/`（包本体）、`bin/`
- 本机私有配置：`trust.json`、`mcp-project-approvals.json`、`skills/anysearch/runtime.conf`、
  `skills/anysearch/.env`、`skills/backup/endpoints/*`、`patch/session-link/*.json`、`patch/skill-custom/conflicts/*`
- 项目专用扩展（含具体项目硬编码路径、clone 者用不上的）
- 本机产物：`*.log`、`*.lock`、`__pycache__/`、`*.pyc`、`*.sync-conflict-*`

## 四之二、npm 清单怎么更新（不走发布脚本）

`~/.pi/agent/npm/` 是**架构相关**目录（arm64 / x64 各装各的），不参与两机同步，所以清单必须在
**装了 pi 包的那台机器**（本机，也就是发布机）上生成：

```bash
# 1) 生成清单到临时目录（本机）
python3 ~/.pi/agent/patch/npm-manifest/refresh.py --dst /tmp/agents-infra-npm
# 2) 拷进本机 clone 的镜像目录
cp /tmp/agents-infra-npm/* ~/Developer/agents-infra/pi/agent/npm/
# 3) 正常发布（清单一起带上去）
python3 ~/.pi/agent/patch/agents-infra-publish/publish.py
```

`publish.py` 默认**不碰** `pi/agent/npm/`，只打印一行提示。

## 五、核对与排查

```bash
# 全局 vs 镜像 逐字节比对（排除本机私有文件与本机产物）
diff -r ~/.pi/agent/skills      ~/Developer/agents-infra/pi/agent/skills
diff    ~/.pi/agent/AGENTS.md   ~/Developer/agents-infra/pi/agent/AGENTS.md
# 确认镜像内容真的被 git 跟踪（2026-10-04 事故：.gitignore 里一条裸 docs/ 把镜像静默吞掉）
git -C ~/Developer/agents-infra ls-files pi/agent/docs | wc -l
```

常见问题：

| 现象 | 原因 / 处理 |
|---|---|
| 发布脚本报「Syncthing 未收敛」 | 另一台机器正在写，等几秒重跑；一直不收敛就去 `status.py` 看是不是断链 |
| 报「发现 sync-conflict 副本」 | 能力层出现冲突副本，人工对比合并后删掉副本，再发布 |
| 发布成功但内容不对 | 先看 `--check`；再看是不是改了镜像而不是全局（改镜像会被下次发布覆盖） |
| macmini 上跑发布 | 默认拒绝：发布机是本机；本机不可达且用户当轮明确要求时，命令前加 PI_PUBLISH_FROM_MACMINI=1 应急发布（用完整局唯一 pusher 纪律） |

## 六、历史（改名前的口径）

2026-11-05 之前，这层由 Agent 项目 `CapabilityManagerAgent`（角色名 Prometheus）维护，发布方式是
「改完全局能力层 → `agent_call` Prometheus 让它同步镜像并提交」，两台机器都可能成为 pusher。
改成单 pusher 是为了消除重复 PR 与双机器生成带来的分叉风险。历史规则见该仓库 git 历史。

## Orca 设置的备份（2026-12-26 加）

Orca **没有独立设置文件**：用户设置是 `~/Library/Application Support/orca/profiles/local-default/profile-state.db`（SQLite）里 `profile_state_documents` 表 `domain='settings'` 的一行 JSON（312 个键，约 15 KB）；`domain='ui'` 是界面布局偏好。

- **工具**：`~/.pi/agent/patch/orca-config/sync.py`
  - `export [--out <path>]`：把 settings 落成文件，默认 `~/Developer/agents-infra/apps/orca/settings.json`
  - `check`：比对库里与镜像是否一致（退出码 0 一致 / 1 有差异）
  - `apply <path>`：写回 Orca 库（**先退出 Orca**；写前自动留 `.db.bak-<时间戳>`）
- **不进镜像的东西**：`orca-e2ee-keypair.json`、`orca-devices.json`、`orca-relay-revoke-outbox.json`、`codex-pane-accounts.json` 等凭证 / 设备状态一律不备份（agents-infra 是公开仓库）。
- **导出文件带 Orca 版本**（2026-12-26 用户要求）：格式为 `{ "_meta": { "orcaVersion": "1.4.322", "exportedAt": "…" }, "settings": {…} }`——`orcaVersion` 取自 `/Applications/Orca.app/Contents/Info.plist`（回退 `orca --version`）；`check` 只比 `settings` 部分并打印两边版本；`apply` 若版本与当前安装不一致会先 WARN（跨版本恢复可能被 Orca 忽略未知键）。
- **与 apps/ 现有机制的关系**：`apps/mappings.conf` 是「仓库镜像 ↔ 系统文件」的纯文件对拷，Orca 的设置是 SQLite 里的一个 JSON 字段，套不进去——所以它走 `sync.py export/check` 这条路，不作为 mappings 条目；导出目录里要写 README 说明这一点。
