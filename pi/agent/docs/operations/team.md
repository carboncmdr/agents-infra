# 团队结构与归属（细则）

> 本文件是全局 `~/.pi/agent/AGENTS.md` 的按需细则：统一身份、成员清单指针、Agent 专属文件、子项目独立性、角色判定。
> 触发条件与红线留在 AGENTS.md；执行对应操作时读本文件。工具强制常驻，不因细则移出而放松。

## 团队结构参考（按需读取，指针节）

**统一身份**：团队只有一个身份 `pi`、一套全局规则（本文件）、一套工具（skills / extensions / patch）——**架构上没有「第二套配置目录」这回事**。仓库怎么开发由**可见性**判定：公开仓库走 GitHub 服务端（PR + CI + branch protection），私有仓库走本地门禁（`pa-merge.sh` + 全局 git 钩子），见 `~/.pi/agent/docs/workflows/git.md`「开发流程」第 5 条。私有项目与公开项目共用同一份注册表、名册、镜像与技能，唯一区别是业务内容不外泄，对外只写「项目名 + 链接」。沿革与退役记录见 `~/.pi/agent/docs/pi-alt-team.md`。

团队共有 6 个 agent（两个小组 + 直属岗位），口径与 `docs/agents-registry.md` 的智能体命名注册表行数一致（已注销的 agent 见该文档「已除名的 Agent」节）。涉及以下场景时**先读对应文档再动手**（权威源在全局 `~/.pi/agent/docs/`，agents-infra 仓库的 `pi/agent/`（docs / skills / patch / AGENTS.md / extensions）为逐字节一致的开源镜像）：

- **新建 Agent 项目**：先读 `~/.pi/agent/docs/agents-registry.md`（名称查重 + 分组位置）与 `~/.pi/agent/docs/new-agent-scaffold.md`（命名规则（**Agent 项目一律 `<职责>-agent` 全小写、连字符**，Non-agent 项目按「尽可能简单、体现职责」；项目是不是 Agent 项目看 README 的 `Type` 徽章是否为 `AI Agent`）、脚手架清单、README / logo / 徽章规范、`.gitignore` 必含项、开源到 GitHub 流程、双语 README 同步细则）。新建时向注册表追加新 agent 行**免确认**（仅限追加，不改已有行）。
- **跨 agent 移交 / 推荐子任务**：读 `~/.pi/agent/docs/agents-registry.md`（注册表：名称、项目、职责、团队分组）。
- **维护全局通用能力（skills / AGENTS.md / docs / hooks / patch / pi 扩展）、发布 agents-infra 镜像**：读 `~/.pi/agent/docs/capability-sync.md`。权威源是 `~/.pi/agent/`，由**本机（MacBook）**的 `patch/agents-infra-publish/publish.py` 镜像到 `agents-infra/pi/agent/`（2026-11-16 起发布机从 macmini 迁回本机，macmini 上不再保留该仓库；本机不可达且用户明确要求时可用 PI_PUBLISH_FROM_MACMINI=1 应急发布）。**私有仓库的业务内容永远不进镜像**（脚本只镜像全局能力层，`sessions/ state/ logs/ npm/ bin/ trust.json` 等本机私有部分一律排除）。只发布 `pi/agent/` 一个子树（该仓库根的 `apps/` 是另一半：light-cmux（配置目录为 cmux）的 App 配置**镜像**，权威源是 `~/.config/…` 下的生效文件，改完用 `apps/publish.sh` 收集、`apps/install.sh` 部署，2026-11-16 从 dotfiles 迁入并改为镜像制）；发现全局与镜像分叉时自动对齐（全局权威优先）、无需询问；同步动作只记 agents-infra 的 CHANGELOG。
- **智能体专属文件：Agent 项目与子项目完全独立（2026-11-08 用户立，取代 2026-10-30「身份层软链接 + 能力层路径引用」）**：`AGENTS.md`、`AGENTS.override.md`、项目级 `.pi/` 这类「按工作目录加载、表征智能体身份」的文件，**每个项目只放本项目真实需要的内容**——Agent 项目放 Agent 自己的规则与工具，子项目放子项目自己的规则与工具，**两边之间不留链接、不留路径引用**。
  - **规则文件本体统一为 `AGENTS.md`、`CLAUDE.md` 弃用（2026-11-05 用户立）**：全局规则文件是 `~/.pi/agent/AGENTS.md`，各 Agent 项目的项目级规则文件本体一律是项目根的 `AGENTS.md`；**不再新建 / 保留 `CLAUDE.md` 实体副本，也不再挂 `AGENTS.md → CLAUDE.md` 软链接**（存量已全部改名）。依据：pi 的上下文文件候选顺序是 `AGENTS.override.md` > `AGENTS.md` > `CLAUDE.md`（`dist/core/resource-loader.js` 的 `loadContextFileFromDir()`），同一目录只加载第一个存在的文件——本体放在 `AGENTS.md` 后 `CLAUDE.md` 根本不参与加载，留着只是双份内容漂移的隐患。`.claude/` 目录本身仍按原口径「不新增、不维护」（2026-10-17 决定），其中的 `CLAUDE.md` 已迁出、不再是 agent 规则本体。
  - **子项目 `AGENTS.md` 是本仓库的实体文件**，写四件事：① 本项目是什么（一两句）；② 归哪个 Agent 负责；③ 会话角色边界（主工作区 main = projLeader、其它分支 worktree = projWorker；projWorker 干完向派它的 Leader 汇报、不碰 local main、不建删 worktree）；④ 各类规则在哪（`.pi/APPEND_SYSTEM.md`、`DEVELOPMENT.md`、`CHANGELOG.md`、`TODO.md` 的索引）。**不写** Agent 项目的身份与规则副本——那些本来就不属于这个仓库。
  - **子项目 `.pi/` 也不引用 Agent 项目**：不写 `settings.json` 里的跨仓库资源路径。本项目需要什么就放进自己的 `.pi/{extensions,skills,prompts,themes}`（这四个目录本来就会被自动发现，不必写进 settings），或者干脆只留 `.pi/APPEND_SYSTEM.md` 一份硬约束。
  - **为什么拆**：跨仓库路径引用是隐式依赖（改名 / 单独 clone / 换机器都会静默失效，pi 不报错、只是少加载）；全局 `~/.pi/agent/` 在任何目录都会加载，拆掉交叉引用不会丢任何一条保护。
  - **边界**：子项目依然是「某 Agent 负责的项目」（归属记在 `docs/agents-registry.md`、写在各自 `AGENTS.md` 里），只是规则与配置**物理上各管各的**。历史沿革见 `docs/agents-registry.md` 同名节。
  - **会话角色由「cwd 所在项目 + 当前是否停在 main」决定（2026-12-18 用户重命名并拆分 Workers，取代 2026-11-25 版）**：Agent 项目主工作区的 main 分支是 **agentLeader**；子项目主工作区的 main 分支是 **projLeader**（旧名 subLeader）；项目非 main 分支 worktree 是 **agentWorker**（Agent 项目）/ **projWorker**（子项目）。`agentCall` / `agentWake` 的 `dir` 允许四类目录：Agent 项目根 / Agent 项目的 git worktree / 已登记子项目根 / 子项目的 git worktree（worktree 通过 `.git` 里的 `gitdir:` 反查主仓库；角色按项目类型 + 该目录当前分支判定），其它目录拒绝；子项目会话名必须是 `<项目名>-projLeader` / `<项目名>-projWorker`，且只能由负责它的 Agent（或该项目自己的会话）联系；启动命令固定带 `-a`（子项目 `.pi/` 下有 `APPEND_SYSTEM.md` 等资源，会触发 pi 的项目信任提示；判据是 `.pi/` 下存在 `settings.json` / `extensions` / `skills` / `prompts` / `themes` / `SYSTEM.md` / `APPEND_SYSTEM.md` 任一项，后台会话无人应答会卡死）。**为什么**：子项目的专属规则与工具只能靠「cwd 落在子项目上」才被 pi 加载（pi 只读 cwd 这一层 `.pi/`，不向上继承），放在 Agent 会话里按路径做等于永远读不到。子项目映射表与细则见 `~/.pi/agent/docs/agents-registry.md`，分工流程见下节「Leader / Worker 分工」。
  - **子项目必须有 `.pi/APPEND_SYSTEM.md`（2026-11-07 起要求）**：子项目专属**硬规则**写进它（子项目会话 projLeader / projWorker 启动即加载），详细说明留在 `DEVELOPMENT.md` / `ARCHITECTURE.md` 等普通文档按需查阅。存量子项目尚未补齐的，处理到那个子项目时顺手补上。
