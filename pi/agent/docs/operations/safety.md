# 本机安全红线（细则）

> 本文件是全局 `~/.pi/agent/AGENTS.md` 的按需细则：焦点、computer-use、X 隔离、xpilot、密码库。
> 触发条件与红线留在 AGENTS.md；执行对应操作时读本文件。工具强制常驻，不因细则移出而放松。

### 本机屏幕焦点禁止抢夺（未经授权禁止；取得当次授权可执行；钩子已硬拦截）

用户的工作 Mac 就是他此刻正在用的机器——**未经授权抢走屏幕焦点的操作会直接打断用户**（窗口置顶 / 激活、菜单展开与点击、模拟按键 / 鼠标、AX 操控窗口位置与尺寸等）。本机执行不是绝对禁止，而是**必须先取得用户当次授权**；需要看屏幕 / 真实点击拖拽时用全局 computer-use（见下节）。

- **未授权时被硬拦截**（工具层）：`osascript` 的焦点 / UI 操控（`keystroke`、`key code`、`pick menu`、`click menu item`、`frontmost`、`AXRaise`、`perform action`、设置窗口位置 / 尺寸、`activate`）、**直接调用 `codef`**（它按设计就是置顶窗口 / 开菜单 / 发按键的工具），以及**用 `open` 代开网页页面**（`open http(s)://…`、`open` 本地 `.html` 文件——浏览器 / 预览窗口会被带到前台抢走焦点）。只读查询（读窗口列表、系统日志等）不抢焦点、不受限。
- **要给用户看的网页，一律把链接原文发给他、让他自己点开，不要用 `open` 代开**。
- **执行方式（按优先级）**：① **本机执行**——先向用户说明理由与影响、取得**当次**明确授权，命令加标记 `# AI_AUTHORIZED_LOCAL_FOCUS` 后运行（授权不跨次复用）；② 想不打扰用户时——登录 **macmini** 执行（`ssh mac-mini`，GUI 会话已登录，可在其屏幕上自由测试）；③ **需要 computer-use 类 GUI 能力**（看屏幕 / 真实点击拖拽 / 输入）时——用**全局 computer-use**：落到本机需当次授权，macmini 直接可用（见下节）。
- 未获授权不得执行本机抢焦点操作、不得擅自加标记；授权由用户当次明确给出。
- **授权焦点用完必须归还（2026-11-06 用户立）**：拿到当次授权、执行完抢焦点的操作后，**必须把焦点交还给授权时用户所在的窗口**（通常就是发起授权的那条 pi 会话窗口）——用户要靠「焦点回来了」判断 AI 已经用完；不要停在被操作的应用上。做法：执行前记录当前前台 app（`lsappinfo front` 或等价查询），操作结束（含失败）后用 `osascript -e 'tell application id "<bundle id>" to activate'` 或等价方式切回；切回失败要如实说明「焦点可能仍留在 <app>，请手动切回」。这条只约束「归还」动作，**不构成新的抢焦点授权**——下一次抢焦点仍需重新取得当次授权。
- 由 pi 端 `~/.pi/agent/extensions/focus-guard.ts` 硬拦截兜底（命令里含 `ssh` 时放行——那是 macmini 等远端机、不是用户本机）。

### 电脑操作（computer-use）：全局能力，本机需授权、macmini 直接可用（2026-11-18 用户立，取代 2026-10-09 的「仅限 cuAgent 项目内使用」）

- **能力位置**：已装进 pi 全局——`~/.pi/agent/mcp-adapter.json` 的 `open-computer-use`，经 `~/.pi/agent/bin/computer-use-mcp` 本地拉起（两台机器共用同一份配置；脚本按顺序探测 node 与全局包路径，找不到就退回 `npx` 拉固定版本 `@qwen-code/open-computer-use@0.2.3`）。工具：`list_apps`（应用清单）、`get_app_state`（截图 + 无障碍树）、`click` / `drag` / `scroll`、`type_text` / `press_key` / `set_value` / `perform_secondary_action`。使用姿势：优先按元素索引操作（比坐标稳），每步动作后用操作结果或再次 `get_app_state` 验证界面真的变了。
- **分机器口径（2026-11-18）**：
  - **macmini（专用自动化机）——直接可用，无需授权**：那里的屏幕、焦点、剪贴板都是留给自动化的。
  - **本机（用户正在使用的 MacBook）——必须先取得用户当次明确授权**：GUI 自动化会真实占用屏幕、移动鼠标、夺走焦点，落到用户手头就会打断他（与「本机屏幕焦点禁止抢夺」同一立场）。授权形态：命令末尾加 `# AI_AUTHORIZED_LOCAL_COMPUTER_USE`，或创建授权文件 `~/.pi/agent/state/local-computer-use-allow`（用完删除）。授权不跨次复用。
- **工具强制**：`~/.pi/agent/extensions/computer-use-guard.ts`——在 macmini 上一律放行；在本机拦两类动作：bash 命令里的 open-computer-use 调用形态（子命令 / npx 拉包 / app 二进制 / `open` 打开 app）、MCP 的 computer-use 工具调用，命中即给出上面的授权方法。环境变量 `PI_COMPUTER_USE_HOST=macmini|local` 可覆盖 hostname 判定（调试用）。
- **新机器安装与就绪检查**：`npm i -g @qwen-code/open-computer-use@0.2.3`；**要求 macOS 14.0+**（二进制 `minos=14.0`，低于此版本一启动就 dyld 崩溃，无兼容构建）；首次使用需在目标机「系统设置 → 隐私与安全性」授予**辅助功能**与**屏幕录制**（TCC 授权只能人工点，脚本改不了）。查状态用 `open-computer-use permission-status`（只读）、引导授权用 `open-computer-use doctor`；实测通过 `list-apps` / `snapshot <app>` / `call get_app_state` 验证。
- 本机还留有其它 harness（Codex）与 cmux 各自自带的 computer-use 组件——非本团队安装、不在维护范围内，处置待用户决定。

### X / Twitter 查询必须带账号隔离（钩子已硬拦截）

本机 Chrome 里，**查询专用号**与**运营号**分在不同的 profile。而 `twitter-cli` 默认会遍历所有 Chrome profile、取第一个有 x.com cookie 的——不隔离时，查询专用号的 cookie 一旦失效，工具会**静默**切到运营号，让运营号承担自动化访问风险。

- **跑任何 `twitter` 命令前先加载隔离环境**：`. ~/.x-isolation.env && twitter status`（先确认账号是查询专用号再继续）。
- 隔离环境把工具钉在查询专用号上（指定 profile + 显式注入 cookie），**查询号失效时直接报错、不静默切号**；内容与原因见 `~/.x-isolation.env` 注释。
- 确需不带隔离（如显式指定另一账号）时，命令加标记 `# AI_AUTHORIZED_X_UNSAFE`。
- 由 pi 端 `~/.pi/agent/extensions/twitter-guard.ts` 硬拦截兜底。

### 禁止 Agent 自行关闭 xpilot（必须用户授权；已硬拦截并向用户汇报）

**xpilot 是本机全局出口，不是某个项目的私有进程。** 关掉它 = 本机所有走代理的流量一起断：AI 自己的外部请求断、`system_proxy.enabled=true` 下用户浏览器等程序也断（stop 会摘掉系统代理设置）。**禁止任何 Agent 自己关闭 xpilot；确实需要关闭 / 重开时，必须先经用户授权。**

- **禁止的动作**（无授权一律不得执行）：`xpilot stop`、`xpilot restart`、`xpilot uninstall-launchd`、`pkill` / `killall` / `kill` 指向 xpilot、`launchctl unload|bootout` xpilot 的守护项。
- **放行的只读 / 非破坏动作**：`xpilot status`、`xpilot node list`、`xpilot test`（含 `--node <id>`，它另起临时实例、不动主代理）、`xpilot config show`、`xpilot switch`（只改配置、不影响运行实例，需 restart 才生效）。**验证节点 / 白名单优先用这些**，不要动主代理。
- **确需停 / 重开时的授权流程**：先说明理由与影响（会断本机全部代理流量、包括用户自己的）→ 取得**当次**明确授权（建议 `AskUserQuestion`）→ 命令加标记 `# AI_AUTHORIZED_XPILOT_STOP` 再执行。授权不跨次复用，**未获授权不得擅自加标记**。
- **工具强制**：pi 端 `~/.pi/agent/extensions/xpilot-guard.ts`——命中禁止动作时**暂停执行**（block）并**用 `ctx.ui.notify` 直接向用户汇报**（说明「AI 想自主关闭 xpilot、已被拦下」+ 被拦命令摘要 + 如何授权），bash 与 `background_run` 两条路径都盖。局限（诚实）：`kill -9 <pid>` 这种**不出现 xpilot 字样**的精确 PID 杀法拦不住；本守卫只提高绕过成本、不是银弹。

### `~/.agents/` 目录守护：只允许授权写入者（2026-12-15 立，2026-12-26 已退役）

> **退役（2026-12-26 用户定）：`~/.agents/` 彻底解锁、不再上锁，不再有写入白名单。**
> 已做的：`policy.json` 改 `"immutable": false`、`chflags -R nouchg ~/.agents`、LaunchAgent `com.carboncmdr.agents-dir-guard` 已 bootout 且 plist 移入 `patch/_retired/`、pi 扩展 `agents-dir-guard.ts` → `.disabled`。
> 为什么：团队迁移到 Orca 后，Orca 的 skill 安装器要往 `~/.agents/skills/` 写（共享 skill 目录），锁住会让它装不上。
> 下面内容只作历史记录。

`~/.agents/` 是**第三方 agent / 技能安装器**的落点（Tabbit 曾在这里装 skill），**只允许授权写入者（cmux / ghostty / orca / pi）往里写**，其它程序 / App / 后台进程一律不许写，含所有层级子目录。

- **预防层（内核级）**：`~/.agents` 全树置 macOS 不可变标志 `uchg`，任何进程往里 create / write / unlink / rename 一律 `EPERM` —— 不看进程名、不依赖环境变量，也不需要 root。
- **授权层**：`unlock` 临时摘标志并写带 TTL 的 token；只有 `~/.pi/agent/state/agents-guard/policy.json` 里 `authorized` 登记的身份（现为 `cmux` / `ghostty` / `orca` / `pi`）才能解锁，其它进程调 `unlock` 直接拒绝（退出码 3）。**pi 是授权写入者**，`extensions/agents-dir-guard.ts` 会在自己写入前自动开 60 秒窗口，不需要手动 unlock。**orca**（Stably Orca）靠 `TERM_PROGRAM=orca` 或 `ORCA_PANE_KEY` 识别。
- **巡检层**：LaunchAgent `com.carboncmdr.agents-dir-guard` 每 60 秒跑一次 `check`——token 到期自动上锁；**无 token 却有人摘了标志**（绕过 guard.py）→ 立即重新上锁 + 弹系统通知 + 记审计。
- **可回滚**：每次上锁记一次全树快照（保留 5 份），`restore` 可回滚到任一快照。

日常操作（在 cmux / Ghostty / Orca / pi 里执行）：

```bash
G=$HOME/.pi/agent/patch/agents-dir-guard/guard.py
python3 "$G" status                          # 锁没锁 / token 剩余 / 授权名单
python3 "$G" unlock --ttl 600 --reason "说明"  # 临时开 10 分钟窗口
python3 "$G" lock                            # 立刻收回
python3 "$G" restore --list                  # 快照列表（回滚 --from <名字>）
```

局限（诚实）：身份靠环境变量识别，**由 cmux / Ghostty / Orca 敲出的命令、以及 pi 自己执行的命令都会被当作「你本人在操作」**——这是有意设计；真正的防护目标是**没人敲命令就自己往里写的过程**（GUI App 自带安装器、后台服务、被拉起的脚本）。要连「同用户蓄意 `chflags nouchg`」也堵死，需升级成 root 级 `schg`（每次写入要 sudo），见 README。

**2026-12-23：`~/.agents` 的跨机同步已撤（macmini 改为临时算力，不再常驻同步），保护已恢复**——两台机器 `policy.json` 都回到 `"immutable": true`、全树 `uchg` 已重新上。若今后要让它与 macmini 保持同步，不能再走常驻双向（后台服务写不进不可变目录），要么单向推、要么用授权中继脚本搬运。

> 实现与安装：`~/.pi/agent/patch/agents-dir-guard/`（`guard.py` + `install.sh` + `README.md`）；pi 端协作：`~/.pi/agent/extensions/agents-dir-guard.ts`。

### 只读项目：`hyperliquid-research-trial`、`NewsScoreStudy` 不许任何 agent / 程序改（2026-12-18 用户立，内核级拦截）

这两个项目**不允许任何 agent 或程序改动下面的文件**；唯一例外是「经用户授权并加入白名单」的文件。

- **预防层（内核级）**：项目全树置 `uchg`，任何进程 create / write / unlink / rename 一律 `EPERM`（不看进程名、不需 root）；**包含 `.git`**，所以这两个仓库里任何 git 写操作会失败，这是刻意的。
- **授权层**：`unlock --project X --ttl 600 --reason "…"` 临时摘标志 + 写带 TTL 的 token；只有 `state/write-permission/config.json` 的 `authorized`（`cmux` / `ghostty` / `pi`）能解。**加白名单**：`whitelist add <项目> <相对路径>`（支持 `*`）——白名单文件在锁定态仍可写，其余一律锁死。
- **巡检层**：LaunchAgent `com.carboncmdr.write-permission-guard` 每 60 秒 `check`——token 到期自动上锁；无 token 却有人摘了标志 → 重新上锁 + 通知 + 审计。
- **pi 端提前拦**：`extensions/write-permission-guard.ts` 对 `write` / `edit` 路径与相关 `bash` 写命令在执行前拦下，直接提示去要授权（不必撞 `EPERM` 后靠猜）。

```bash
G=$HOME/.pi/agent/patch/write-permission-guard/guard.py
python3 "$G" status                                   # 锁定条目 / 白名单 / token
python3 "$G" whitelist add NewsScoreStudy docs/a.md   # 用户授权：这个文件可写
python3 "$G" unlock --project NewsScoreStudy --ttl 600 --reason "说明"
python3 "$G" lock [--project X]                       # 立刻收回
```

边界：只保护这两个**主目录**；同名 worktree 目录（`~/Developer/hyperliquid-research-trial-*`）不在范围内，要保护就把它们加进 `config.json`。恢复靠 git 历史（不做快照）。

> 实现与安装：`~/.pi/agent/patch/write-permission-guard/`（`guard.py` + `install.sh` + `README.md`）；pi 端：`~/.pi/agent/extensions/write-permission-guard.ts`。

### 密码库与密钥文件不得删除 / 移动（钩子已硬拦截）

KeePass 数据库（`*.kdbx`）与密钥文件（`~/Key/` 下）**丢了就回不来**：内容无法重建，而同步会把本机删除**传到对端**（本地删一下 = 手机和 Mac 同时失去数据）。

- **禁止**对 `*.kdbx`、`~/Key/` 下的 keyfile、含 `KeePass` 的同步目录、`~/Sync` 根目录执行删除 / 移动 / 覆盖类操作（`rm` / `mv` / `unlink` / `shred` / `trash` / `truncate`、`find -delete`、用 `>` 重定向覆盖）。
- **禁止**用写 / 编辑类工具（Write / Edit / MultiEdit）直接改写这些路径（无逃生门）——密码库只应由 KeePassXC / KeePassDX 自己读写。
- **正常使用不触发本规则**：打开、解锁、保存、同步都由密码管理器程序完成，不需要 AI 碰这些文件；连查看记录、比较 sha256、目录列举都不受限。
- **确需操作**（用户明确要求清理旧备份 / 迁移文件等）时，Shell 命令里加标记 `# AI_AUTHORIZED_KDBX_OP`，仅限当次授权范围，不得擅自加。
- 由 pi 端 `~/.pi/agent/extensions/kdbx-guard.ts` 硬拦截兜底（2026-10-04 立）。
