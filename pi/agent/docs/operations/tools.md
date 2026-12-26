# 工具链与环境（细则）

> 本文件是全局 `~/.pi/agent/AGENTS.md` 的按需细则：后台进程、扩展语法检查、cmux / VSCode 环境。
> 触发条件与红线留在 AGENTS.md；执行对应操作时读本文件。工具强制常驻，不因细则移出而放松。

### 后台进程一律跑在 tmux 里（2026-11-16 用户立，工具强制）

**所有后台进程都必须在 tmux 会话里运行，本机与 macmini 同此。**

- **为什么**：`cmd &` / `nohup` / `setsid` 挂在终端或 1 号进程下，窗口 / 终端 / SSH 一断任务就没；tmux 会话独立于终端存活，窗口挂了照跑、日志照写。
- **怎么做**：① 本机后台任务一律用 `background_run` 工具——它内部就用 `tmux new-session -d` 启动，还会在任务结束时通知唤醒（不要自己再套 nohup）；② macmini 长任务用 `macmini_run` 的 `background:true`——远端同样开独立 tmux 会话（`pi-mm-<jobId>`）；③ 确有需要自己起会话时：`tmux new-session -d -s pi-<名字> -c <目录> '<命令> > <日志> 2>&1'`，会话名**必须 `pi-` 前缀**（判据依据见「会话间协作」节：`pi-` 前缀 = agent 建的、可被 agent 清理）；④ 「后台起、返回前等它」的同步用法可以带 `wait`。
- **生命周期**：后台任务不随 pi 会话结束而终止（这正是规则的目的）——`background_run` 的任务在 tmux 里继续跑，重开窗口（同一会话 id）会自动「收养」回来继续报完成；要停用 `background_stop` 或 `tmux kill-session -t <pi-名字>`。任务结束（含异常终止）时 tmux 会话自行消失，不会长期堆积；定时清扫器（`session-sweep`）已排除 `pi-bg-*` / `pi-mm-*`，跑再久也不会被当僵尸会话清掉。
- **工具强制**：pi 端扩展 `~/.pi/agent/extensions/bg-tmux-guard.ts`——`bash` 与 `macmini_run` 里出现 `nohup` / `setsid` / `disown` / `start-stop-daemon` / `daemonize`、或未被 tmux 包裹的后台 `&` 时直接拦截（引号内与 heredoc 正文里的 `&` 不误报；`&&` / `2>&1` / `&>` / `|&` 等合法形态放行），并给出四种合规写法；每轮还向系统提示注入一行提醒（预防优先）。逃生门：命令末尾加 `# AI_AUTHORIZED_BG_NO_TMUX`（仅限用户当次授权，例如确实要一个不受 tmux 管理的守护进程）。已知局限（诚实声明）：`bash -c "cmd &"` / `ssh host 'cmd &'` 这种把 `&` 塞进引号的间接写法识别不到——本守卫是下限防线，判断靠本条规则。

### 扩展代码写入必须先过语法检查（2026-11-05 用户立，工具强制）

pi 加载扩展时**只要有一个文件解析失败就 `exit(1)`**——打印 `Error: Failed to load extension "…": ParserError: …` 和 `Hint: Start without extensions using "pi -ne"` 之后直接退出，整个 agent 变成不可用状态，只能人工修好再启动。所以「扩展代码里的一个字符写错」不是小失误，而是**把所有会话一起搞停**。

- **适用范围**：pi 启动时会加载的扩展代码——`~/.pi/agent/extensions/**` 与 `<当前项目>/.pi/extensions/**` 下的 `.ts` / `.mts` / `.cts` / `.js` / `.mjs` / `.cjs`（`.tsx` / `.jsx` 除外：Node 类型擦除不支持 JSX）。技能脚本、项目源码、第三方 npm 包不在此列——它们写坏了不会让 pi 起不来。
- **最常见的成因**：模板字符串里写了**未转义的反引号**——`` `只有 `~/.pi/agent` 与 …` `` 这种写法会把模板字符串提前闭合，正确写法是内部反引号加反斜杠：`\``。
- **工具强制（`extensions/ts-syntax-guard.ts`）**：① `write` / `edit` 写入扩展目录时，先按「写入后的完整内容」用**pi 加载器同一个解析器**（Node `stripTypeScriptTypes`）校验，有语法错直接 block 并给出出错行与代码片段——坏内容根本落不了盘；② `bash` 执行后对比扩展文件 mtime，被改动的逐个复检，坏了就在工具结果里追加醒目告警（覆盖 `cat >` / `tee` / `sed -i` / `cp` / `mv` 这类旁路写入）。
- **随时可手工复核**：`node ~/.pi/agent/patch/ts-syntax-check/check.mjs [目录…]`（无参数时查全局扩展目录 + 当前项目 `.pi/extensions`）。**成批同步 / 复制扩展代码之后（例如对齐 agents-infra 开源镜像）必跑一次**——手工复制不过守卫，只有事后核对能兜住。
- **逃生门**：建 `~/.pi/agent/state/ts-syntax-guard-off` 可临时停用守卫，仅用于「解析器本身误报」这种极端情况；正常改代码永远不需要——解析器错了就该改代码，因为 pi 用的就是同一个解析器。

### 工作环境：cmux 优先，VSCode 退役（2026-11-09 用户立，工具强制）

团队日常环境是 **cmux**（自建终端 / 面板，`~/Developer/cmux`）；VSCode 已退役，**不要让用户去开 VSCode 窗口**。

- **一律先想 cmux**：需要看渲染效果（Markdown / 图片 / diff）、跑命令、开面板、看输出，都先在 **cmux** 里完成。cmux 缺的能力，优先推动在 cmux 里实现（提需求、自己写补丁——cmux 是 Atlas 名下的子项目），而不是退回去用 VSCode。
- **禁止主动启动或驱动 VSCode**：不执行 `code .` / `code <文件>` / `code --install-extension` / `code --folder-uri` / `codef`（全屏打开 VSCode 的 CLI），不用 `open` 开 VSCode 窗口。要用户「自己看一眼」时，给的是 **cmux 里的操作路径**；说「你在 VSCode 里确认一下」属违规。
- **验证渲染效果以 cmux 为准**：某个 README / Markdown / 图片显示是否正常，验的是 **cmux 里**的效果——那才是用户真实会看到的界面。
- **VSCode 扩展已停止维护（2026-12-09 用户决定）**：`ghostty-launcher`、`mp4-player` 转入归档，不再修 bug / 发版；需要旧版本从 GitHub Release 取。
- **工具强制**：`~/.pi/agent/extensions/vscode-retire-guard.ts` 拦两类——① **启动 / 驱动 VSCode**：`code`（VSCode CLI）/ `open -a "Visual Studio Code"` / `open vscode://` / 直接跑 VSCode 可执行文件，逃生门 `# AI_AUTHORIZED_VSCODE`；② **杀 VSCode 进程**：`pkill` / `killall` 目标含 `Visual Studio Code` / `Code Helper`，逃生门 `# AI_AUTHORIZED_KILL_VSC`。两个标记均仅限用户当轮明确授权。`codef`（全屏打开 VSCode 的 CLI）仍归 `focus-guard.ts` 管（主要问题是抢焦点）。

### 定时任务：launchd 管机械巡检，Orca automations 管要 agent 判断的（2026-12-26 加，迁移 Orca 第 5 阶段）

| 任务 | 类型 | 现在谁跑 |
| --- | --- | --- |
| `com.carboncmdr.write-permission-guard` | 内核级 uchg 巡检（只读项目） | launchd（保留） |
| `com.xhq.macmini-watch`（60s） | macmini 在线/负载 | launchd（保留） |
| `com.xhq.mirror-check` / `mirror-verify` | agents-infra 镜像一致性 / 日校 | launchd（保留） |
| `com.xhq.ghostty-watch` / `pi-watch` | 终端配置 / pi 进程监听 | launchd（保留；cmux→Orca 后 ghostty-watch 可再评估退役） |
| `com.xhq.kit-gdsdxy-watch` | 求职线岗位监听 | launchd（保留） |
| `com.xhq.pi-periodic-check`（每小时） | 会话保留 90 天 + 全队仓库巡检 + **起一次性 pi 会话自动处理** | 过渡期：launchd 仍在跑；派发部分由下面的 Orca automation 接管后停掉 |
| **Orca automation「全队仓库巡检」**（每小时） | 带 `--precheck` | **Orca**：precheck `patch/periodic-check/precheck.sh` 只在「有仓库主工作区不干净」时 exit 0，Orca 才起 pi 会话处理；干净则 `skipped_precheck`，不烧 token |

- **分界**：不需要判断的（uchg 巡检、镜像校验、进程监听、端口探测）留 launchd——它们就是几毫秒的 shell/Python，起一个 agent 反而贵。**需要「看情况决定怎么做」的**才用 `orca automations`（cron/RRULE + precheck + session + 跑完汇报到 chat）。
- **precheck 语义**：exit 0 才跑 agent，非 0/超时都跳过，跳过记在 `orca automations runs`；`orca automations run <id>` 手动跑会**绕过** precheck（用来测）。
- 手动跑一次：`orca automations run 8244e74b-41f2-4408-b9ed-0af41e58e4e3 --json`；看历史：`orca automations runs --id <id> --json`。
