# 会话协作（细则）

> 本文件是全局 `~/.pi/agent/AGENTS.md` 的按需细则：agentCall、Leader / Worker、跨会话委派、会话收尾检查。
> 触发条件与红线留在 AGENTS.md；执行对应操作时读本文件。工具强制常驻，不因细则移出而放松。

### draft PR 只是 Worker 交付物：Leader 必须接着把它推到合并（2026-12-28 用户立）

- Worker 交活时开 **draft PR** 没问题（表示「还在 CI/未终态」）。
- **Worker 一回报完成，Leader 立刻接着做**：`gh pr ready <n>` 转正 → 开 `auto-merge`（或 checks 绿后直接合）→ 合并后视情况继续 bump / 发版 / 清本地 worktree。
- **不要停下来等用户回复**——等用户点头就等于把自动化链路掐断。整条链的终点是「合并 + 按规则发版」，不是「PR 开好」。
- 同时遵守「远端分支不删、本地 worktree 与本地分支清掉」的新回收规则。

### 任务完成后：分支 push 留存、本地 worktree 与分支清理（2026-12-28 用户立）

任务做完不再长驻本地：**把分支推到 GitHub 留存（可回溯排查）→ 删本地 worktree 与本地分支**，远端分支保留。

- 合并 PR 时**不要**顺手删远端分支（`gh pr merge --delete-branch` 的远端部分需避免，或合并后从本地重新推一份留存）——远端分支是唯一的回溯凭据。
- 本地清理：`git -C <主工作区> worktree remove <worktree>` + `git branch -D <分支>`；清理前确认该分支已 push 且工作区干净。
- footer 不再展示「已完成」的后台会话（长期占空间）：任务完成即视为可回收，回溯查 GitHub。
- 未完成 / 被暂停的任务保留 worktree，并在收尾汇报里说明原因。

### process-tree：前端进程为根节点的进程树（2026-12-29 用户改：由 session-tree 更名而来）

术语：树根称 **tree-root**（不再叫 chain root；环境变量 `PI_PROCESS_ROOT`，旧名 `PI_TREE_ROOT` / `PI_CHAIN_ROOT` 仅作兼容）。用户直接交互、**在前端渲染的那个 pi 进程是这棵 process-tree 的 tree-root（root node）**；这棵树里的其它进程都是它的节点，**统一叫 bg-process，不再分「后台任务」和「后台会话」**：

- **三类节点**（2026-12-30 增：等待回复也是 process）：① pi 会话（`agentCall` / `agentWake` 拉起，headless 运行，tmux 会话 `pi-<名字>`）；② 后台命令（`backgroundRun` 在 tmux 里跑的命令 `pi-bg-*`、`macminiRun` 的 `pi-mm-*`）；③ 等待回复（`agentCall` / `intercom` 发出后未回信，写成 `wait-<调用 id>.json`，`kind: "wait"`，字段 `{ root, session, peer, label }`；回信到达 / 超时撤销 / 失败 / 用户输入 / 会话退出时删节点）。层级不限、数量不限，也可以跨机器（在别的可用机器拉起，仍属同一棵树）。
- **同一棵树**：任意节点都可以 `agentCall` / `agentWake` 树内已有的任意节点，或拉起新节点（新节点自动入同一棵树）。
- **状态与判定**：每个节点在 `state/process-trees/` 里有一条记录（pi 会话按 sessionId、后台命令按 tmux 会话名、等待回复按 `wait-<调用 id>`；`{ kind, root, cwd?, tmux?, label?, session?, peer? }`，`kind` 取 `session` / `task` / `wait`，旧目录 `state/trees/` 只读兜底）。节点的 `root` 由拉起方通过环境变量继承，没有父节点的会话自成一棵树（root）。`agentCall` / `agentWake` 在联系前校验目标 `root` 是否等于自己的，不等直接拒绝。
- **清理边界（2026-12-28 用户立）**：后台会话清理（`tmux kill-session`、sweep）**只许清本树内自己拉起的节点**。**其它树的节点（tree-root 与本会话不同）一律不碰**，不归本会话管；**`NO ROOT`（解析不出 tree-root / 无节点记录）的也不能碰，必须等用户确认**——footer 的 `NO ROOT` 标签（红色字体）只是本会话视角下的解析失败兜底，不代表它是游离可清会话。后台命令（`pi-bg-*` / `pi-mm-*`）不属清扫对象（长跑就是正经工作）。
- **树间隔离**：**不能呼叫 / 唤醒其它树里的任意节点**。树由 root 唯一标定（root 就是那个前端渲染、与用户交互的 pi 会话）。理由：用户交给某个前端会话的任务集合，汇报也必须回到同一个前端，否则任务归属混乱。
- **footer（2026-12-29 口径，2026-12-30 改）**：每个前端会话只显示**自己这棵树里的进程**（后台命令 + 未完成的 pi 会话 + 属于本会话的 wait 节点），汇总行只有一句 `Background process(s) running: N. Please wait!`（等待回复不再另起一句，计入同一个 N），明细行统一 `* <标签> (<tmux 会话名 / wait 节点 id>)`——等待的行是 `* Waiting for <名字> response (wait-…)`；已完成的 pi 会话不展示（完成后分支 push 到 GitHub 留存、本地 worktree 与分支清理，需要时回溯）。
- **树的生命周期（2026-12-28 用户立）**：**root 没了，整棵树都必须关闭**——用户关闭 root 会话（前端渲染的那个）后，树里所有后台 pi 会话一并关闭，绝不允许留下没有 root 的残树挂在后端。实现两层：① root 会话退出时（session_shutdown 等）主动关闭本树全部 pi 会话节点；② 看门狗定期核对每个节点的 `root` 是否还活着（intercom 在线列表），root 不在就退出该节点。**后台命令不跟着死**（2026-11-16 立规：窗口挂了工作也不丢，重开 root 时由 `background-tasks` 收养）。
- **未定细节**（实现时确认）：headless 会话的命名 / 标识；跨机拉起时 root 如何随环境变量过 SSH；节点被手动清理后其子树是否自动重挂到 root。
- **不带 root 的后台进程禁止使用（2026-12-30 用户立，工具强制）**：没有 tree-root（`PI_PROCESS_ROOT` 继承而来）的会话，禁止启动任何后台进程——`backgroundRun`、`macminiRun` 的 `background:true`、`agentWake`、`agentCall`、`bash` 里自起 tmux 会话全部拦下。判据与 `agent-call.ts` 的 `session_start` 一致：环境变量继承到根就用它；在 tmux 里（`TMUX` 已设置）却没有继承到根 = 无根（不自立为根）；不在 tmux 里（前端直接跑的会话）= 自己就是根。**没有 AI 端逃生门**：根缺失说明进程树链路断了（典型起因：派单方本身是裸起的无根旧会话，见 2026-12-30 实测——cmux-projLeader 无根，它派出的 3 个 projWorker 全成 `NO ROOT`），只能回到带根的前端会话重新发起。**工具强制**：`~/.pi/agent/extensions/bg-root-guard.ts`（`session_start` 告警 + `tool_call` 拦截 + 每轮系统提示）。

### 会话收尾检查：负责的子项目仓库必须干净（2026-10-09 用户立）

每个 Agent 会话**结束任务之前**（向用户交付 / 收尾汇报之前），必须检查**自己负责的全部子项目仓库**是否干净；**不干净的全部要处理干净**才能收尾——不是只报告，也不是留给「下次自然提交」。

- **干净口径**：`git status --porcelain` 无输出（无未提交 / 未暂存改动、无未跟踪文件）；与远端无落后的未拉取分叉；本地领先的提交该推就推（经各仓库自己的 PR + CI 流程）。
- **检查范围**：该 Agent 负责的子项目清单——各 Agent 项目 `AGENTS.md` 的「子项目清单」节与全局 `~/.pi/agent/docs/agents-registry.md` 的「子项目映射」表（两者须一致）；**以及本次会话在项目里创建的 worktree**（`git -C <主工作区> worktree list` 查，用 `git -C <worktree 绝对路径> status --porcelain` 逐个核验——worktree 的工作区与暂存区跟主工作区完全独立，只看主工作区的 status 会漏掉未提交内容）。
- **worktree 怎么提交（2026-11-04 用户立）**：任务在 worktree 里做的，按仓库流程走 `/add` → `/commit`，**全部 git 命令带 `git -C <worktree 绝对路径>`**（不能 `cd`，也不看主工作区的 status / 暂存区）；本地 main 的对齐与发版在主工作区执行（详见 add / commit skill 的「worktree 场景」节）。worktree 分支属「非 main 分支」，自动触发照常生效。
- **处理方式**：按该仓库自己的流程处理——`/add` 预检 → `/commit`（该链条该 bump / 发版就照常走）；多仓库逐个处理；查不到、拿不准是不是在途 WIP 的，向用户说明后再动。**被 add-mode 或 commit-mode 暂停的仓库不适用本条**（任一暂停即跳过）：用户特意暂停了自动提交（多半在看 diff），保持原样、不催不提交，收尾时如实说明「这几个仓库被 add-mode / commit-mode 暂停，改动保留未提交」即可。
- **为什么**：零散改动会长期烂在各个工作区里（一次实测：22 个子项目仓库有 16 个不干净）。
- **顺带跑一次私有内容巡检**：`python3 ~/.pi/agent/patch/private-links/private-links.py check`（0 问题才算收尾干净；软链接断了 / 被替换成实体 / 新增了没登记的忽略文件都会报）。
- **`local main 落后 origin/main` 自动快进（2026-12-27 用户立，工具强制）**：`~/.pi/agent/extensions/git-status-guard.ts` 在 run 收尾做总结前，自动对「主工作区停在 main/master + 工作区干净 + 不领先 + 落后」的仓库执行 `git merge --ff-only origin/main`（只动已有的 `origin/main` 引用、不 fetch）；**这一条不再只是提醒**——剩下的（未提交改动、领先未推送、worktree 残留）才由会话自己处理。
- **工具强制**：pi 端扩展 `~/.pi/agent/extensions/settle-repo-check.ts`（`agent_settled` 钩子自动巡检本会话所在 Agent 项目的子项目仓库：发现不干净时通知用户，并就同一批不干净仓库向会话注入一次提醒促其处理；**只在本轮动过仓库（bash 含 git / write / edit 落在仓库内）时跑，无仓库活动最多每 10 分钟兜底一次**，2026-12-09 性能优化；底层调用 `~/.pi/agent/patch/settle-repo-check/settle-repo-check.py`）。
- **巡检提醒必须发给「相关会话」，不能无差别发给当前会话（2026-11-12 用户立，工具强制）**：残留 worktree、漏发版这类「不属于本轮任务」的提醒，发给恰好收尾的会话只会打断无关工作（实测：Gatsby 会话被报了两条 Kit 移交前建的 blog worktree）。**路由规则**：① worktree 的所有权由 `state/worktrees.jsonl`（append-only）记录——`worktree-name-guard.ts` 在放行 `git worktree add` / `move` 时写一条 `{ts, sessionId, cwd, repo, path, branch, source}`，`worktree-adopt.py` 建完 worktree 也写一条；② 巡检按路径反查最后一条记录，记录里的会话还**在线就经 pi-intercom 直接发给它**（记录里是本会话才 notify 本会话）；③ 记录不可用时找 cwd 恰好是该 worktree 目录的活跃会话；④ 都找不到 → **只写 `state/settle-repo-check.log`，不发 notify、不 triggerTurn、不写进会话消息**（agent_settled 每轮都跑，这条路再发消息等于换个方式继续打扰）；⑤ `session_start` 拍一份 worktree 路径基线，无所有权记录且会话开始前就存在的一律归入④的静默，不把历史包袱压给新会话。**任务归属跟改动人（2026-12-29 用户立）**：由某个会话的动作引发、但属于别的 agent 的后续任务（如谁改了 `agents-registry.md` 谁就得同步名册），在**该会话自己的 process-tree 内**新开负责方的 pi-session 接手（如 `pi -n Kit`），不以「兜底提醒」的形式塞给与本次任务无关的同名会话（`roster-sync-guard.ts` 已按此实现）。**不跟着收窄的两类**：dirty / unpublished 按本会话角色的管辖范围全量报——agentLeader 报自身项目 + 名下全部子项目，projLeader 报自身项目，agentWorker / projWorker 不报（2026-11-25 随角色重定义收窄：项目级收尾不是 Worker 的职责）。
- **边界**：只查「自己负责的」子项目仓库，不越界去动别人的仓库；临时产物仍放各自项目 `tmp/`（已忽略、不算不干净）；**开发流程中刻意留在工作区的在途改动**（如 dev-workflow 先行的测试产物）不适用本条——本条管的是「任务结束时点」的收尾状态，不是干活过程中的中间态。

### 会话间协作（agentCall：跨会话联系其他 agent）

需要其他 agent（另一条 pi 会话）配合时，用 `agentCall` 工具直接联系对方，不要人工传话、不要让用户中转。要点：

- **Leader / Worker 的定义（2026-12-18 用户重命名并拆分 Workers，**全队所有 Agent 的默认跑法**，取代 2026-11-25 版）**：角色只看两件事——**cwd 所在的项目** 与 **当前是不是停在 main 分支**（`main` / `master`）。主工作区被切到非 main 分支时同样按 Worker 算：角色看当前分支，不看目录是不是主工作区。
  - **agentLeader = Agent 项目主工作区的 main 分支**：权限最大——在全团队规则允许范围内，管理**自身 Agent 项目 + 它负责的全部子项目**：两者的 main（同一套 ff 同步纪律）、全部分支与 worktree，以及建树、派单、合并 PR、发版、收尾。
  - **projLeader = 子项目主工作区的 main 分支（旧名 subLeader）**：只管**自身项目**——local main 的 ff 同步、从自身 main 拷出任务 worktree（含建 / 删）、把任务派给 projWorker、按全局工作流合并自身项目的 PR、发自身项目的版、回收自己的 projWorker。对上级 Agent 项目与 sibling 子项目**只读**。
  - **agentWorker / projWorker = 项目的非 main 分支 worktree**：Agent 项目的 worktree 叫 agentWorker，子项目的 worktree 叫 projWorker，行为相同（未登记目录 / 家目录里的会话也算 Worker，但没有项目身份，只能写共享区）；只干**当前 worktree** 里的具体活（读代码、改代码、跑测试、`/add` → `/commit` → push 自己的分支 + PR），干完向派它的 Leader 汇报；**不碰 local main、不建删 worktree、不合并 PR、不发版、不写当前 worktree 以外的任何项目**。
  - **权限蕴含关系**：agentLeader ⊃ 名下每个子项目的 projLeader ⊃ 该项目的 projWorker。agentLeader 可以直接在子项目 worktree 里做事（dev-workflow 的「Leader 出测试」即如此），也可以把子项目任务派给 projLeader / projWorker；projLeader 要改上级 Agent 项目或 sibling 子项目时，走 `agentCall` 求其负责人、或在对方仓库建 Issue，不自己上手。
  - **呼叫协议（2026-12-18 用户立，工具强制）**：子项目会话按 `<项目名>-projLeader` / **`<项目名>-projWorker-<编号>`** 命名，**不用负责人名字**（2026-12-27 补：Worker 名字必须带编号，见下「命名」条）；只能 call 「自己负责的项目」的 projLeader / projWorker。**别人的子项目不直接 contact**——要它变就 call 它的负责人（该 Agent 的 agentLeader，在 Agent 项目根），把要改的东西说清，由负责人建 worktree 并派 `<项目名>-projWorker-<编号>` 干活。违反时 `agentCall` / `agentWake` 直接拒绝（按 cwd 判本会话项目身份 + 注册表归属）。
  - **local main 只有一种改法**：任何 Leader 改自己 local main 都只能 `git fetch` + `git merge --ff-only`（在主工作区执行）；不产生 main 提交、不直推 / 不强推、不 reset / rebase / cherry-pick。远程 main 一律走全局开发工作流（分支 → push → PR → CI auto-merge → 本地快进）。
  - **任务从 main 拷出**：Leader 做任务一律先 `git worktree add ../<仓库名>-<事项> -b <分支>` 从最新 main 拷出任务专项 worktree，任务只在该 worktree 里做；派单时把该 worktree 的绝对路径作为 `dir`。projLeader 的任务同样从**自身 main** 拷出，不借用上级或 sibling 项目的 worktree。
  - **无主项目禁止入队**：团队内不存在没有 Agent 负责的非 Agent 项目；新增非 Agent 项目必须先登记为某个 Agent 项目的子项目（`docs/agents-registry.md` 映射表 + Agent 项目 `AGENTS.md`），否则不得入队。
  - **命名（2026-12-27 修订：Worker 必须带编号）**：Agent 项目的 agentLeader / agentWorker 用 `<Agent 名>`（多会话用 session-id 区分）；子项目的 projLeader 用 `<项目名>-projLeader`，**projWorker 用 `<项目名>-projWorker-<编号>`**（如 `cmux-projWorker-1`、`cmux-projWorker-2`，编号从 1 递增、同项目内不重复）。为什么：`agentWake` / 同名唤醒只认名字，两个同名 Worker 并行时会把消息或唤醒打到错的会话上（实测遇到）；编号让名字自带区分，**跨会话联络仍一律用 session-id**（编号只是名牌）。`agentCall` / `agentWake` 已放行 `<项目名>-projWorker-<数字>` 形态。
  - **生命周期**：Worker 干完即清（派它的 Leader 负责 `tmux kill-session -t pi-<名字>`）；projLeader 由 agentLeader 或用户按需启动 / 关闭。
  - **汇报链路**：Worker → 派它的 Leader（projLeader 或 agentLeader）；**agentLeader 与 projLeader 都可以直接向用户汇报**——用户找的是哪个 Leader，就由哪个 Leader 汇报，不强制经上级中转。Leader 消化核对后再汇报，不直接转发 Worker 原文。
  - **简单任务不分发**：Leader 自己能做完的小修 / 一次性查询直接做；跨项目的修改仍交对应项目的 Leader / Worker，不越界。
  - **项目级旧表述**：各项目 `AGENTS.md` 里若还写 2026-11-25 之前的旧口径（subLeader / 统一叫 Worker / 子项目会话用负责人名字），**以本节为准，但不得自己去改别人的项目文件**——按下方「跨项目改动只能走负责人」办理，由该项目自己的 agent 建 worktree、派 agentWorker 改。
  - **术语口径**：其它文档 / skill 里未加限定的「Leader」指该项目的负责 Leader（Agent 项目 = agentLeader，子项目 = projLeader），不再特指「Agent 项目会话」；「Worker」分 agentWorker / projWorker，一律按本节定义（当前 worktree 的会话）。
- **跨项目改动只能走负责人（2026-12-18 用户立，硬性）**：Agent 项目由各自的 agent 自己管理——**任何 agent 都不得修改其它 agent 项目的任何内容**（代码、`AGENTS.md` / `.pi/` 下的规则文件、CHANGELOG、TODO 均在内），没有「接触时顺手改」的例外。确实需要它变：`agentCall` 那个 agent（Agent 项目根），说清要改什么，由它建 worktree 并 call 它自己的 `agentWorker` 去改；本会话只上报偏差、等对方改。子项目同理：走它的负责人，由负责人建 worktree 并派该子项目的 `projWorker`。**工具强制**：`~/.pi/agent/extensions/project-write-scope-guard.ts` 对 `write` / `edit` 的目标路径按注册表判归属，落在别人项目里直接拦下并给出「call 谁」；`bash` 里的写命令无法可靠解析，仍靠本条文本规则 + 人工审。
- **自动唤醒**：`agentCall` 会先检查目标会话是否在线；**不在线时用 `dir` 参数自动启动对方会话**，等它注册后再发消息。因此调用时尽量带上 `dir`。`dir` 允许四类：Agent 项目根（main → agentLeader）/ Agent 项目的 git worktree（agentWorker）/ 已登记子项目根（main → projLeader）/ 子项目的 git worktree（projWorker）——按 `~/.pi/agent/docs/agents-registry.md` 校验、按目标目录当前分支判角色，其它目录会被拒绝；子项目会话名必须是 `<项目名>-projLeader` / `<项目名>-projWorker-<编号>`，且只能由负责它的 Agent（或该项目自己的会话）联系。
- **两种模式**：只需要对方知晓用 `mode: "send"`（以本会话身份发送、立即返回）；需要对方答复才能继续干活用 `mode: "ask"`（阻塞等待回复，默认超时 2 分钟，可用 `timeout_ms` 调整）。只想提前把对方会话拉起来，用 `agentWake`。
- **消息自带背景**：对方看不到本会话的上下文与对话历史，消息里要把背景、目标、期望对方做什么写完整。
- **联系不上不硬等**：`ask` 超时或唤醒失败时，如实向用户报告「暂时联系不上 XX」，不无限重试、不静默卡住；可改用 `send` 留言、或等对方上线后再联系。
- **会话命名约定**：Agent 项目的会话用 `pi -n <Agent 名>`（人格名，与注册表一致）；**子项目的会话用 `pi -n <项目名>-projLeader` / `pi -n <项目名>-projWorker-<编号>`**（如 `cmux-projLeader`、`cmux-projWorker-1`）——**不用负责人名字**（子项目会话不叫 `Atlas`）。同一个 Agent / 同一个子项目允许同时开多个会话、共用同一个名字（Agent 项目主工作区开 agentLeader、Agent 项目 worktree 开 agentWorker、子项目主工作区开 projLeader、子项目 worktree 开 projWorker），此时「**名字 + session-id**」才能唯一确定一个会话：`intercom list` 会列出每个会话的 session-id（短前缀即可唯一定位），`intercom` 与 `agentCall` 都支持按名字或 session-id 指定目标。已在运行的会话可用 `/alias <名字>` 补设。**每个 Agent 只能直接 call 自己负责的项目的 projWorker / projLeader**；其它 Agent 负责的子项目一律先 call 那个 Agent 的 agentLeader，由它建 worktree 并派 `<项目名>-projWorker`。
- **全局规则改动涉及多个项目内部文件时，按项目归属逐个 `agentCall` 对应 agent 完成各自的改动（2026-11-25 用户立）**：全局规则（角色定义、工作流、模板、约定）一变，全团队多个 Agent 项目与其子项目的 `AGENTS.md` / `.pi/APPEND_SYSTEM.md` 往往要同批更新。**不要只改全局、把项目级遗留挂起，也不要跨项目直接改别人的文件**——按项目归属拆开：本会话自己的项目自己做；其它项目逐个 `agentCall` 到对方的 Agent 项目根（agentLeader），消息里写明「哪些文件、哪段旧口径、新口径是什么、改完走各自项目工作流（worktree → /add → /commit → PR → 合并 → 对齐 local main）」。派单前先用「子项目映射」表列出每个 Agent 名下的项目，避免漏项；对方完成后只核对结果、不转述过程。
- **常设授权：其它 agent 仓库有待提交内容 → 自动委派（2026-10-04 用户立）**：检查到或得知任何 agent 项目的仓库有该提交却未提交的内容（工作区脏、暂存区有未提交内容等），**直接 `agentCall` 对方、由它用自己的 `/add` → `/commit` 流程处理**，不要拿这个问题去问用户——用户原话「每次检查到或者得知其它 Agent 的仓库有需要 commit 的内容就自动 call 这个 agent 使用 /add skill 或 /commit skill 处理一下，不要每次都问我」。授权边界：只允许「委派对方按它自己的 skill 流程提交」，**不得由本会话替对方仓库执行 git 写操作**；对方的 `/add` 预检、敏感扫描、cache 检测、发版链等安全阀照常生效；对方 /add 预检出现「需人工过目 / 不建议入库」时照旧停在 add 阶段、由对方报告用户。
- **后台会话用完即清、不活跃即清（2026-10-04 用户立）**：用户**看不到 tmux 后台会话**，「后台会话对他而言等于不存在」——所以不要让它长期挂着。
  - **用完就清**：`agentCall` / `agentWake` 拉起的会话，使命完成后**主动关闭**（`tmux kill-session -t <会话名>`），不留常驻隐形进程；下次需要时 `agentCall` 会自动重新唤醒（代价只是一次启动）。
  - **不活跃就清**：空闲 ≥ 30 分钟的列清单提示，≥ 6 小时且无人在看的自动清掉（与 `session-sweep.ts` 的 `AUTO_KILL_IDLE_MIN=360` / `NOTIFY_IDLE_MIN=30` 一致）。「无人在看」= `tmux list-panes -a -F "#{session_attached}"` 为 0、且 `tmux list-clients` 为空；「空闲」= 该会话的记录文件 `~/.pi/agent/sessions/<cwd-slug>/<时间戳>_<会话ID>.jsonl` 的 mtime 距今 ≥ 30 分钟（记录文件的 slug = cwd 去掉首尾斜杠后 `/` 换 `-`、首尾各加 `--`）。
  - **不能自作主张清的**：用户自己终端里的 pi 进程（`ps -o tty=` 显示真实 tty、不在 tmux 里）；记录文件 30 分钟内有更新（正在干活）；处于活跃工作流里等反馈（先问用户一句再动）。
  - **用户终端里的会话（前台）一律不许用命令关闭（2026-10-04 用户立）**：用户终端窗口里的 pi 会话他能看见、由他本人操作——禁止用 `kill` / `pkill` / `killall` 直接杀 pi 进程，也禁止 `tmux kill-server`（会把用户的 tmux 会话一起端掉）与 `tmux kill-session` 指向非 `pi-` 名字的会话；关闭后台会话只能用 `tmux kill-session -t <pi-名字>`。已配套工具强制：pi 端 `session-guard.ts`（无标记一律 deny）。
    - **说明（2026-10-29 用户澄清）**：「只允许杀 `pi-` 前缀的会话」是**实现判据**（当时为了把这条写成代码判断而加的工具层概括），**不是用户原话**；用户的本意是「别动我在终端里开着的会话」。
    - **配套源头规范（2026-10-29 立）**：既然判据靠前缀，**agent 自己创建的 tmux 会话一律用 `pi-` 前缀命名**（如 `pi-build`、`pi-test-et`）。这样「`pi-` 前缀 = agent 建的、其它 = 用户建的」才成立：agent 能清理自己建的东西，又不会误伤用户。反过来，agent 若忘了加前缀（如 2026-10-29 建了 `mmt-et4`），该会话就会被当作「用户的」保护起来、自己也清不掉。
  - **清扫方式（2026-10-04 用户定：不挂系统定时器）**：改成「**agent 干完活收尾时顺手跑一次**」——已工具化为 pi 端扩展 `session-sweep.ts`（`agent_settled` 钩子自动巡视）：空闲 **≥ 6 小时**的明显僵尸自动清掉；**30 分钟 – 6 小时**的只列清单提示、**不自动杀**（很可能是刚用完或在等工作流反馈，误杀代价大）。要停就删/禁该扩展。
  - **脚本安全阀（2026-10-04 用鲜血换来）**：`session-sweep.py --kill` 在「`--idle-min < 10`」或「候选 > 3 个」时**拒绝执行**，除非显式 `--force`。背景：当日为测 kill 路径跑了 `--idle-min 0 --kill --kill-unknown`，把无客户端附着的会话（含正在跑提交流程的、在等工作流反馈的）一并清掉——要批量清先干跑看清单，再带 `--force`。
  - **工具化**：`~/.pi/agent/patch/session-sweep/session-sweep.py`（默认干跑、`--kill` 才真删）可做定期巡视；查列表 `tmux list-sessions -F "#{session_name}" | grep '^pi-'`。
- **等待回复 / 后台进程运行期间由 `~/.pi/agent/extensions/agent-wait-banner.ts` 在 footer 用红色字体提醒**：汇总行 `Background process(s) running: N. Please wait!`（bg-task 与 bg-session 统一叫 bg-process）＋ 明细行 `* <标签> (<tmux 会话名>)`；有具名等待对象（ask 超时后仍在等回信）时另起一句 `Waiting for <名字> response...`（多个用逗号并列）。还有未完活动（send 待回信 / ask 阻塞中 / ask 超时后等回信 / 本 process-tree 的 bg-process 在跑）即显示，活动结束即撤。send 类委派在消息里写明「无需回复」即不点亮；上限兜底：send 窗口 15 分钟（`PI_WAIT_BANNER_TTL_MS`）、ask 超时后的等待窗口 60 分钟（`PI_LATE_WAIT_TTL_MS`）；后者不被用户输入清除，只在收到 intercom 回信或超上限时撤（2026-12-16 用户要求：超时后最容易误以为没事了把窗口关掉）。**没有该机制的场景**（如扩展被关）由 agent 在阶段性汇报首行手写同一句、用 `\x1b[1;31m…\x1b[0m` 包裹；确认全部回复到齐的汇报才不带，拿不准就带。
  - **为什么**：阶段性汇报写得太像总结报告，用户不细看会以为任务全部完成（曾因此在等回执期间差点关掉会话）。

