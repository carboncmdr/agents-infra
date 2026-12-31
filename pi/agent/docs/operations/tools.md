# 工具链与环境（细则）

> 本文件是全局 `~/.pi/agent/AGENTS.md` 的按需细则：后台进程、扩展语法检查、cmux / VSCode 环境。
> 触发条件与红线留在 AGENTS.md；执行对应操作时读本文件。工具强制常驻，不因细则移出而放松。

### 后台进程一律跑在 tmux 里（2026-11-16 用户立，工具强制）

**所有后台进程都必须在 tmux 会话里运行，本机与 macmini 同此。**

- **为什么**：`cmd &` / `nohup` / `setsid` 挂在终端或 1 号进程下，窗口 / 终端 / SSH 一断任务就没；tmux 会话独立于终端存活，窗口挂了照跑、日志照写。
- **怎么做**：① 本机后台任务一律用 `backgroundRun` 工具——它内部就用 `tmux new-session -d` 启动，还会在任务结束时通知唤醒（不要自己再套 nohup）；② macmini 长任务用 `macminiRun` 的 `background:true`——远端同样开独立 tmux 会话（`pi-mm-<jobId>`）；③ 确有需要自己起会话时：`tmux new-session -d -s pi-<名字> -c <目录> '<命令> > <日志> 2>&1'`，会话名**必须 `pi-` 前缀**（判据依据见「会话间协作」节：`pi-` 前缀 = agent 建的、可被 agent 清理）；④ 「后台起、返回前等它」的同步用法可以带 `wait`。
- **footer 要写清「具体是什么任务」（2026-12-28 用户立，工具强制）**：① `backgroundRun` 调用必须带 `label`，用像 worktree / 分支名那样能看出在干什么的短语（如「监控 build-macos 52093573822」「等 r42 Release 资产」），不写「task1」这种没信息量的名字；② footer 不再只报数量——`agent-wait-banner` 在编辑器下方逐行列出本 process-tree 里每个 bg-process 的具体内容（后台命令是任务标签、后台 pi 会话是所在 worktree / 目录名 + 分支，统一 `* <标签> (<tmux 会话名>)`，不再分 `Task:` / `Session:` 两种前缀——2026-12-29 用户改：bg-task 与 bg-session 统一为 bg-process），多个并行就多行；**汇总行（`Background process(es) running: N`）作为这个明细块的第一行，整块文字全部用红色**（footer 状态行本身不再单独显示，2026-12-28 用户第二轮修订）；③ **会话「正在干活」时也要一直显示**（2026-12-28 用户追问后修正）：原实现只在会话静止时显示提醒，一旦开始输出就整块消失，看起来像「后台活动没了」——现在只要还有活动就常显，只把「确实没有活动」当作清除条件；④ **「后台 pi 会话」不算 task 本身**——提示里写的是它干的东西（目录 / worktree 名 + 分支），不是一个孤零零的 session 计数；**「后台会话」= 用户在界面上看不到的会话**（2026-12-28 用户最终口径，取代「按分支判断」的中间版本）：判定是该 pi 会话跑在 tmux 里且 **没有任何 client 附着**（`session_attached == 0`，即没有前端渲染）；用户在 cmux 面板里开着的会话不在这个 socket 的 tmux 列表里，天然不会误报。
- **生命周期**：后台任务不随 pi 会话结束而终止（这正是规则的目的）——`backgroundRun` 的任务在 tmux 里继续跑，重开窗口（同一会话 id）会自动「收养」回来继续报完成；要停用 `backgroundStop` 或 `tmux kill-session -t <pi-名字>`。任务结束（含异常终止）时 tmux 会话自行消失，不会长期堆积；定时清扫器（`session-sweep`）已排除 `pi-bg-*` / `pi-mm-*`，跑再久也不会被当僵尸会话清掉。
- **工具强制**：pi 端扩展 `~/.pi/agent/extensions/bg-tmux-guard.ts`——`bash` 与 `macminiRun` 里出现 `nohup` / `setsid` / `disown` / `start-stop-daemon` / `daemonize`、或未被 tmux 包裹的后台 `&` 时直接拦截（引号内与 heredoc 正文里的 `&` 不误报；`&&` / `2>&1` / `&>` / `|&` 等合法形态放行），并给出四种合规写法；每轮还向系统提示注入一行提醒（预防优先）。逃生门：命令末尾加 `# AI_AUTHORIZED_BG_NO_TMUX`（仅限用户当次授权，例如确实要一个不受 tmux 管理的守护进程）。已知局限（诚实声明）：`bash -c "cmd &"` / `ssh host 'cmd &'` 这种把 `&` 塞进引号的间接写法识别不到——本守卫是下限防线，判断靠本条规则。

### 扩展代码写入必须先过语法检查（2026-11-05 用户立，工具强制）

pi 加载扩展时**只要有一个文件解析失败就 `exit(1)`**——打印 `Error: Failed to load extension "…": ParserError: …` 和 `Hint: Start without extensions using "pi -ne"` 之后直接退出，整个 agent 变成不可用状态，只能人工修好再启动。所以「扩展代码里的一个字符写错」不是小失误，而是**把所有会话一起搞停**。

- **适用范围**：pi 启动时会加载的扩展代码——`~/.pi/agent/extensions/**` 与 `<当前项目>/.pi/extensions/**` 下的 `.ts` / `.mts` / `.cts` / `.js` / `.mjs` / `.cjs`（`.tsx` / `.jsx` 除外：Node 类型擦除不支持 JSX）。技能脚本、项目源码、第三方 npm 包不在此列——它们写坏了不会让 pi 起不来。
- **最常见的成因**：模板字符串里写了**未转义的反引号**——`` `只有 `~/.pi/agent` 与 …` `` 这种写法会把模板字符串提前闭合，正确写法是内部反引号加反斜杠：`\``。
- **工具强制（`extensions/ts-syntax-guard.ts`）**：① `write` / `edit` 写入扩展目录时，先按「写入后的完整内容」用**pi 加载器同一个解析器**（Node `stripTypeScriptTypes`）校验，有语法错直接 block 并给出出错行与代码片段——坏内容根本落不了盘；② `bash` 执行后对比扩展文件 mtime，被改动的逐个复检，坏了就在工具结果里追加醒目告警（覆盖 `cat >` / `tee` / `sed -i` / `cp` / `mv` 这类旁路写入）。
- **随时可手工复核**：`node ~/.pi/agent/patch/ts-syntax-check/check.mjs [目录…]`（无参数时查全局扩展目录 + 当前项目 `.pi/extensions`）。**成批同步 / 复制扩展代码之后（例如对齐 agents-infra 开源镜像）必跑一次**——手工复制不过守卫，只有事后核对能兜住。
- **逃生门**：建 `~/.pi/agent/state/ts-syntax-guard-off` 可临时停用守卫，仅用于「解析器本身误报」这种极端情况；正常改代码永远不需要——解析器错了就该改代码，因为 pi 用的就是同一个解析器。


### 工作环境：Ghostty + cmux（2026-12-27 用户立；VSCode 退役）

团队日常环境是 **Ghostty**（终端）与 **cmux**（跑 agent 面板的终端）。cmux 的定位是「**Ghostty + 视觉呈现辅助工具**」——两者底层都是 Ghostty，cmux 额外提供 diff 面板 / markdown 面板 / 分屏控制（`cmux` CLI）等视觉呈现能力。VSCode 已退役（2026-11-09 用户立），**不要让用户去开 VSCode 窗口**。

- **工作流与终端解耦**：全部工作流功能在 Ghostty 与 cmux 里都能正常运行；**pi 扩展不开 cmux 面板**（`/turn-diff view|render` 一律在会话里给文本，终端无关）；cmux 专属的视觉 / 布局操作走 **cmux 自己的 CLI 子命令**（搬 tab 进新分屏：`cmux split-move`，cmux v0.65.2.2-r40 起的原生子命令；原 pi 扩展与 `patch/split-move/move.sh` 封装已移除、归档在 `patch/_retired/split-move/`）。
- **禁止主动启动或驱动 VSCode**：不执行 `code` / `codef` / `open -a` 打开 VSCode；要用户「自己看一眼」时给 `Ghostty / cmux` 里的操作路径。
- **视觉面板只留一个最终版（2026-12-31 用户立）**：`cmux markdown open <path>` 每调一次就新开一个面板、**没有复用参数**，所以同一文件改了内容**不要重新打开**——面板自带文件监听实时刷新，改完自动更新即可；确实开重了，用 `cmux list-panels` 找重复的 `surface`、`cmux close-surface --surface surface:<id>` 关掉旧的，只留最新那个。用户原话：「我搞不清楚哪个是旧的了，以后这种情况你应该只留一个最终版给我」。同理适用于 `cmux diff` 等会开新面板的命令。
- **不擅自改用户布局（2026-12-31 用户立）**：开面板前先 `cmux list-panes` / `cmux list-panels` 看现有布局，**保持用户原来的方向与位置**（文档原来在左边就先开左边：`cmux markdown open <path> --direction left --focus false`，开好再关旧的），默认 `--direction right` 会把面板摆到右边、搬动已有的视觉位置；开完用 `cmux shot --out /tmp/…` 截图确认布局对得上再向用户交差。
- **配置镜像**：`~/.config/cmux/*`（light-cmux）的镜像在 `agents-infra/apps/`（权威源是 `~/.config/…`；改完跑 `apps/publish.sh` 收集、`apps/check.sh` 校验）。Ghostty 自身的配置自 2026-12-28 起不再镜像。
- **Orca 已弃用（2026-12-27 用户决定）**：不再使用 Orca；Orca 专用扩展（`orca-agent-status` / `orca-prefill` / `orca-titlebar-spinner`）已改名 `.disabled`、`agentCall` 的 Orca 通道已移除，待用户卸载 Orca。

> 工具强制：`vscode-retire-guard.ts`（拦启动 VSCode）。

### 定时任务：一律 launchd（2026-12-27 恢复；Orca automations 弃用）

| 任务 | 类型 | 谁跑 |
| --- | --- | --- |
| `com.carboncmdr.write-permission-guard` | 内核级 uchg 巡检（只读项目） | launchd |
| `com.xhq.macmini-watch`（60s） | macmini 在线/负载 | launchd |
| `com.xhq.mirror-check` / `mirror-verify` | agents-infra 镜像一致性 / 日校 | launchd |
| `com.xhq.ghostty-watch` / `pi-watch` | 终端配置 / pi 进程监听 | launchd |
| `com.xhq.kit-gdsdxy-watch` | 求职线岗位监听 | launchd |
| `com.xhq.pi-periodic-check`（每小时） | 会话保留 90 天 + 全队仓库巡检 + **起一次性 pi 会话自动处理** | launchd（`patch/periodic-check/periodic-check.py` 用 `subprocess` 直起 `pi --approve -p`） |

- **分界**：不需要判断的（uchg 巡检、镜像校验、进程监听、端口探测）是毫秒级 shell / Python；需要「看情况决定怎么做」的由 `pi-periodic-check` 起一次性 pi 会话处理。
- 临时停派发：`touch ~/.pi/agent/state/periodic-check-no-dispatch`（2026-12-27 已移除该标记，派发恢复）。
