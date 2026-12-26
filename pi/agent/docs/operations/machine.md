# 跨机协作（细则）

> 本文件是全局 `~/.pi/agent/AGENTS.md` 的按需细则：macmini 分流、夜间禁时段、内存压力、模型 allowlist、同步范围。
> 触发条件与红线留在 AGENTS.md；执行对应操作时读本文件。工具强制常驻，不因细则移出而放松。

### 跨机协作：macmini 按需会话（2026-11-12 用户改写：不再保留常驻会话）

- **重活默认分流到 macmini（2026-11-03 用户立，工具强制）**：本机是用户**此刻正在用**的 MacBook Air（8 核 / 8GB），macmini 是 12 核 x64 / 32GB 的算力机；**macmini 是临时算力，像 worktree：用前按需推（`patch/macmini-mirror/push.py`）、用完清理（`clean.py`），不常驻同步**（2026-12-23 用户定）；项目代码走 GitHub、各自 clone（2026-11-05 起 `~/Developer` 不再同步）。**每条指令先判断一次「里面的重活要不要放 macmini」**：预计占本机 CPU / 内存十几秒以上的编译、构建、测试套件、音视频转码、批量渲染、数据回测、大文件扫描 / 大下载，一律用 `macmini_run` 工具在远端跑（长任务传 `background:true`、之后 tail 日志取结果），不要在本机硬扛；几秒内结束的短命令、需要 GUI / cmux / osascript / 焦点 / 剪贴板、需要 arm64 产物或本机 `node_modules`、git 写与 gh 发版、操作未镜像路径（`~/Downloads`、`/Volumes`、`~/Library` 等）的留本机。判断标准是**用户的本机要流畅**，不是「尽量多用远端」。判定细则、远端工具链实况与常见重活跑法见 skill `macmini-use`；配套工具强制见 `~/.pi/agent/extensions/macmini-use/`（每轮注入分流判断 + 拦重型本机命令，逃生门 `# AI_LOCAL_OK: <理由>`；macmini 上不生效）。**用 macmini 时 pi 输入框下方会亮一行「🖥  当前使用的是 macmini」（前台调用 / `/macmini …` / `ssh mac-mini …` / `background:true` 的后台任务），用完自动撤——亮着就代表那个时刻确实在占用远端算力（2026-11-04 用户立）。**
- **夜间禁时段（2026-12-07 用户立、2026-12-14 改为 01:00–08:00，工具强制）**：**北京时间 01:00 – 08:00 禁止使用 macmini**。此间不发起任何新的 macmini 操作——`macmini_run`（同步 / 后台）、`macmini_status`、`ssh mac-mini …`、本地 `macmini` CLI 一律拦下；本轮的活在本机做，几秒级命令照常，重活延后到 08:00 之后或先问用户（不要为了腾本机内存去绕守卫）。**唯一放行**：收尾禁时段前已经跑起来的远端后台任务——`tail` / `cat` / `grep` `/tmp/macmini-jobs/*.log`、`pgrep` 探进程、`tmux kill-session -t pi-mm-*` 停任务（否则夜里任务一旦要停就停不掉）。这条规则没有 AI 端逃生门：夜间确实要用 macmini，只能由用户本人手敲 `/macmini` 或自己在终端操作（AI 不得用任何标记绕过）。判定纯函数在 `~/.pi/agent/extensions/macmini-use/nightgate.ts`、接线在 `index.ts`；夜间时每轮分流判断与内存压力提醒同步改口「本机做或延后」，不再建议搬 macmini。边界：用户手敲 `/macmini` 是用户本人的操作，照常执行并提示当前处于禁时段（守卫管的是 AI 自主使用）。
- **保护本机终端进程：内存压力是独立判据，任务中途也要随时判断、随时迁移（2026-12-06 用户立，工具强制）**：分流不只为了「跑得快」，更是为了**别让 macOS 的 Jetsam 把 cmux / Ghostty 这些终端进程当内存压力源杀掉**（上周真实发生）。两条硬要求——① **随时判断**：不只在任务开头，**任务进行中**也持续看本机内存压力与负载；② **中途迁移**：压力升到「重」就**立刻**停掉本机的吃内存任务（后台任务 `background_stop` / 前台进程 `kill`）并用 `macmini_run` 重跑——能断点续跑就续，不能就整段搬，**不等当前任务跑完**。
  - **内存压力档位（工具按此判定，用 `memory_pressure` 可用百分比 + `vm.swapusage`）**：可用 <15%，或 swap 使用率 ≥80% 且可用 <35% = **重**；可用 <25%，或 swap ≥50% 且可用 <45% = **中**；其余**轻**。（swap 占用会滞留，所以不单看 swap 使用率——内存已经宽松就不报红。）
  - **行为口径**：「中」起把中等内存的活（npm/pnpm 脚本、vite/tsc、jest/vitest、xcodebuild、docker、Chrome headless、Electron、rsync 大批量）也往外推；「重」时除**几秒级命令**与**必须本机**的操作（GUI / 焦点 / 剪贴板 / arm64 产物 / 本机专属路径）外**一律走 macmini**（夜间禁时段除外，见上一条）。
  - **工具强制**：`extensions/macmini-use/` 每轮注入当前内存压力（`display:false`）；命令闸门在压力「重」时把中等内存命令也拦下（提示先停本机任务再搬）；任务进行中每 45 秒采样一次，升到「重」发一条 `deliverAs: "steer"` 的消息要求立刻迁移（6 分钟冷却，避免刷屏）；`macmini_status` 与 `/macmini status` 同时显示内存压力。逃生门仍是 `# AI_LOCAL_OK: <理由>`。
  - **pi 进程被杀后能查死因（2026-12-12 立）**：`~/.pi/agent/patch/pi-watch/` 常驻（LaunchAgent）每 15 秒记录内存压力、swap 与每个 pi 进程的 RSS，进程消失时自动在 ±3 分钟窗口里抓 `ReportCrash` 高水位记录 / `JetsamEvent` / 崩溃报告并归因；查：`python3 ~/.pi/agent/patch/pi-watch/watch.py log -n 20`。起因：2026-12-12 16:53 hl-review 的 pi 被 `SIGKILL`，本机日志被裁、事后查不出凶手。
- **macmini 上的模型两档名单（2026-11-11 立规；2026-12-01 用户改为两档，工具强制）**：macmini 上**不管是什么 harness（pi / 其它 CLI）**，能用的模型由**用户维护的两档名单**决定——`~/.pi/agent/patch/macmini-models/allowlist.json`：`defaultModels`（**无需用户授权即可用**）与 `authorizedModels`（**需用户当轮明确授权才可用**）。**当前默认名单一项**：`tokenplus/deepseek/deepseek-v4.1-flash-1017`（TokenPlus 固定快照，思考等级 `max`，与本机 `settings.json` 的默认模型一致）；**授权名单当前为空**，用户按需添加。两档之外的模型一律不准用；**默认名单跑不通时**（网络 / 凭证 / 模型报错，附错误原文）停下来向用户汇报原因，由用户决定怎么办，**不得自行改用任何模型顶替**（2026-12-06 起 macmini 不再经本机代理，模型请求直接打到 provider）。
- **清单怎么维护**：直接编辑 `allowlist.json` 的两个数组（`defaultModels` / `authorizedModels`），`model` 写 pi 能直接用的完整名（provider/model，与 `--model` 后面的值一字不差）；授权名单条目可写 `thinking` 字段（写了就要求放行时带该思考等级）。改完跑 `python3 ~/.pi/agent/patch/macmini-models/check.py`（加 `--ping` 会在 macmini 上逐个实测）。守卫每次调用实时读清单，改完不用重启会话。
- **授权名单怎么用**：授权模型不会被自动选中，`pick.py` 只从默认名单挑；要用它必须用户当轮明确同意，且命令末尾加 `# AI_AUTHORIZED_MODEL`、带 `--thinking max`（或写成 `--model …:max`）。两档之外的模型即使带标记也拦。
- **macmini 模型可用性怎么查**：`python3 ~/.pi/agent/patch/macmini-models/check.py --ping` 在 macmini 上逐个实测名单里的模型；选模型用 `python3 ~/.pi/agent/patch/macmini-models/pick.py`（它只从默认名单挑）。模型请求由 macmini 直接发往 provider（默认名单是 TokenPlus），没有常驻隧道 / 本机代理。
- **工具强制**：`extensions/macmini-model-guard.ts`——**两档名单驱动**：① 默认名单模型放行；② 授权名单模型只在命令带 `# AI_AUTHORIZED_MODEL` 时放行，条目写了 `thinking` 就要求命令带该等级；③ 两档之外的模型一律拦（带标记也不放）；④ 不带 `--model` 时校验 `settings.json` 的默认模型是否在默认名单里（当前 `tokenplus/deepseek/deepseek-v4.1-flash-1017`），防止「默认模型」绕过名单；⑤ 清单缺失 / 格式错误时保守拦截（`authorizedModels` 允许为空，只要求 `defaultModels` 非空）。拦截三类入口：本机 `ssh mac-mini '… pi …'`、macmini 本机上的同类启动（扩展随 `~/.pi/agent` 同步过去）、`macmini_run` 工具命令。标记 `# AI_AUTHORIZED_MODEL` 仅限用户当轮明确同意使用授权名单里的模型，AI 不得自行添加。
- **删除红线（2026-11-05 架构改造后；2026-12-23 调整）**：macmini 上的项目目录只是普通 clone（可从 GitHub 重建），删它无害；按需推过去的 `~/.pi/agent` 与 `~/.dev/private` 副本也不金贵（重推即可），但**远端递归删除这两个目录仍默认拒绕**（防误操作把远端弄成半成品）：`~/.dev/private` 需先有新鲜飞书快照（`patch/dev-snapshots/`，由 `extensions/snapshot-guard.ts` 强制），`~/.pi/agent` 改完发布 agents-infra 镜像同步 GitHub 即可（2026-12-04 改规）；其它路径的远端递归删除仍默认拒绝（`macmini_run` 需带 `# AI_REMOTE_RM_OK`）。

**macmini 上不留常驻会话。** 需要借它的资源 / 环境时**用 tmux 临时开会话、用完即清**（不常驻、不守护、不自动重拉）。

标准做法（**本机 → macmini**）：模型从默认名单里选。

```bash
# 1) 开临时会话（cwd 按需；模型用默认名单里的；先跑 pick.py 拿当前该用哪个）
python3 ~/.pi/agent/patch/macmini-models/pick.py
ssh mac-mini 'tmux new-session -d -s pi-<名字> -c <cwd> "pi -n <名字> --model tokenplus/deepseek/deepseek-v4.1-flash-1017 --thinking max"'

# 2) 派活（ask 阻塞等回复 / send 只通知）
ssh mac-mini '~/.pi/agent/npm/node_modules/.bin/pi-intercom ask --to <名字> --text "任务内容"'

# 3) 干完立即清理（不留常驻）
ssh mac-mini 'tmux kill-session -t pi-<名字>'
```

- **用完即清**：临时会话使命完成后必须 `tmux kill-session -t pi-<名字>`，不留在 macmini 上占内存；下次需要时再开（代价只是一次启动）。
- **超时**：`pi-intercom ask` 默认 120 秒；长任务加 `--timeout-ms <毫秒>`，或先 send 派活、稍后再 ask 问进度。
- **产物**：在 macmini 上产出的文件留在 macmini（本机如需取回需显式回传，如 `scp mac-mini:<路径> <本机路径>`）。
- **同步范围（2026-12-23 用户定：macmini 改为临时算力，常驻同步已撤）**：`~/Developer` 从不走同步（每台机器各自 `clone`、各自开 worktree，靠 GitHub 交换代码）；`~/.pi/agent`、`~/.dev/private`、`~/.agents` **不再用 Syncthing 常驻同步**——需要全局规则 / 技能时跑 `python3 ~/.pi/agent/patch/macmini-mirror/push.py`（约 4 MB，秒级），任务做完跑 `clean.py` 清理。本机仍然用 Syncthing 与手机同步 KeePass（与本项目无关）。macmini 为此恢复 GitHub 访问（用**独立凭证**，不与本机共用）。开工前先让 local main 与 `origin/main` 对齐、任务结束走完整提交 / PR / 合并链路，细节见 `docs/macmini-mirror.md` 与 commit / bump / release skill。
- **macmini 的 git 权限**：可以正常 `fetch` / 提交 / 推送，但**同样受 remote main 锁定约束**（改动走分支 + PR + CI）；旧的「严格 git 只读」守卫已撤除。
- **quant-agent 及其全部子项目在本机**：`~/Developer/` 下的目录即权威源，日常任务在本机会话做；macmini 上的同名目录只是普通 clone。

⚠️ **`~/.pi/agent` 仍是双向同步**：本机与 macmini 共用同一份全局能力层（规则 / 技能 / 扩展 / 脚本），改动会同步到对端；项目代码各自 clone、走 GitHub（push → PR → CI → merge）。同一仓库同一时间只在一台机器上做 git 写操作；提交 / 发版统一在本机做，非本机时同样走分支 + PR + CI。

### 跨机：`macmini_run` 与 Orca SSH host 的分工（2026-12-26 加，迁移 Orca 第 5 阶段）

迁移到 Orca 后，跨机有两条路，**默认仍走第一条**：

| 场景 | 用哪个 | 为什么 |
| --- | --- | --- |
| 把一次重活（编译 / 测试 / 转码 / 大扫描）丢到 macmini 跑完取结果 | **`macmini_run`（pi 扩展）** | 一次性命令的低开销路径；「要不要分流」的判断（本机内存压力、夜间 01:00–08:00 禁时段）只在 pi 扩展里，Orca 不管这些 |
| 让整个 agent / worktree 长期跑在 macmini 上（remote worktree、federated worker） | **Orca SSH host**（`--host ssh:…`，首次使用 Orca 自己在远端装 runtime） | Orca 原生支持远端 worktree 与 worker，能在手机上看进度 |

**Orca SSH host 的前置条件（2026-12-26 实测现状）**：

- 本机 Orca 里已登记 `mac-mini` / `mac-mini-lan` 两个 SSH 目标（`orca host list`，当前 `connected: false`，用时才连）。
- macmini 侧：`pi` 装在 `/Users/mac/.local/node/bin/pi`，但版本是 **0.0.13**——比 Orca 要求 pi structured chat 的 ≥1.0.4 更旧，**要先把远端 pi 升到 1.x** 才能在那边跑 Orca 的 pi 会话（终端型不受此限）。
- 项目 clone 已在 `~/Developer` 下（assistant-agent、agents-infra 等）；`~/.pi/agent` 也在，但按两机一致口径同步（`patch/macmini-mirror/push.py`）。
- 私有内容本体（`~/.dev/private`）在 macmini 上没有常驻同步（2026-12-23 起 macmini 改为临时算力）——要在那里长跑 agent 需先把它推过去或接受缺私有内容。

**暂不做的事**：macmini 上装 Orca runtime + 升 pi 属于重活（要与远端交互、装 Electron runtime），本机内存压力高时不做；等需要在 macmini 长跑 agent 时再一次性完成。
