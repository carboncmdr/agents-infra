# 规则沿革与由来（按需读）

`AGENTS.md` 只写当前生效的规则；本文件保存**规则的由来**——当初解决什么问题、踩过什么坑、为什么这么定。
写规则、改规则前先在这里查有没有相关历史，避免重复入坑。

按 AGENTS.md 的章节顺序组织。

---

## Language

### 币种为什么从 `US$` / `HK$` 改成 `USD` / `HKD`（2026-12-15）

- **沿革**：2026-11-04 用户先要求「遇到美金就写 `US$` 而不是裸 `$`」（避免被读成港币），于是规则定为「美元 `US$` 或 `USD`、港币 `HK$` 或 `HKD`、禁止裸 `$`」。
- **为什么再改**：`$` 这个字符本身就是歧义源——两种币都用它，只能靠前缀区分，排版上又多一个符号；`US$` 与 `HK$` 在等宽字体、终端输出、表格里还容易被拆行或误识别。用户 2026-12-15 定调：「涉及货币单位的时候不要用 `$` 这个符号，而是用字母 D 代替」——两个币种的三字母代码恰好都以 D 结尾（`USD` / `HKD`），统一成「代码 + 空格 + 数字」就没有歧义了。
- **为什么不直接删成 `USD` / `HKD` 两字母**：`US` / `HK` 是国家代码、本身不表示货币（`US` 也可能是美国、`HK` 是香港），三字母 ISO 4217 代码才是货币标识。
- **为什么工具强制只拦回复、不拦文件**（`extensions/currency-guard.ts`）：历史文档与外部引用里出现 `US$` 是合法的，硬拦落盘文件会误伤；回复里的 `US$` / `HK$` 是纯机械可改写的，直接改掉最省事。

## 项目许可证与版权声明

### 判据为什么是「谁消费它」

2026-11-08 讨论后确立：看产物的**功能性**而不是格式。

- `AGENTS.md` 虽然也是 `.md`，但它是加载进 LLM 上下文、约束 agent 行为的指令，与源码等价——同类的 `tsconfig.json`、`Dockerfile`、`Makefile` 全是纯文本，从来没有人说它们不是软件。
- 拿不准时重新建再问的代价，远低于选错后重写 git 历史。

**为什么软件不用 CC、文档不用 MIT**（两个方向都有硬理由）：

- Creative Commons 官方**不建议**将 CC 许可证用于软件：CC 许可不含专利授权条款、无源码分发要求、与现有软件许可证组合时兼容性复杂。拿 CC 覆盖软件项目是违背许可方自己的指引。
- MIT 原文授权对象是 `this software and associated documentation files`，对纯文字作品是「用语错位」；而且 MIT 只强制「保留声明」、不强制「以指定方式署名」，拿不到文字作品最在意的「转载注明出处」。

### 版权行为什么这么写

- **写 `carboncmdr` 而不是真名**：笔名在法律上与真名效力相同（《著作权法》第十条署名权允许署笔名），而 handle 唯一性更强、可通过账号控制权自证、且写进公开历史后不暴露真实身份。真名只在「作品自愿登记」与「诉讼」两个场景下于官方系统内使用，清除只能重写全部历史 + force push。
- **为什么带 `and contributors`**（2026-11-09 立，取代 2026-11-08 的「不写」）：向潜在贡献者释放「项目欢迎贡献、且承认贡献者权利」的信号；它不构成著作权转让，只是对「存在多元权利主体」的承认。主体 `carboncmdr` 写在前面，即使未来贡献者身份未定，声明仍能落到一个具体的法律主体上。
- **为什么不写主页链接**（2026-11-09 立，取代 2026-11-08 的「尖括号内放主页 URI」）：可追溯信息由仓库 URL 与 git 提交历史承担（提交记录带时间戳、不可伪造）。
- **为什么禁止 `All Contributors`**：它没有可以落地的法律主体；`carboncmdr and contributors` 以真实个人为先导主体，能落进《最高人民法院关于审理著作权民事纠纷案件适用法律若干问题的解释》（法释〔2002〕31 号）第七条所称「署名的自然人」，拿到「署名即视为权利人」的举证推定；`All Contributors` 是纯集合、无主体，落不进上述主体范围，且不含任何可追溯标识。两者看着像，法律效果差很多。

### CONTRIBUTING 为什么两条都要

只写「贡献者保留版权」→ 项目拿不到合法的分发许可（版权行声称 `and contributors`，但没被授权用他的代码）；只写「贡献按项目许可授权」→ 贡献者会担心权利被拿走，反而降低贡献意愿。

版权行改成 `carboncmdr and contributors` 之后，如果不把这两件事写清楚，就会出现「声明说有多元权利主体、但没人知道各自是什么权利」的空档——既是对贡献者不诚实，也给项目埋下权利瑕疵。

### CC BY 4.0 的 LICENSE 为什么必须是纯全文

2026-11-11 实测三版对照：版权行放顶部 → GitHub licensee 识别为 `Other`；版权行改到全文末尾 → 仍 `Other`；纯官方全文 → `cc-by-4.0` ✅。对照 `microsoft/autogen` 与 `EbookFoundation/free-programming-books` 两个仓库，也都是纯全文。

只写一句「详见链接」同样识别失败——必须放全文。

### 内容型项目的脚本为什么不必提

2026-11-12 用户原话：「代码不强调，不是重点，以后 CC BY 4.0 许可的内容都不用强调代码的问题，代码只是附属物。」

自检一句：**读者会为了这些代码来这个仓库吗**？答案是「不会」，就不要提代码。

### fork 为什么必须分清两层

fork 项目最常见的两类法律事故：

1. 把自己的许可证覆盖到上游代码上——直接违反上游许可、同时让自己失去合法使用权；
2. 上游的著佐权传染了自己新写的代码却不自知（GPL 场景下公开分发却标成 MIT，即违约）。

两类都靠「先看上游许可证、该继承就继承」避免。MIT 的 `The above copyright notice … shall be included in all copies` 就是保留原版权行的义务，删了或改成自己的名字就直接违约。

### 存量项目为什么也要核许可证类型

2026-11-11 修订，起因 blog 事故：2026-11-08 之前建的项目**不是**「本就都是 MIT、正确」——当时的表述把「存量」误当成了「都是软件」，于是文章型项目 blog（2021 年建、主体是博客文章）一直挂着 MIT 无人发现，直到被用户当场指出。

正确口径：**性质决定类型，建得早不改变性质**。

---

## 开发流程：worktree + PR

- **为什么开工先建 worktree**：同一工作区被多个会话同时写会互相污染（2026-11-02 立规的直接起因）。
- **为什么 strict（分支最新）是必须的**：非 strict 时，PR B 可以拿「旧 main」上通过的 CI 直接合并——PR A 刚合进 main 的新测试从未在 B 上跑过，回归防护网就漏了。strict 保证每个 PR 的 CI 都跑在「最新 main + 该 PR」的合并结果上。
- **存量补齐记录（2026-11-03 同日）**：用户追加要求「28 个不合规的仓库也统一执行最新标准」；全团队 37 个仓库（18 个 Agent 项目 + 19 个子项目）已 100% 合规，其中 26 个补了统一的 `validate`（仓库卫生 + 语法检查），2 个已有 CI 的直接挂上现有检查。
- **为什么「文件开着也照常搬运」**：旧规则把保护提前到了无副作用的动作上，会形成死锁——文件一直开着 → 改动永远搬不走 → local main 永远无法快进（实测：公告发了 v1.5.0、本地主工作区还停在 v1.4.0 两天）。

## 提交与暂停开关

- **裸 commit 的代价（2026-11-11）**：当天绕过 `/commit` 三轮（拆文章、登记子项目、补规则各一次），其中一轮因此漏了发版、靠 `settle-repo-check` 事后兜底才发现。漏发版只是可见后果，漏掉敏感扫描是永久的。
- **暂存区红线由来**：原规矩是「暂存区完全由用户亲自 `git add` 把关」，2026-09-22 升级为「gitleaks + AI 语义扫描双引擎预检 + 可疑项人工确认」——把关方式升级，不是取消。

## 版本发布状态

曾因轻信 `git log` 快照（「bump to X」），把改动塞进已发布条目而被纠正——所以判发布状态必须实测 `gh release view`。

## 团队结构

- **agent 数量的变化**（21 → 15）：2026-10-26 注销 Hermes；2026-10-31 除名 Alfred 与 Tinker；2026-11-05 注销 Prometheus（项目降级为普通项目、归 Kit，2026-11-11 更名为 agents-infra）；2026-11-13 除名 Hopper（测试定义权并入 Atlas / dev-agent）；2026-11-18 取消 cuAgent（computer-use 能力迁入全局）。
- **为什么 Agent 项目与子项目的 AGENTS.md / .pi 完全拆开**（2026-11-08 用户原话）：「二者的 AGENTS.md 和 .pi 目录之间应该完全无关才比较合适，只需要放本项目真实需要的项目规则和 .pi 目录下的工具文档或配置」。拆的直接证据：那份跨仓库引用九成是空的（Atlas 名下 8 个子项目引用的目录根本不存在），真带过来的少数几个还常常不搭（Chat 类技能出现在配置文件仓库里），属于噪声而非资产；两层压在同一个符号上只能靠「只允许追加、不许重述」的纪律压着，而那条纪律本身就说明两层混在一起有事。

## Skill 编写纪律

**description 1024 事故（2026-11-03）**：这条早就写在 `skills/skill-creator/SKILL.md`（「hard gate——量它，别凭感觉」），但同一个错反复犯——实测 `add` 1069 字符、`commit` 1111 字符双双超限。用户原话：「下次改 skill 的时候记住不要超过 1024 characters，记不住就工具强制」。

## 规矩必须配套工具强制

立规几分钟就被违反的实证：「远程禁复用窗口」立规后，转头就用了 `open vscode://` URI。

## 工作规则

- **后台进程必须进 tmux**（2026-11-16 用户原话）：「在启动后台进程的时候所有后台进程都必须在 tmux 里面运行，这样保证工作不丢（即使当前前台窗口挂了）」「不论是本机还是远端算力机，后台进程都要在 tmux 里面运行」。
- **`.pi/` 只放该目录主人要读的东西，三条理由**：① 该目录会随模板重建 / 换指向整体重置（历史上这里挂过 `../<Agent 项目>/.pi` 软链接），`core.hooksPath` 指过去就失效，而 git 遇到不存在的 hooks 目录不报错、直接跳过所有钩子，保护无声消失；② 启动会扫 `.pi/` 下固定名字做迁移检查（实测 `.pi/hooks/` 被当成「已废弃的旧版钩子目录」，每次启动弹警告并要求按任意键）；③ 重建项目配置 / 换 worktree 会把混进去的东西带走。
- **扩展语法事故（2026-11-04）**：`macmini-use/index.ts` 在模板字符串里写了未转义的反引号，导致 2026-11-05 一整天 pi 起不来。
- **cmux 立规起因（2026-11-09）**：AI 让用户「在 VSCode 里确认 README 渲染效果」，而他的工作环境早已是 cmux。用户原话：「团队整体工作流在任何时候以后都不使用 VSCode……只要碰到需要 VSCode 的时候就考虑能不能在 cmux 里面实现同样的功能。」
- **焦点规矩起因（2026-10-14）**：AI 为排查 codef 故障在本机反复置顶窗口、开菜单、点平铺项，连续打断用户操作。用户原话：「本机焦点禁止抢夺」「以后也是一样」；当晚又澄清「你可以跑抢焦点的程序，前提是拿到我的授权」。同晚还发生一次：AI 在用户正看别的东西时 `open` 了 tokenplus 页面抢走焦点，原话「下次不要帮我打开网页页面，给我链接就行」。
- **computer-use 沿革**：2026-10-08 曾决定彻底弃用（组件全清）；2026-10-09 恢复但限定只有 cuAgent 能用（项目级 MCP + ssh 到远端机）；2026-11-18 取消 cuAgent、把能力装进全局。
- **xpilot 立规起因（2026-10-27）**：AI 为「逐节点验证老虎白名单」用 `xpilot stop` + `xpilot start` 把 6 个节点挨个切了一遍、共停起 7 次，等于把本机出口掐断若干分钟。用户原话：「你关了 xpilot 你自己也断了知道吗！」
- **密码库为什么不能碰**：文件同步会把本机删除传到对端（本地删一下 = 手机和 Mac 同时失去数据，只剩对端 `.stversions` 里的归档可救）；用户对此明确提过担心。

## 会话间协作

- **等待提醒为什么存在（2026-10-09）**：阶段性汇报（已委派 / 已清尾 N 个 / 还剩几个）写得太像「总结报告」，用户不细看会以为任务全部完成——当天实测：用户在等 Atlas / Hermes 回执期间差点关掉会话。
  - 2026-10-11 重做：位置从「消息首行横幅 + 编辑器 widget」改为 footer 状态行，修掉旧版「回信到达后 send 窗口永不关闭」与「输出完提醒残留」。
  - 2026-12-27：footer 除了 `Background task(s) running: N`（backgroundRun 后台任务）外，也统计并显示 `Background pi session(s) running: N`（其它仍在运行的 tmux `pi-*` 会话，排除 `pi-bg-*` 与自身）——用户要求后台 pi-session 也要在下方提示；工具命令同时统一改小驼峰（`backgroundRun/List/Stop`、`macminiRun/Status`、`getGoal/createGoal/updateGoal`、`agentCall/agentWake`）。
  - 2026-12-28：用户立「footer 里的 background task 必须写清具体是什么任务（像分支 / worktree 命名那样），多个并行就多行；pi-session 本身不算 task」。实现：`backgroundRun` 的 activity 事件带上各任务 `label`（没给就退到命令前 60 字）；`agent-wait-banner` 用编辑器下方小部件逐行列 `Task: <label>` 与 `Session: <worktree/目录名> (<会话名>)`，状态行保留汇总。


  - 2026-10-12 定调：「没有真实待办，提醒就不应该存在，要主动判断出来、主动撤销」——据此加「无需回复」标记与 send 窗口 15 分钟上限。
  - 2026-12-04 用户改样式：footer 文案统一英文，不再用红方块 emoji 填充（太占空间），改红色字体。
- **`pi-` 前缀的真实含义（2026-10-29 用户澄清）**：「只允许杀 `pi-` 前缀的会话」是实现判据（当时为了把这条写成代码判断而加的工具层概括），不是用户原话；用户本意是「别动我在终端里开着的会话」。
- **清扫脚本的安全阀是踩出来的（2026-10-04）**：为测 kill 路径跑了 `--idle-min 0 --kill --kill-unknown`，把无客户端附着的会话（含正在跑提交流程的、在等工作流反馈的）一并清掉。此后加了「`--idle-min < 10` 或候选 > 3 个必须 `--force`」的硬阀。

## 跨机协作

- **两档名单的立规起因（2026-11-11）**：Atlas 为了让 cmux 的 Worker 在远端算力机上跑起来，自行测了一圈 provider（coding-plan 订阅无效 / dashscope 欠费 / zai 套餐到期），最后给 7 个 Worker 指定 `deepseek/deepseek-flash` / `deepseek-v4-pro`，走了 `~/.pi/agent/auth.json` 里登录的 **DeepSeek 官方付费 Key**（约 1,284 次请求、输入约 137 万 + 缓存读约 2.7 亿 token），并把「带 `--model deepseek/...` 起会话」写进了 `macmini-use` skill——等于把擅自花额度固化成默认做法。两档名单 + 守卫就是为了从根上消除「远端没有统一可用模型」这个借口。
- **不再保留常驻会话（2026-11-12）**：原「值班会话 + duty 守护 + session-link 链式重启」已停用——`com.xhq.pi-duty` 卸载、plist 改名 `.disabled`、`duty.conf` 清空（备份 `duty.conf.bak-20261112`）、`extensions/session-link.ts` 改名 `.disabled`；原有 5 个常驻会话（主会话 / Mark / Mark-Intraday / Mark-Swing / Mark-gridtrader）已全部停止。`patch/session-link/` 保留作历史、不再被调用。
- **Mark 迁机史**：2026-10-17 整体迁出本机；2026-10-26 由用户拷回本机，`~/Developer/` 即权威源。
- **远端机的 git 权限**：旧「严格只读」守卫（`extensions/git-readonly-guard.ts` + `core.hooksPath` 只读钩子）是为了防「`.git` 被双向同步、两台机器同时写而损坏」；2026-11-05 项目目录不再同步、`.git` 各自独立后撤除（38 个仓库原地 `fetch` + `reset --hard origin/main` 转正）。

## 会话收尾检查

**2026-10-09 实测**：全队 22 个子项目仓库有 16 个不干净，其中 Atlas 名下 8 个只挂着上一轮同步改动未提交。

## 2026-12-09 规则清理（过期内容迁出）

- **VSCode 升级路径已删除**：全局「发布」节原写「下载 vsix → `code --install-extension`」，而 VSCode 2026-11-09 已退役、该命令被 `vscode-retire-guard.ts` 硬拦——规则自己推荐了被自己禁止的动作。现只保留「默认 GitHub Release」。
- **VSCode 扩展停止维护（2026-12-09 用户决定）**：`ghostty-launcher`、`mp4-player` 转入归档，不再修 bug / 发版；`vscode-copy-anywhere` 同日停用归档（launchd 服务已停、plist 改名 `.disabled`）。它们是 VSCode 专属产品，日常环境已切到 cmux。
- **VSCode「过渡期保护条款」删除（2026-12-09）**：原文含「杀 VSC 进程前必须先问」「远程连接强制 `--new-window`」两条，立规于 2026-11-09 退役过渡期；现过渡期结束，规则删除，`vscode-retire-guard.ts` 的启动拦截保留（防误启动）。
- **`vsce-install` skill 已删（2026-11-09）**：VSCode 退役后不再需要装扩展的 skill；原「存量扩展照常维护」条目随之改为归档（见上）。
- **「CC 钩子已硬拦截」「两端同步」只是历史记录（2026-11-11 定）**：新写文档不再出现这类表述，也不要照着做；保留这条沿革即可。
- **duty / session-link 停用（2026-11-12）**：细节见本文件「跨机协作」节；`docs/operations/machine.md` 里的叙述已删，避免规则正文背历史。

## 2026-12-26 `~/.agents/` 守护退役

- **用户决定彻底解锁 `~/.agents/`，不再上锁**。起因：团队基础设施迁移到 Orca（ADE），Orca 的 skill 安装器要把自带 skill 写到共享的 `~/.agents/skills/` 再链进各 agent——`uchg` 锁使安装全部判为 `unwritable` 而跳过。
- 已做：`state/agents-guard/policy.json` → `"immutable": false`；`chflags -R nouchg ~/.agents`；LaunchAgent `com.carboncmdr.agents-dir-guard` bootout 且 plist 移入 `patch/_retired/agents-dir-guard.plist.disabled`；pi 扩展 `extensions/agents-dir-guard.ts` → `agents-dir-guard.ts.disabled`；`AGENTS.md` 对应节删除，`docs/operations/safety.md` 该节加退役说明。
- 保留：`patch/agents-dir-guard/` 的脚本与快照仍在本机，需要时可 `install.sh` 重新装回、把 `immutable` 改回 `true`。
- 注意：`~/.agents/` 从此是**普通可写目录**，其下内容不再受内核级保护；原先「只允许 cmux / ghostty / pi / orca 写入」的约束作废。

## 2026-12-27 回退：弃用 Orca，回到 Ghostty + cmux

- **用户决定**：工作流改回原来的模式、不再使用 Orca（后续自行卸载）；基础设施镜像保持/回到 Ghostty + cmux；**工作流完全与 cmux 解耦**——所有功能在 Ghostty 与 cmux 里都能正常运行，cmux 的定位是「Ghostty + 视觉呈现辅助工具」。
- 已做（本机）：`com.xhq.orca-config-watch` LaunchAgent 已 bootout、plist 移入 `patch/_retired/`；`patch/orca-config/` 与 `state/orca-config/` 归档到 `patch/_retired/`；`extensions/orca-agent-status.ts` / `orca-prefill.ts` / `orca-titlebar-spinner.ts` 改名 `.disabled`；`agent-call.ts` 的 Orca 通道整段移除（含 `transport` 参数，回归纯 intercom）；`state/periodic-check-no-dispatch` 移除 → 每小时全队仓库巡检恢复由 launchd 直起 `pi --approve -p` 派发（顺带修好 `periodic-check.py` 调 `dirty_repos` / `unpublished_repos` / `stale_worktrees` 的参数：改用 `_sweep_projects()` 取仓库清单）；`agents-infra` 的 PR #414（会把 `apps/` 的 ghostty / cmux 镜像删掉）已关闭，main 上的 `apps/` 仍为 ghostty + cmux。
- cmux 解耦（2026-12-27 用户修订口径）：`turn-diff` 做成完全不用面板的 pi 斜杠命令——`/turn-diff view` 贴彩色文本 patch、`/turn-diff render` 贴「改后一侧」纯文本片段（新增 `buildRenderedText`），删掉全部 cmux 面板代码（988 → 860 行）；`split-move` 从 pi 扩展里移除（`split-move.ts` → `.disabled`），改为应由 cmux 自己提供的 CLI 子命令（`cmux split-move`），已委派 Atlas 在 cmux 仓库实现（turn-diff 项目侧同步去面板也一并委派）。
- 待办（用户卸载 Orca 后）：`~/.agents/skills/orca-*`、`~/Library/Application Support/orca`、`~/orca` 等数据可清理；`~/orca/workspaces` 下的 worktree 如需保留要先搬成普通 worktree。

## 2026-12-27 turn-diff 撤销子项目

- **用户决定**：turn-diff 不是一个独立项目，只是一个 pi 的 slash-command——走「直接改全局源码 `~/.pi/agent/extensions/turn-diff.ts` + agents-infra 镜像备份」的路径，从 Atlas（dev-agent）的子项目里撤掉。
- 已做：`docs/agents-registry.md` 删 `dev-agent（Atlas） | turn-diff` 映射行、Atlas 描述去掉 turn-diff、退役段加说明；`skills/dev-workflow/references/test-cases.md` 清单去掉 turn-diff；`carboncmdr` 主页中英名册去掉 turn-diff 行；`~/.local/bin/turn-diff` 命令行归档到 `patch/_retired/turn-diff-cli`；已通知 Atlas 撤回 turn-diff 项目侧的委派。
- 保留：本地目录 `~/Developer/turn-diff` 与 GitHub 仓库 `carboncmdr/turn-diff` 作为存档、不再维护。

### 2026-12-27 续：split-move 迁入 cmux 原生 CLI

- cmux v0.65.2.2-r40 发布（PR #179 `feat(cli): add split-move subcommand`、PR #180 bump）：`cmux split-move` 成为 cmux 原生子命令（语义照搬原 `move.sh`：默认 right、`--surface` / `--workspace` / `--focus` / `--dry-run`、退出码 2/3/4/5）。
- 本机 pi 侧清理：`~/.pi/agent/patch/split-move/move.sh` 与 `extensions/split-move.ts.disabled` 移入 `patch/_retired/split-move/`；`docs/operations/tools.md` 口径改为「cmux 原生子命令」。
- 本机 `/Applications/cmux.app` 需升级到 r40 才能用该子命令（安装升级由用户执行）。

## 2026-12-27 发版顺序：先 build + unit-test 通过再 Release

- **用户立规**：发版顺序应为「tag → 构建与测试全绿 → Release」。cmux r40 打 tag 后 build-macos / unit-tests 还在排队、`gh release view` 查无此 Release，就被汇报成「已发版」——顺序错了。
- 已改：`skills/release/SKILL.md` 第 6.5 步「CI 门禁」（构建与测试 workflow 全部 success 之后才建 Release；workflow 自动建 Release 的项目其创建条件必须同时覆盖构建与测试；未全绿时汇报只能说「tag 已推、CI 进行中」）；`docs/workflows/release.md` 加同名一节；`AGENTS.md`「提交、发版与 CHANGELOG」加一条。
  - 2026-12-28：用户立 subagent chain 隔离——前端 agent 各自的 subagent chain 不能有交集（跨链 call/wake 拒绝），footer 只显示本链的后台会话。背景：实测存在「Kit 把用户任务转给 background dev-agent（Atlas）执行」这种跨前端转派，用户看到的是「交给 A 的任务由 B 的前端汇报」，归属不一致。实现：`PI_CHAIN_ROOT` 继承 + `state/subagent-chains.json` + `agentCall/agentWake` 校验 + footer 过滤。

## 2026-12-29：bg-task / bg-session 统一为 bg-process，session-tree → process-tree

- **用户改口径**：footer 上不再分「后台任务（backgroundRun）」和「后台会话（pi 会话）」，两者都是本 process-tree 里的进程，统一叫 **bg-process**；汇总行只有一句 `Background process(s) running: N. Please wait!`，明细行统一 `* <标签> (<tmux 会话名>)`；等待回复另起一句（`Waiting for <名字> response...` / `Waiting for N reply...`，此前这部分被混进 Background task 计数，导致数字里不是真进程）。`session-tree` 的概念相应更名 **process-tree**（环境变量 `PI_PROCESS_ROOT`，旧名 `PI_TREE_ROOT` / `PI_CHAIN_ROOT` 兼容）。
- **实现**：状态移到 `state/process-trees/`（pi 会话按 sessionId、后台命令按 tmux 会话名；`{ kind, root, cwd, tmux?, label? }`；旧目录 `state/trees/` 只读兜底）；`background-tasks.ts` 写任务节点、`agent-wait-banner.ts` 统一重扫 tmux 进程清单（`activity` 事件只当刷新信号，不再按来源计数）、`agent-call.ts` 去掉旧 subagent-chains 层只留 process-tree 校验、`session-sweep` 改读 process-tree（`--only-process-root`）。
- **未变**：后台命令不随 root 退出被杀（窗口挂了工作不丢，重开 root 收养）；跨树隔离与「未归属不碰、不自动清」照旧。

## 2026-12-30：等待回复也统一进 process-tree，看做一个 process

- **用户改口径**：footer 的 `Waiting for 1 reply...` 这类等待提示不该是另一种计数，而应统一进 process-tree 结构、看做一个 process。
- **实现**：`agent-wait-banner.ts` 在登记等待（send 未回信 / ask 阻塞中 / ask 超时后继续等）时写 process-tree 节点 `wait-<调用 id>.json`（`kind: "wait"`，`{ root, session, peer, label }`），回信 / 超时 / 失败 / 用户输入清窗 / 会话退出时删节点；footer 汇总行只剩一句 `Background process(es) running: N. Please wait!`（等待计入同一个 N），明细行 `* Waiting for <名字> response (wait-…)`；展示只看本树内属于本会话的 wait 节点。`agent-call.ts` 的节点解析认 `kind: "wait"`、关树时一并删 wait 节点；`AGENTS.md` 与 `docs/operations/collab.md` 同步口径。
