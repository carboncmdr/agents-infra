# 工作区与文件规则（细则）

> 本文件是全局 `~/.pi/agent/AGENTS.md` 的按需细则：私有目录接线、`.pi/` 边界、临时产物、版本隔离、规则引用。
> 触发条件与红线留在 AGENTS.md；执行对应操作时读本文件。工具强制常驻，不因细则移出而放松。

### 文件操作优先级（增改查优先，慎用删除）

- 面对文件任务优先「**增、改、查**」；**删除是最后手段**，优先用注释化、标弃用、迁移归档等「改」的方式替代。
- **读取优先**：先 Read 目标文件，禁止凭猜测或上下文推断文件状态。
- **编辑优先于重写**：能用 Edit 修改就不用 Write 重写整个文件；Write 仅用于新建或整体重构。
- **精确匹配**：Edit 的 `old_string` 必须与文件实际内容完全一致（含缩进换行），不一致宁可重读再改。
- **最小改动**：只改必要部分，不连带修改无关内容。

### 临时产物放 tmp/

- 不属于项目本身、不应被 git 跟踪的临时产物（生成的图片 / LOGO / 预览页 / 演示 HTML / 一次性脚本及输出 / 调试快照 / 给用户看一眼或临时验证的文件）一律放**项目根 `tmp/`** 下（可按用途分子目录），不放项目正式目录（`src/`、`docs/`、`assets/` 等）。
- **新建 `tmp/` 时必须确认 `tmp/` 已写入项目 `.gitignore`**（已有则检查、没有则追加，没有 `.gitignore` 则新建），绝不让临时产物被 git 跟踪。
- 汇报时给 `tmp/...` 的**项目相对路径**（cmux / 终端里可直接点开）；用户要求保留为正式文件时再迁移到正式目录。

### 私有内容目录 `~/.dev/private`（2026-11-05 用户立，工具强制）

项目里那些被 `.gitignore` 忽略、但**跨机需要保持一致**的私密内容——隐私待办（`TODO.local.md` / `TODO-archive.local.md` / `CHANGELOG.local.md` / `AGENTS.local.md`）、`backup/` 备份目录、本机文档（`docs/`）、交易凭证、素材图片等——**本体统一放 `~/.dev/private/<仓库名>/<相对路径>`**，项目里同名的位置放一个**软链接**指过来。这样「项目目录 clone 下来就是干净的公开仓库」和「私密内容跨机一致」同时成立：项目代码走 GitHub，`~/.dev/private` 是两机各自的本体（2026-12-23 起不再常驻同步，macmini 需要时用 `patch/macmini-mirror/push.py private` 推过去）。

- **工具**：`~/.pi/agent/patch/private-links/private-links.py`，清单 `manifest.tsv`（`仓库名<TAB>相对路径`，支持 `*` 通配）。四个子命令：`adopt`（把实体搬进 private 并原地建链接）、`materialize`（按清单建链接）、`check`（巡检：断链 / 被替换成实体 / 私有侧孤儿 / 未登记的忽略文件）、`restore`（取消接线，把本体搬回项目）。
- **不要手建软链接**：编辑器「写临时文件再 rename」的原子保存会把链接换成实体文件（之后就不再同步了），`git clean -fdx` 也会删掉被忽略的链接。一律用脚本重建。
- **`local` 文件一律这样接线，不用询问（2026-11-05 用户立）**：`*.local.md` / `*.local.json` 这类本机私有文件，新建或迁移时直接照本节做——本体放 `~/.dev/private/<仓库名>/<相对路径>`、项目里放软链、清单登记一行、仓库 `.gitignore` 加一行忽略（如 `AGENTS.local.md` / `*.local.md`），**不用先问用户**（用户原话：「以后 local 文件都这样做，不用询问」）。其中 `AGENTS.local.md` 会被 `extensions/local-context.ts` 自动加载进系统提示（见下节）。
- **新建 worktree 后必须跑** `private-links.py materialize <worktree 路径>`（工作区是新目录，链接不会自动出现），否则 worktree 里读不到 `.env` / `TODO.local.md` 这类内容。
- **不进 private 的东西**：缓存与构建产物（`node_modules` / `.venv` / `data_cache` / `dist` / `*.vsix`）、以及**机器本地配置**（`settings.local.json`、`DATA-LOCATION.local.md` 等）——后者本来就该两台机器各自不同，塞进去等于把差异强行同步成互坑。
- **`.git/info/exclude` 由工具维护**：软链接在 git 眼里是**文件**，而仓库 `.gitignore` 里常见的是带尾斜杠的目录规则（`docs/`、`backup/`），匹配不到软链接，会让它变成未跟踪文件被 `/add` 误收。工具会自动把这些路径写进仓库本地的 `.git/info/exclude`（**不改仓库里的 .gitignore**，避免为了一点本地接线去改公开仓库）。
- **收尾巡检**：会话结束前的仓库自检里顺带跑一次 `private-links.py check`（0 问题才算干净）。

### 本机私有规则文件 `AGENTS.local.md`（2026-11-05 用户立，工具强制）

pi 只认 `AGENTS.override.md` / `AGENTS.md` / `AGENTS.MD` / `CLAUDE.md` / `CLAUDE.MD` 这 5 个上下文文件名，**没有 `.local.md` 变体**；`extensions/local-context.ts` 补上了 `AGENTS.local.md`。

- **语义**：追加进系统提示（section `local_context`），**不替代**同目录的 `AGENTS.md` / `CLAUDE.md`；功能等价于 `.pi/APPEND_SYSTEM.md`，但文件名自带「私有不公开」语义。
- **搜索范围**：`~/.pi/agent/AGENTS.local.md` 优先，然后从 cwd 逐级向上到根，每级最多一个，远的在前。`-nc` / `--no-context-files` 时一并跳过。
- **强制（核心）**：加载前做 git 安全校验——**已被跟踪**或**未被 `.gitignore` 忽略**的文件一律不加载，只注入「为什么没加载 + 去补 .gitignore」的提示。不在 git 仓库里的目录放行。
- **用法**：项目根放一个**被忽略的** `AGENTS.local.md`（推荐本体放 `~/.dev/private/<仓库名>/AGENTS.local.md`、项目里放软链接，用 `private-links.py adopt` 维护，别手建链接）。
- **边界**：只认 `AGENTS.local.md` 一个名字，**不认 `CLAUDE.local.md`**；要迁移就改名或加一个指向同内容的软链。细则见 `docs/local-context.md`。

### 共享目录的保护（2026-11-05 立，2026-12-04 修订，工具强制）

`~/.pi/agent`（全局能力层）与 `~/.dev/private`（私有内容本体）都允许任何会话（含 macmini）改删内容，但**保护方式不同**：

- **`~/.pi/agent`：以 GitHub 镜像为兜底，不再要求飞书快照（2026-12-04 用户改规）**。改完 skills / AGENTS.md / docs / patch / extensions 后，按既定流程发布 `agents-infra` 镜像到 GitHub（`python3 ~/.pi/agent/patch/agents-infra-publish/publish.py`，已授权自动执行、不询问）；GitHub 提交历史就是回滚依据。`snapshot-guard.ts` 对该目录的写入 / 删除不再拦截。
- **`~/.dev/private`：仍要求改前快照**。它是私有内容本体（项目里只有软链接指过来），无法从 GitHub 重建。做法：`python3 ~/.pi/agent/patch/dev-snapshots/dev-snapshots.py snapshot private`。快照 = `tar.gz`（`~/.dev/snapshots/`）+ 上传飞书云盘 `dev-snapshots/private/`，本地与云端各留最近 5 份。守卫在写入 / 删除前检查令牌——普通写入要求 **30 分钟内的快照**、删除 / 移动类要求**快照与当前内容完全一致**；令牌在 `~/.dev/private/.state/snapshot-token.json`（随 Syncthing 同步，任一侧做的快照另一侧也认）。上传失败不写令牌，后续改动继续被挡。
- **恢复**：`dev-snapshots.py restore private [--name <文件名>]`——恢复前会自动先给现状留一份，不冲掉当前内容。
- **两个目录的根本身永远不许删**（删了本体就没了、无法从 GitHub 重建）；`snapshot-guard` 无条件拦截 `rm -rf ~/.pi/agent` / `rm -rf ~/.dev/private` 这类命令。

### `.pi/` 目录只放 pi 自己要读的东西（2026-10-28 用户立；工具已硬拦截）

`.pi/`（项目级）是 **pi 的配置目录**，不是「项目里的一个隐藏文件夹」。判断标准只有一条：**pi 自己会不会去读它？** 不会——就禁止放进去，哪怕只是想躲开某个检查、或者图省事。

- **项目级 `.pi/` 允许的内容（pi 明确会读，已按官方文档核实）**：`settings.json`、`extensions/`、`skills/`、`prompts/`、`themes/`、`npm/`、`git/`、`sessions/`，以及根目录下的 `APPEND_SYSTEM.md`（追加系统提示）与 `SYSTEM.md`（整体替换系统提示）——这两个 2026-10-30 按 `docs/usage.md`「System Prompt Files」补进白名单，此前漏列。除此之外一律不许新建。
- **别的东西该放哪**：
  - **git 钩子** → 仓库 / worktree 的 gitdir（`.git/hooks/`；多 worktree 场景放该 worktree 自己的 `.git/worktrees/<名字>/hooks/` 并用 `core.hooksPath` 指过去），**绝不放 `.pi`**；
  - **临时产物** → 项目 `tmp/`（见上一节）；
  - **项目自己的脚本 / 配置** → 项目正式目录（`scripts/`、`tools/` 等，该提交就提交）；
  - **只对本机生效、又不想进仓库** → `.git` 内部（如该 worktree 的 gitdir）或项目外的本机配置目录。
- **为什么**：① 该目录会随模板重建 / 换指向被整体重置，`core.hooksPath` 指过去就失效——而 git 遇到不存在的 hooks 目录**不报错、直接跳过所有钩子**，保护无声消失；② pi 启动会扫 `.pi/` 下固定名字做迁移检查（`.pi/hooks/` 会被当废弃目录反复告警）；③ 换 worktree / 重建配置会把混进去的东西带走。
- **存量**：发现 `.pi/` 下有非 pi 内容，当场迁走并修好引用（如 `core.hooksPath`），不留在原地。
- **全局 `~/.pi/agent/`**：同理——非 pi 资源的内容按团队既有约定放 `patch/`（自建脚本 / 补丁）、`docs/`（说明文档），不散放在 agent 根目录。
- **工具强制**：`~/.pi/agent/extensions/pi-dir-guard.ts`——写 / 编辑类工具的目标路径落在 `.pi/` 下非白名单条目、shell 命令里「写动作 + `.pi/` 下非白名单条目」同时命中、或任何把 `core.hooksPath` 指向 `.pi` 的命令，一律拦截；只读命令（`ls` / `cat` / `grep`）与全局 `~/.pi/agent/` 不受影响。逃生门：命令末尾加 `# AI_ALLOW_PI_DIR`（须用户当次授权，不得擅自加）。
- **已知局限（诚实声明）**：守卫按命令文本里出现 `.pi/` 判断，`cd .pi && mkdir hooks` 这类「先切目录再用相对路径写」绕得过去；也可能误报（命令里同时有写动词和一个只读的 `.pi` 路径）。它是下限防线，判断靠本条规则。

### 运行版本与开发版本隔离（禁止 npm link / 本地直跑开发源码）

- 「实际在用的运行版本」与「开发中的版本」严格隔离：开发中的代码必须走完整发布流程（打 tag + GitHub Release）后才可在实际环境使用；实际使用的版本必须从 Release 产物重新安装，**禁止 `npm link`（及 pip editable、软链接等一切等价手段）把开发目录挂为全局命令，禁止常驻服务直跑开发目录源码**。
- 自检：`npm list -g <pkg>` 出现 `-> .../Projects/...` 箭头即违规，立即按发布 + 重装纠正；`ps` 查常驻进程脚本路径指向开发目录即违规。
- 某修复尚未发版时正式环境就是用不上它——这是隔离的固有代价，不构成跳过发布流程的理由。边界：开发目录内部自测（不起全局命令、不做常驻指向）不受限。

### 项目级 rules 的 @ 引用纪律

- 项目级规则文件没有按文件名自动加载的机制，文件进入上下文的唯一途径是进入项目根的 `AGENTS.md`：**项目新增 rule 文件 → 同步在项目 `AGENTS.md` 加 `@` 引用**（路径 + 一句话摘要）；**删除 rule 文件 → 同步去掉引用**；定期核对两边一致（目录有文件没引用 = 漏加载白写；引用了但没文件 = dangling 引用）。
- 全局规则只存在于全局 `~/.pi/agent/AGENTS.md`（rules/ 目录已废弃删除）；**新增全局规则直接写入全局 `AGENTS.md` 对应章节**。`CLAUDE.md` 是其它 harness 的规则文件，已弃用（2026-11-05；2026-11-11 起全面不维护）——任何地方都不要再新建，存量见上方「本团队只用 pi」条。
