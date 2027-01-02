# 智能体命名注册表与团队结构

> 本文件由全局 `~/.pi/agent/AGENTS.md`「团队结构参考」指针节指向。**何时读**：新建 Agent 项目前（名称查重）、判断某子任务该移交给哪个 agent 时、新增 / 变更 Agent 或子项目的注册信息时。权威源在全局 `~/.pi/agent/docs/`，开源镜像在 agents-infra 仓库 `pi/agent/docs/`。

**私有仓库照常登记，但只列名 + 链接（2026-11-23 用户立，取代 2026-11-11 起的「pi-alt-team 默认不登记」）**：团队只有一个身份 `pi`、一套注册表；项目是公开还是私有**不影响登记**，只影响开发路径（公开仓库走 PR + CI，私有仓库走本地门禁，见 `~/.pi/agent/docs/workflows/git.md`「开发流程」第 5 条）。私有项目的**业务内容**（代码 / 数据 / 结论 / 客户 / 账户 / 报价）不进本文件、`carboncmdr` 名册与 `agents-infra` 镜像——**只写项目名与链接，不介绍内容**，不需要逐个项目批准。当前已登记的私有子项目：NewsScoreStudy、hyperliquid-research-trial、hl-review。

## 智能体命名注册表（避免重名 + 跨 agent 推荐）

下列是已存在的智能体。**新起名称前先查此表，全局不可重复**（项目名规则：**Agent 项目一律 `<职责>-agent`**——全小写、连字符、前缀尽可能简单且一眼看得出职责，如 `assistant-agent` / `quant-agent`；2026-11-09 用户立。非 Agent 项目仍按「尽可能简单、能体现职责」起名，如 `macmini-tmux`）。名称（人格名）另行登记，与项目名是两回事。执行任务时，若发现某子任务更适合另一个 agent，应主动推荐 / 移交给它。

| 名称 | 项目（仓库） | 职称 Title | 主要职责 |
|---|---|---|---|
| **Kit** | assistant-agent | 总经理助理 | 通用助手：用户的第一助理、团队多面手，几乎任何事务都接得住（不分组、直属用户）。**2026-10-31 起接管原电脑管家（Alfred / DeviceStewardAgent）的职责**：本地电脑 / 远程服务器 / 云电脑的资源监控与管理建议（进程 / 内存 / 存储治理）。**2026-12-24 起收回求职接单线**（原 apply-agent / Hopkins，2026-12-23 曾并入 social-agent）：找岗筛岗（电鸭 / LinkedIn / Upwork / WWR + 免笔试院校教师岗）、投递材料工程（提案 / 简历 / 打招呼话术，模板库 + 单变量 A/B）、漏斗追踪与转化率归因、报价与薪资策略、渠道淘汰 |
| **Victor** | trading-agent | 日内交易员 | 信号：港股 / 美股盘中盯盘 → 分析标的 + 计算仓位与止损 → 发出交易信号（信号模式，不下单，人工执行） |
| **Mark** | quant-agent | 量化策略师 | 量化策略：设计可回测的交易策略代码 → 历史回测标定可信度（离线开发，不盯盘不下单）；2026-10-17 由 Markowitz 更名为 Mark（取自现代投资组合理论之父 Harry Markowitz 的常用名） |
| **Atlas** | dev-agent | 全栈开发工程师 | 全栈：负责横跨前后端的完整开发（前端界面 / 后端服务 / 构建发布工程化），目前在手 pi-harness、light-cmux、xpilot 等项目（详见下方映射表） |
| **Gatsby** | social-agent | 社媒运营 | 用户的社媒矩阵运营：运营群主本人的社媒账号矩阵（YouTube / 小红书 / 公众号 / 小绿书 / 视频号 / 微信群聊 / 各平台群聊 / 朋友圈 / X / GitHub / LinkedIn / 雪球 / 知乎 等 21 个阵地），内容理念、选题纪律、合规红线、排期与复盘。名字取自《了不起的盖茨比》的传奇派对主人 Jay Gatsby，不分组、直属用户（2026-10-14 由「社群运营官」升级为「社媒运营官」，2026-12-23 一度改为「社交智能体」，**2026-12-24 改回「社媒运营」**；当日起求职接单线转回 Kit；项目名 2026-10-15 由 CommunityManagerAgent 更名为 social-agent） |

## Agent 项目的判定与命名标准（2026-11-09 用户立，同日两次修订定稿）

**判定与命名是两件事，各有一套规矩：**

**① 判定——一个项目是不是 Agent 项目，只看 `README.md` 的 `Type` 徽章**：值是 `AI Agent`（shields.io 形如 `![](https://img.shields.io/badge/Type-AI%20Agent-FF1493)`；带 `.svg`、`?style=…`、包在 `<img>` 或 Markdown 链接里都算同一枚）就是 Agent 项目；值是 `Project` / `Cli` / `pi extension` / `VSCode Extension` 等任何其它值的，都**不是**。

**② 命名——Agent 项目的名字一律 `<职责>-agent`**：全小写、连字符、前缀尽可能简单且一眼看得出职责（如 `assistant-agent` / `quant-agent` / `social-agent` / `trading-agent` / `apply-agent`）。非 Agent 项目不受此约束，仍按「尽可能简单、体现职责」起名（如 `macmini-tmux`、`ark-key-pool`）；不为凑后缀加字，也不为求短而丢语义（`README.md` 压成 `R.md` 这种是过度简化）。

- **为什么这么定**（两次修订的经过）：2026-11-09 用户先把总经理助理项目从 `ExecutiveAssistantAgent` 改名为 `assistant`（理由是项目名只求简单、性质由 README 声明）；随即改口定稿——**名字里要带 agent**，于是正式规定 `<职责>-agent`、全小写。结论：名字既要不啰嗦（`<职责>-agent` 够短），又要一眼分类（后缀标出这是 Agent 项目）；性质仍由徽章声明，不拿名字当判据。
- **存量项目**：仍叫 `XxxAgent`（大驼峰）的 Agent 项目，**由用户逐个项目指定新名后再改**；不要自作主张批量改名——GitHub 仓库名、本地目录、跨仓库引用、私有目录、名册、会话 cwd、launchd 路径都是连锁改动，成本高、必须用户点头。
- **Agent 项目必须挂徽章**：注册表里登记为 Agent 的项目，`README.md` 一律要有 `Type-AI Agent` 徽章（新建时按 `docs/new-agent-scaffold.md` 的徽章规范挂上；缺的算数据错误）。
- **工具读哪里**：`agentCall` / `agentWake` 的目录校验在启动时读**本文件的两张表**（为一次校验去读 6 个仓库的 README 太重），因此「改名 / 改性质」= 同时改 README、本文件登记、`carboncmdr` 名册三处，必须一致。`patch/roster-sync/roster-sync-check.py` 会逐个校验注册表里的 Agent 项目是否真有 `Type-AI Agent` 徽章，缺则报错。

## 团队分组

整个团队按涉及领域分为两个小组：**投资与交易小组**（Mark 量化策略研发与回测标定，Victor 日内盯盘发信号）、**基础设施小组**（Atlas 横跨前后端的完整项目及偏前端 / TUI / 客户端侧的工作，并负责其名下子项目的测试与回归防护网）。**Kit（总经理助理）不分组、不属于任何小组**——用户的第一助理、团队多面手，几乎任何事务都接得住。**Gatsby（社媒运营，2026-10-14 由「社群运营官」升级，2026-12-23 一度更名「社交智能体」、2026-12-24 改回）同样不分组、直属用户**——只管社媒矩阵（YouTube / 小红书 / 公众号 / 小绿书 / 视频号 / 微信社群 / 个人微信朋友圈 / X / LinkedIn / 雪球 / 知乎 等）这条线，理念方法由 Gatsby 出、执行由群主落地（微信内一切操作）；求职接单已于 2026-12-24 转回 Kit。每个 agent 的名称同时写在其项目 README 里。

**2026-12-10 变更**：数字产品销售小组整体解散——Scout / Wright / Mason / Buzz / Vendy / Echo 六个 agent 与法务 Justin 一并从注册表移除（见「已除名的 Agent」节）；同日晚些时候第二批再移除 Anvil（BackendEngineerAgent）与 Ada（NeuralCoreAgent）及名下子项目。

## 新建 Agent 时自动维护注册表（免确认）

凡是新建一个 **Agent 项目**（即属于上方注册表范畴的团队 agent），**无需每次征得同意**，直接做两件事：

1. 把「名称 + 项目（仓库）+ 职称 Title + 主要职责」加进上方「智能体命名注册表」表格（名称先查重，全局不可重复；项目名按命名规则起名——**Agent 项目一律 `<职责>-agent`**，全小写、连字符，前缀尽可能简单且体现职责）；
2. 在上方「团队分组」段补上该 agent 的位置（属于哪个小组，或独立于小组）。

**为什么免确认**：新建一个 agent 项目本身就已明确要把它纳入团队；注册表是团队的元数据，追加新成员是建立该 agent 的固有一步，每次都问一遍是多余的反 confirm。

**授权边界（重要，防过度泛化）**：本条的免确认授权**仅限「向注册表追加新 agent 行 + 补一句位置说明」这一类编辑**，**不扩展**到全局 `~/.pi/agent/AGENTS.md` 或本文件的其它任何修改——例如改语言偏好、git 规则、输出风格、脚手架约定，或对**已有** agent 行的重命名 / 调整职责 / 删除等，仍一律按「先征得同意」处理，不因本条规定而自动授权。改全局元规范默认要谨慎，只有「新建 agent 时追加注册表行」这一个窄口子放开。

## 智能体专属文件归属与子项目映射（2026-11-08 修订）

**智能体专属文件**指「会话启动时按工作目录加载、用于表征智能体身份 / 给智能体下指令」的项目级文件与目录：`AGENTS.md`（**规则本体，统一用这个名字**；`CLAUDE.md` 已弃用，2026-11-05 用户立）、`AGENTS.override.md`（需要整体替换同目录 `AGENTS.md` 时用）、`.claude/`（Claude Code 项目级配置，按 2026-10-17 决定不再维护）、项目级 `.pi/`（pi 项目级配置：skills / extensions / prompts / SYSTEM.md / settings 等）。

**归属规则（2026-11-08 用户立，取代 2026-10-30 的「身份层软链接 + 能力层路径引用」）**：

1. **两边完全独立**：Agent 项目与它名下子项目，**各自的 `AGENTS.md` 与 `.pi/` 之间没有任何链接、没有任何路径引用**，每个项目只放本项目真实需要的内容。用户原话：「二者的 AGENTS.md 和 .pi 目录之间应该完全无关才比较合适，只需要放本项目真实需要的项目规则和 .pi 目录下的工具文档或配置等，这样才能同时满足二者的特异性规则需求和 .pi 目录下内容的特异性需求。」归属关系仍然存在（记在本文件的映射表里、写在各自 `AGENTS.md` 里），只是规则与配置**物理上各管各的**。
2. **子项目 `AGENTS.md` 是本仓库的实体文件**，写四件事：① 本项目是什么（一两句）；② 归哪个 Agent 负责；③ 会话角色边界（主工作区 main 分支 = projLeader、其它分支 worktree = projWorker；projWorker 干完向派它的 Leader 汇报、不碰 local main、不建删 worktree）；④ 规则索引（`.pi/APPEND_SYSTEM.md` / `DEVELOPMENT.md` / `CHANGELOG.md` / `TODO.md` 各放什么）。**不写** Agent 项目的规则副本——那份规则本来就不属于这个仓库。
3. **子项目 `.pi/` 只放自己的东西**：不再写跨仓库的资源路径（旧的 `settings.json` 四键模板已全部删除）。需要技能 / 扩展就放进自己的 `.pi/{extensions,skills,prompts,themes}`（这四个目录自动发现、不必写进 settings），或者只留 `.pi/APPEND_SYSTEM.md` 一份硬约束。
4. **为什么这样定**：① 跨仓库路径引用是**隐式依赖**——Agent 项目改名、子项目单独 clone、换机器，都会静默失效（pi 不报错，只是少加载东西）；② 两层压在同一个符号上只能靠「只允许追加、不许重述」的纪律压着，而那条纪律本身就说明两层混在一起有事；③ **安全网不受影响**——全局 `~/.pi/agent/`（全部团队规则、`add` / `commit` / `bump` / `release` 技能、各类守卫扩展）在**任何目录**都会加载，而项目级交叉引用真的带过来的东西远少于直觉（实测九成是空引用：Atlas 名下 8 个子项目引用的目录根本不存在）。
5. **后台会话分 agentLeader / projLeader / agentWorker / projWorker 四种（2026-12-18 用户重命名并拆 Workers，取代 2026-11-25 版）**：
   - **判据**：角色只看两件事——cwd 所在项目 + 当前是否停在 `main` / `master`。主工作区被切到非 main 分支时同样按 Worker 算（看当前分支，不看目录是不是主工作区）。
   - **agentLeader = Agent 项目主工作区（main 分支）**：在全团队规则允许范围内管理**自身 Agent 项目 + 它负责的全部子项目**——两者的 main（仅 ff 同步）、全部分支与 worktree，以及建树、派单、合并 PR、发版、收尾。
   - **projLeader = 子项目主工作区（main 分支）**（旧名 subLeader）：只管**自身项目**——local main 的 ff 同步、从自身 main 建删任务 worktree、派 projWorker、按全局工作流合并自身项目的 PR、发自身项目的版、回收自己的 projWorker；对上级 Agent 项目与 sibling 子项目**只读**。
   - **agentWorker = Agent 项目的非 main 分支 worktree**；**projWorker = 子项目的非 main 分支 worktree**（两者行为相同，只差所属项目类型）。Worker（未登记目录 / 家目录里的会话也算，但没有项目身份、只能写共享区）只干当前 worktree 里的具体任务（开发、调试、测试、提交、push 自己的分支 + PR），干完向派它的 Leader 汇报；**不碰 local main、不建删 worktree、不合并 PR、不发版、不写 worktree 以外的项目**。
   - **权限蕴含**：agentLeader ⊃ 名下每个子项目的 projLeader ⊃ 该项目的 projWorker。agentLeader 可以直接在子项目 worktree 里做事（dev-workflow「Leader 出测试」即如此）。
   - **呼叫协议（2026-12-18 用户立，工具强制）**：只能 call 「自己负责的项目」的 projLeader / projWorker。**别人的子项目一律不直接 contact**——要它变就 call 它的负责人（该 Agent 的 agentLeader，在 Agent 项目根，如 `dir: ~/Developer/dev-agent`），由负责人建 worktree 并派 `<项目名>-projWorker-<编号>` 干活。违反时 `agentCall` / `agentWake` 直接拒绝并给出正确路径。
   - **local main / 任务专项 worktree**：任何 Leader 改自己 local main 只能 `fetch` + `merge --ff-only`；做任务一律先从最新 main 拷出 `<仓库名>-<事项>` worktree，任务只在 worktree 里做，派单时把该 worktree 的绝对路径作为 `agentCall` 的 `dir`。
   - **无主项目禁止入队**：新增任何非 Agent 项目，必须先登记为某个 Agent 项目的子项目（本文件映射表 + Agent 项目 `AGENTS.md`），否则不得入队。
   - **为什么要分**：子项目有专属规则与工具，只有 cwd 落在子项目（主工作区或 worktree）才被 pi / DSH 加载；但「加载到子项目规则」不等于「只能当 Worker」——子项目主工作区的 main 会话要能建 worktree、派单、管理自身项目，所以单列 projLeader。
   - **工具校验**：`agentCall` / `agentWake` 的 `dir` 接受四类目录，按「项目类型 + 该目录当前分支」判角色——Agent 项目根（main → agentLeader）/ Agent 项目 worktree（agentWorker）/ 已登记子项目根（main → projLeader）/ 子项目 worktree（projWorker），其它目录拒绝；子项目会话名必须为 `<项目名>-projLeader` / `<项目名>-projWorker-<编号>`。`.git` 为文件时用 `gitdir:` 反查主仓库，主仓库名按本文件两张表判定项目类型。
   - **启动必带 `-a`**：子项目 `.pi/` 下有 `APPEND_SYSTEM.md` 等资源，会触发 pi 的「信任本项目」判定（判据：`.pi/` 下存在 `settings.json` / `extensions` / `skills` / `prompts` / `themes` / `SYSTEM.md` / `APPEND_SYSTEM.md` 任一项）；tmux 后台会话没有人能应答那个提示，不带 `-a` 会卡死在提示上、永远不注册（2026-11-07 实测确认）。
   - **命名约定（2026-12-18 立；2026-12-27 修订：Worker 必须带编号）**：Agent 项目的 agentLeader / agentWorker 用 `<Agent 名>`（如 `Atlas`）；子项目的 projLeader 用 `<项目名>-projLeader`，**projWorker 用 `<项目名>-projWorker-<编号>`**（如 `cmux-projWorker-1`、`cmux-projWorker-2`）——**不用负责人名字**（子项目会话不叫 `Atlas`）。编号让并行的多个 Worker 名字本身可分（`agentWake` 只认名字，同名会认错人）；**跨会话联络一律用 session-id**。
   - **生命周期**：Worker 用完即清（派它的 Leader 负责 `tmux kill-session -t pi-<名字>`），不长期挂着——用户看不到 tmux 后台会话，挂着等于隐形进程；projLeader 由 agentLeader 或用户按需开关。
   - **全局规则改动的传播**：全局规则（角色定义 / 工作流 / 模板 / 约定）一变，多个项目的 `AGENTS.md` / `.pi/APPEND_SYSTEM.md` 要同批更新时，**按项目归属逐个 `agentCall` 对应 agent 的 agentLeader 完成各自项目（含名下全部子项目）的改动**——本会话自己的项目自己做，别人的项目只派单、不直改；派单前按本文件「子项目映射」表列全清单避免漏项。
   - **汇报链路**：Worker → 派它的 Leader；**agentLeader 与 projLeader 都可以直接向用户汇报**——用户找的是哪个 Leader，就由哪个 Leader 汇报，不强制经上级中转。
6. **`.claude/` 一律清理（2026-11-11 用户定，取代 2026-10-17 的「暂留不动」）**：团队只用 pi，其它 harness 一律不维护——各 Agent 项目与子项目**不建 `.claude/` 目录、不存其它 harness 的配置**；项目专属技能与规则移到项目自己的 `.pi/` 下（`.pi/skills` 不再做成指向 `.claude/skills` 的软链接）。存量按项目逐个清理，处理到哪个项目就清哪个。
7. **迁移口径（2026-11-08 已执行完毕）**：当次全部子项目仓库改为「实体 `AGENTS.md` + 删掉 `.pi/settings.json` 里的四条跨仓库路径 + `.pi/APPEND_SYSTEM.md` 改为指向本仓库 `AGENTS.md` 与全局规则、角色段移入 `AGENTS.md`」。新增子项目照此从零建，**不要再挂软链接、不要再写 `settings.json` 跨仓库路径**。

- **历史沿革（别重复踩已踩过的坑）**：2026-08-10 立「子项目 `.claude/` 超集」→ 2026-10-12 改为「子项目一律不得存在智能体专属文件」→ 2026-10-17 改为「`.pi` 也挂软链接」→ 2026-10-30 改为「身份层软链接 + 能力层目录引用 + 只允许追加」→ **2026-11-08 改为本版（两边完全独立）**。前几版都栽在同一个取舍上：想让子项目既「继承」又「扩展」，就只能靠软链接或路径引用把两层绑在同一个符号上——绑上以后，继承来的东西不可控地失效（改名 / 换机 / 单独 clone），要扩展的部分又被纪律捆住。实测下来继承过来的内容九成是空引用，所以 2026-11-08 直接把继承这一层砍掉，各管各的。
- **工具强制**：pi 端扩展 `~/.pi/agent/extensions/agent-call.ts` 在自动唤醒前按本文件「子项目映射」表校验目标目录必须属于四类之一——**Agent 项目根**（main 分支 → agentLeader）/ **Agent 项目的 git worktree**（agentWorker）/ **已登记子项目根**（main 分支 → projLeader）/ **子项目的 git worktree**（projWorker）；角色按目标目录当前分支判定，其它目录拒绝；子项目会话名必须是 `<项目名>-projLeader` / `<项目名>-projWorker-<编号>`，且只能由负责它的 Agent（或该项目自己的会话）发起联系，否则直接拒绝并给出「去 call 负责人」的路径。启动命令固定带 `-a`。`~/.pi/agent/patch/settle-repo-check/settle-repo-check.py`（收尾巡检，由 pi 扩展调用）同样按下方「子项目映射」表定位子项目（cwd 为子项目目录时也能正确归属），并按角色收窄巡检范围（agentLeader 扫自身 + 名下子项目；projLeader 只扫自身项目；agentWorker / projWorker 不扫）。

**子项目映射（完整清单，权威）**：当前全部 Agent → 子项目对应关系如下表，新增 / 变更子项目时以此表为准，并同步更新对应 Agent 项目 `AGENTS.md` 的「子项目清单」节，保持一致。表中每个子项目根目录都应带**本仓库实体** `AGENTS.md`（项目定位 / 负责 Agent / 会话角色边界 / 规则索引）与 `.pi/APPEND_SYSTEM.md`（本项目硬约束，子项目会话 projLeader / projWorker 靠它加载），**不挂软链接、不写跨仓库 `settings.json` 路径**，随仓库提交，见上方规则第 1、2、3 条。

**宿主机归属（2026-10-17 用户立，2026-10-31 修订）**：字面口径是「每个 Agent 只允许存在于一个宿主机」，**2026-11-05 起两台机器各自 clone 所需仓库、不再全量同步**；2026-10-31 曾以名册 Host machine 列统一写 `macmini&macbook` 体现这一口径，该列已于 **2026-12-14 按用户要求从名册删除**（太占版面），宿主机归属只在本文档记录。该原则现在的实际含义是「**活跃写操作只在一台机器上做**」（避免同一 git 仓库两边同时写导致 `.git` 冲突），不再是「另一台没有副本」。历史：默认全部在本机（MacBook Air）；**已迁移到 macmini 的**：**Mark**（quant-agent 及当时的三个子项目仓库 Intraday / Swing / gridtrader，2026-10-17 整体迁移；本机已归档 `~/Archive-Migrated/`、不再保留活跃副本）。跨机呼叫已迁移 Agent 的方式见全局 `AGENTS.md`「跨机协作」节。

**Mark 已迁回本机（2026-10-26 用户决定）**：Mark 全部项目（quant-agent 及当时的三个子项目仓库）已由用户从 macmini **拷回本机**，`~/Developer/` 下的本机目录即**权威源**（已逐个核实与本机之外副本同一提交）。macmini 上的同名目录只是普通 clone；**原先的 4 个 Mark 常驻会话已于 2026-11-12 随「macmini 不再保留常驻会话」一并停止**（见全局 `AGENTS.md`「跨机协作」节）。

- **2026-11-05 起架构改造（取代 2026-10-28 的「全量双向镜像」）；2026-12-23 再改：macmini 临时化**：**代码走 GitHub**——每台机器各自 clone / 开 worktree，靠 push → PR → CI → merge → 本地 main 快进交换代码；**Syncthing 不再承担跨机同步**（`~/.pi/agent` / `~/.dev/private` / `~/.agents` 的常驻共享已撤）：macmini 当 worktree 用，用前 `patch/macmini-mirror/push.py` 推、用完 `clean.py` 清。macmini 的 GitHub 访问正常，提交 / 发版仍建议统一在本机做；非「必须用 macmini 环境（32GB / x64）」的任务仍建议在本机会话里做。
- macmini 仍作远程算力 / 环境使用（**按需临时 tmux 会话，不再有常驻值班会话**，2026-11-12 用户决定），只是不再承载 Mark 的身份与项目。

| Agent 项目 | 子项目（仓库） | 说明 |
|---|---|---|
| dev-agent（Atlas） | pi-harness | Pi agent harness 独立分叉仓库（TypeScript monorepo：coding agent CLI / agent 运行时 / 统一多供应商 LLM API / TUI 组件库），2026-09-19 起与原上游 earendil-works/pi 断开 fork 关系，自主维护演进；GitHub 仓库与本地目录均为 `pi-harness`（2026-10-18 改名、2026-10-23 本地目录同步改名） |
| dev-agent（Atlas） | cmdr | 终端（基于 Ghostty 内核的 macOS 终端，面向 AI coding agents）的**自建分叉仓库**（`github.com/carboncmdr/light-cmux`，fork 自 manaflow-ai/cmux，2026-10-31 建立、由 Atlas 负责）：不等上游把关闭确认类改动合并，按我们自己的偏好改（关闭带运行进程的工作区 / 标签页不再强制确认），以「上游 release tag 为基线 + 最小补丁」的方式持续同步上游（本地终端与配置目录仍叫 cmux） |
| dev-agent（Atlas） | xpilot | Xray-core 节点管理 CLI（Python）：代理节点真实流量测速与连通性检测 → 自动选路（纯延迟 / 纯带宽 / 混合）→ 故障转移 → 订阅刷新（2026-10-26 由 NetOpsAgent / Hermes 移交 Atlas，原负责 Agent 已注销；GitHub 仓库 2026-12-28 由 `XPilot` 改为小写 `xpilot`，品牌名仍写 XPilot） |
| dev-agent（Atlas） | orca-stably | Stably AI Orca（AI coding agent IDE）的自建分叉仓库（`github.com/carboncmdr/orca-stably`，fork 自 `stablyai/orca`；2027-01-02 起由 Atlas 负责）：以「上游最新版为基线 + 我们自己的修订」持续同步上游，修订经 fork 分支推进；fork 名 `orca-stably` 是因 `carboncmdr/orca` 已被 2021 年旧的 plotly/orca fork 占用 |
| assistant-agent（Kit） | carboncmdr | 用户 GitHub 个人主页仓库 |
| assistant-agent（Kit） | ark-key-pool | pi 的火山方舟 Agent Plan 多 Key 自动切换扩展（不同账号的 Key 组成池，额度耗尽 / Key 失效自动切下一个，冷却跨进程共享；项目 `~/Developer/ark-key-pool`，2026-10-22 建立；已开源 github.com/carboncmdr/ark-key-pool（2026-10-22，v0.1.0）） |
| assistant-agent（Kit） | macmini-tmux | 在 Mac mini 上方便使用 tmux 的 CLI 封装（`macmini tmux` 不带参数时每次新开会话、名字自动递增 `session#N`；`-s` 按名字接上 / 新建、`-a` 接回最近会话、`-l` 列表；另可透传任意命令到 macmini；项目 `~/Developer/macmini-tmux`，2026-10-29 建立；已开源 github.com/carboncmdr/macmini-tmux（2026-10-29，v0.1.0）） |
| assistant-agent（Kit） | agents-infra | 全团队通用能力底座的开源出口（沿革：CapabilityManagerAgent → 2026-11-05 降级为普通项目并更名 TeamToolkit → 2026-11-11 更名为 agents-infra）：`pi/agent/` 逐字节镜像全局 `~/.pi/agent/`（本机单 pusher 发布，见 `docs/capability-sync.md`；2026-11-16 起发布机从 macmini 迁回本机）；`apps/` 是承载 agent 会话的终端 App（light-cmux，配置目录仍为 cmux）配置的**镜像**——权威源是 `~/.config/…` 下的生效文件，`publish.sh` 收集、`install.sh` 部署、不建软链（2026-11-16 由 dotfiles 项目整体迁入并改为镜像制；ghostty 自 2026-12-28 起不再镜像） |
| trading-agent（Victor） | TradingProofs | 交易数学的 Lean 4 + Mathlib 机器可验证证明（从固定比例下注的累计收益率推导开始，覆盖强数定律指数增长率 / 凯利最优 f\* /「两倍凯利」边界；与实盘执行完全隔离，2026-10-11 立项） |
| social-agent（Gatsby） | carboncmdr.github.io | 个人网站「碳基長官の藏经阁」（**内部仍简称 blog**、会话名保持 `blog-projLeader` / `blog-projWorker`；构建时静态生成，<https://carboncmdr.github.io>；GitHub Pages 直接从 `main` 的 `docs/` 发布；2026-12-18 仓库由 `blog` 改名）。**2026-11-11 由 Kit（assistant-agent）移交 Gatsby**，同日从「已退役子项目」名单里恢复为活跃。内容双通道：手写，加上从 social-agent 的 `docs/articles/` 每 10 分钟自动同步——**不看写完没写完**，源仓库什么状态博客就什么状态；同步产物带 `<!-- source: … -->` 标记，机器人跑完自检后直推 `main`（用过 `GITHUB_TOKEN` 建 PR 触发不了别的 workflow，所以不走 PR） |
| quant-agent（Mark） | NewsScoreStudy | 私有子项目（2026-11-12 重新登记）；只列名与链接，不介绍内容 |
| quant-agent（Mark） | hyperliquid-research-trial | 私有子项目（2026-11-23 登记，经 Issue #37 由 Mark 提出）；只列名与链接，不介绍内容 |
| quant-agent（Mark） | hl-review | 私有子项目（2026-12-10 登记）：hyperliquid-research-trial 的独立 code-review 副本仓（2026-12-10 由 `hl-mirror` 改名；非镜像同步、review 中可直接改动）；只列名与链接，不介绍内容 |
| quant-agent（Mark） | Intraday | 公开子项目：日内尺度策略研究（订单流 mbo 特征、分钟级 ML 信号、walk-forward 验证、执行口径模拟）。2026-11-08 曾并入 quant-agent 成为目录，**2026-11-23 抽回为独立仓库** |
| quant-agent（Mark） | Swing | 公开子项目：日 K 趋势跟随策略工具集（美股大盘股，完整文档 + 回测验证 + 可信度标定）。2026-11-08 曾并入 quant-agent，**2026-11-23 抽回为独立仓库** |
| quant-agent（Mark） | gridtrader | 公开子项目：网格交易策略开发及回测工具（Python / backtrader / Pipenv）。2026-11-08 曾并入 quant-agent，**2026-11-23 抽回为独立仓库**；默认分支原为 `master`，2026-11-23 一并改名为 `main` |
| quant-agent（Mark） | market-data-backup | 私有子项目（Mark 早期建立）：行情数据快照仓——美股 tick / 订单簿（Databento mbo）、富途 / 长桥分钟 K + 日 K、A 股 ETF 快照都挂在 GitHub Release 上，仓库本体只有说明；下载 / 上传由各项目的 `data.py` 走 `gh release` 完成。不是软件项目，是数据仓 |

> **Mark（quant-agent）名下的仓库构成（2026-11-23）**：Intraday / Swing / gridtrader 于**2026-11-08 并入** Mark 仓库成为三个目录（squash 成单个提交），又于**2026-11-23 按用户要求抽回为独立仓库**——两段历史都在三个仓库各自的提交记录里，不需要再去外部存档找。另有私有子项目 **NewsScoreStudy**、**hyperliquid-research-trial**、**market-data-backup**（独立 private 仓库；前两个只列名与链接、不介绍内容）。

- **已合并 / 已退役的 Agent（2026-12-24 用户改写）**：**Hopkins**（apply-agent，投递转化率优化师）——用户先于 2026-12-23 裁定「apply 本质上也是一种 social」，能力整体并入 **Gatsby**（social-agent，当时中文名「社交智能体」）；**2026-12-24 用户再改判：求职接单本属杂项活，不该单独占一个专家 agent，整套能力（两个 skill `apply-writing` / `teaching-jobs`、五个脚本 `job_fetch` / `ledger` / `copy_check` / `posting_guard` / `job_brief`、私有业务数据 `~/.dev/private/assistant-agent/docs/apply/`、活跃待办 `A<n>`）转由 **Kit**（assistant-agent）承接，Gatsby 只管社媒矩阵**。项目本体退役（2026-12-23）、GitHub 仓库 `carboncmdr/apply-agent` 归档（README 加退役说明、Type 徽章改 Archived）、不再维护。
：**Anvil**（BackendEngineerAgent，后端开发工程师）与 **Ada**（NeuralCoreAgent，AI 算法工程师）。用户原话：「这几个项目也从注册表中移除」。名下子项目 **CC-BRIDGE**、**AgentCortex**、**ToolCallingRules** 一并从映射表与名册解绑——不再属于任何 Agent，按「无主项目禁止入队」规则移出团队（GitHub 仓库保留为存档，不删）。职责无指定接替者；项目本体退役、不再作为活跃 Agent 维护。本地目录（`~/Developer/` 下同名目录）仍在盘上，按处理口径应删除，待用户确认后执行。
- **已除名的 Agent（2026-12-10 用户决定，规模最大的一批）**：**Justin**（LegalAgent，法务Agent）与**数字产品销售小组全部六个 agent**——**Scout**（ProductStrategistAgent）、**Wright**（ProductProducerAgent）、**Mason**（SiteBuilderAgent）、**Buzz**（GrowthMarketerAgent）、**Vendy**（DigiVendAgent）、**Echo**（DataAnalystAgent）。用户原话：「这些项目全部从注册表中移除」。数字产品销售流水线随之整体解散，团队分组由三个小组变为两个；法务与合同收款职责暂无指定接替者，相关事务由用户本人把关。七个项目本体退役、不再作为活跃 Agent 维护，GitHub 仓库保留为存档；本地目录（`~/Developer/` 下同名目录）仍在盘上，按「除名 agent 的本地副本处理口径」应删除，待用户确认后执行。
- **已注销 / 已退役的 Agent**：**Hermes**（NetOpsAgent，2026-10-26 用户决定）——原网络运维管理员，唯一子项目 XPilot 已移交 Atlas（dev-agent），项目本体退役、不再作为活跃 Agent 维护（GitHub 仓库 `carboncmdr/NetOpsAgent` 保留为存档；本地目录已于 2026-10-31 按用户要求删除）。
- **已除名的 Agent（2026-11-18 用户决定）**：**cuAgent**（cuAgent，电脑操作员）——用户要求「取消 cuAgent 这个智能体，从名单中撤销」，同时把 **computer-use 能力装进 pi 全局**（`~/.pi/agent/mcp-adapter.json` 的 `open-computer-use` + `extensions/computer-use-guard.ts`）。职责移交方式：**能力上收到全局层**——任何 agent 都能用，规则改为「**本机使用需用户当次授权、macmini 直接可用**」（2026-11-18 用户立，详见全局 `AGENTS.md` 的「电脑操作（computer-use）」节）。项目本体退役、不再作为活跃 Agent 维护，GitHub 仓库 `carboncmdr/cuAgent` 保留为存档；原项目级 `.mcp.json` 与 `.pi/extensions/computer-use-guard.ts` 由项目自行清理。
- **已除名的 Agent（2026-10-31 用户决定，第二批）**：**Tinker**（PatchClaudeAgent，补丁维护匠）——用户要求「Tinker 这个 Agent 也除名，不需要了」；原职责是把自定义补丁重新应用到升级后的 VSCode Claude Code 扩展（自愈引擎），本次未指定接替者；项目本体退役、不再作为活跃 Agent 维护；**本地目录已按用户 2026-10-31 要求删除**（`~/Developer/PatchClaudeAgent` 不再存在），GitHub 仓库 `carboncmdr/PatchClaudeAgent` 保留最新版为唯一源。
- **已除名的 Agent（2026-11-13 用户决定）**：**Hopper**（TestEngineerAgent，软件测试工程师）——用户要求从团队除名。理由：开发工作流已变为「Leader 给 Worker 出题」，由 dev-agent（Atlas）在子项目 worktree 上、实现开工前先写出测试、Worker 全程只读不改，就能达成同样的测试开发分离效果，独立的测试 agent 不再必要；同时明确**只有 dev-agent 名下的子项目需要严格的测试开发分离范式与回归防护网**，其它 agent 的项目不涉及复杂软件开发，不需要这套范式。测试定义权并入 **Atlas**（dev-agent），十条未完成待办已全部交接（8 条核实已完成、2 条转移至其 `TODO.md` 的 T1 / T3）；项目本体退役、不再作为活跃 Agent 维护，GitHub 仓库 `carboncmdr/TestEngineerAgent` 保留为存档（README / AGENTS.md 已加退役说明，`cases/` 目录已清理，PR #18）。
- **已除名的 Agent（2026-11-05 用户决定）**：**Prometheus**（CapabilityManagerAgent，通用能力管家）——项目**降级为普通项目并更名 agents-infra**，归 **Kit**（assistant）负责；不再作为 Agent 维护（公告 / 维护逻辑改为 macmini 单向发布脚本，见 `docs/capability-sync.md`）。GitHub 仓库沿革：`carboncmdr/CapabilityManagerAgent` → 2026-11-05 改名 `carboncmdr/TeamToolkit` → 2026-11-11 改名 `carboncmdr/agents-infra`（旧 URL 均由 GitHub 自动重定向）。
- **已除名的 Agent（2026-10-31 用户决定）**：**Alfred**（DeviceStewardAgent，电脑管家）——用户要求「可以从名册中除名了，以后他的工作由 Kit 处理」；职责已并入 **Kit**（assistant），项目本体退役、不再作为活跃 Agent 维护；**本地目录已按用户 2026-10-31 要求删除**（`~/Developer/DeviceStewardAgent` 不再存在），GitHub 仓库 `carboncmdr/DeviceStewardAgent` 保留最新版为唯一源；原有子项目 ResourceMonitor 早已退役。
- **已移出名册的子项目（2026-11-02 用户决定）**：**xhs-mentor-scam**（原属 Gatsby / social-agent）——仓库含第三方个人信息（合同、私信截图、真实姓名、举报材料），按 2026-11-02 立的「团队项目必须 public、私有仓库不得入队」规则不能留在团队；保持 private 作为用户个人项目，`autosave.sh` 自动备份照常。GitHub 仓库 `carboncmdr/xhs-mentor-scam` 与本地目录 `~/Developer/xhs-mentor-scam` 均保留。要恢复为团队项目，须先拆分 / 脱敏敏感材料并转为 public。
- **已恢复登记的私有子项目（2026-11-12 用户决定）**：**NewsScoreStudy**（Mark 负责，私有远程 `github.com/carboncmdr/NewsScoreStudy`；本地目录 2026-10-31 删除、2026-11-12 重新 clone 为 `~/Developer/NewsScoreStudy`）——2026-10-31 曾移出名册；2026-11-12 重新登记为 quant-agent 的 private 子项目，名册只列项目名与链接、不介绍内容。
- **除名 agent 的本地副本处理口径（2026-10-31 用户立）**：除名的 agent 项目**本地目录一律删除、不在本地保留备份**——只要 GitHub 仓库是最新版即可（删除前先确认工作区干净、与 `origin/main` 同步，避免丢本地改动）。需要查阅时从 GitHub 取。
- **已取消 / 已退役的子项目（不再维护）**：GitComic、agent-team-playbook-src（Wright）；zcode-cli、zcode-vsce、cmux-launcher（Atlas）；channels-watch（Atlas，2026-10-17 退役）；ResourceMonitor（Alfred）；CyberRipple——本地项目资料删除，GitHub 远端仓库保留为存档（CyberRipple 原未建远端仓库，其组织总览内容已并入 `carboncmdr` 主页 README）。**blog 已于 2026-11-11 由 Kit 移交 social-agent（Gatsby）、恢复为活跃子项目**，见上方映射表。**turn-diff（Atlas，2026-12-27 用户决定撤销子项目）**：它只是一个 pi 的 slash-command，改为「直接改全局源码（`~/.pi/agent/extensions/turn-diff.ts`）+ agents-infra 镜像备份」的路径，不再作为独立项目维护；本地目录 `~/Developer/turn-diff` 与 GitHub 仓库 `carboncmdr/turn-diff` 保留为存档、不再更新，命令行 `turn-diff` 已停用。**android-cmux**（Atlas，2026-12-04 用户决定注销、不再维护）：Orca 的 Android 客户端（2026-11-17 建立），GitHub 仓库 `github.com/carboncmdr/android-cmux` 保留为存档、不再更新，本地目录 `~/Developer/android-cmux` 保留但不再维护。
- **dotfiles（Kit，2026-11-16 退役）**：内容整体迁入 agents-infra 的 `apps/`（理由：ghostty 与 cmux 是 agent 运行所依赖的终端，配置错了所有 agent 一起错，属基础设施）。软链目标随之改为 `~/Developer/agents-infra/apps/...`；仓库 `github.com/carboncmdr/dotfiles` 保留为存档、不再更新。

**名册同步（2026-10-26 用户立，硬性规定 + 工具强制）**：本文件任何改动——新增 / 删除 Agent 项目、子项目新增 / 删除 / 归属变更、Agent 迁机（宿主机归属变化）——必须**在同一批改动里**同步更新 `carboncmdr` 仓库（本机目录 `~/Developer/carboncmdr`，2026-12-15 起账号名与目录名一致）README 的名册表格，也就是「Subprojects (🌐 public · 🔒 private)」那张表（**英文 `README.md` 与中文 `README_cn.md` 两份都要改**，双语文档同步）。不是「下次顺手改」，而是和 registry 改动一起做完。

- **谁做**：名册归 Kit（assistant）负责，但**改动 registry 的那个会话有责任同批补齐**（或当场交给 Kit 处理），不得留到下一次。
- **名册实时同步、不再逐次询问（2026-10-31 用户立，修订）**：名册就是本文件两张表的公开镜像——registry 改了什么，名册就同批改成什么，**不用问用户、不用等确认**。描述语由 Kit 按仓库实际情况直接撰写：一句话说清「它是什么 / 解决什么问题」，不夸大、不写与仓库无关的内容、不泄露个人信息与凭证。
  - **例外**：用户对**某个具体仓库**有过专项指示的，从其指示。**目前没有例外**——`NewsScoreStudy` 已于 2026-11-12 重新登记为 quant-agent 的私有子项目（只列名与链接），allowlist 保持为空。
  - **修订说明**：本条取代 2026-10-26 的两条旧规矩——①「描述语要先问用户」；②「私有仓库默认放空不写」。用户原话（2026-10-31）：「carboncmdr公开名册必须实时同步全局注册表，这个不用问，下次自动同步。」所以**pi-team 的公开项目照常列名册**，不再默认豁免。
  - **私有项目同样列名册，但只写「项目名 + 链接」（2026-11-23 用户立，取代 2026-11-11 的「pi-alt-team 项目不列名册」）**：可见性不影响是否登记，只影响开发路径；私有项目**不介绍内容**（不写题目 / 数据 / 结论 / 客户 / 账户），也不需要逐个项目批准。
- **工具强制**：pi 端扩展 `~/.pi/agent/extensions/roster-sync-guard.ts`——某次工具调用写到本文件后立即比对，发现名册没跟上：改的是 Kit 会话就当场插话促其同批补齐；改的不是 Kit 会话就**在它自己的 process-tree 内新开一个 `pi -n Kit` 子会话**接手名册同步（原会话只弹一行通知，不把这个任务塞给与本次无关的 Chat 会话）；收尾复核只对「本会话自己写过本文件」的会话生效（2026-12-29 用户定，取代每轮跨会话兜底提醒）。判定逻辑在 `~/.pi/agent/patch/roster-sync/roster-sync-check.py`（registry 两张表 ↔ 两份 README 名册的集合比对，缺 / 多都报；也可手工随时跑：`python3 ~/.pi/agent/patch/roster-sync/roster-sync-check.py`）。
- **脚本查不到的部分靠人**：脚本只比「名字集合」，不查描述文字——措辞、口径、列举项的变化要手工同步。

- **子项目清单**：由各 Agent 项目在自己的 `AGENTS.md`（项目根、规则本体）中维护（须与上方「子项目映射」表保持一致）。新增 / 变更子项目时，同步更新映射表与对应 Agent 项目的「子项目清单」节。
- **边界**：本规则适用于「Agent 项目负责子项目」的情形；当前全部映射见上方「子项目映射」表。
