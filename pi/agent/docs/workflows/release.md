# 提交、发版与 CHANGELOG（细则）

> 本文件是全局 `~/.pi/agent/AGENTS.md` 里提交 / 发版 / 版本核对 / CHANGELOG 六节的完整细则。
> 触发条件与红线留在 AGENTS.md；需要执行提交、发版、版本核对、记录 CHANGELOG 时读本文件。

## 提交必须走 commit skill（禁止裸 git commit，2026-11-11 用户立）

**`git commit` 只能由 `/commit` 流程发出，禁止在 bash 里手写裸 commit。** 原因不是形式主义：commit skill 在提交前要做两门检测——**敏感内容扫描**（gitleaks 确定性扫描 + AI 语义扫描：财务状况、个人隐私标识、敏感叙述）与 **cache 检测**；手写裸 commit 直接跳过这两门，等于把安全阀绕开。2026-11-11 当天就绕过三轮（拆文章、登记子项目、补规则各一次），其中一轮因此漏了发版、靠 `settle-repo-check` 事后兜底才发现——漏发版只是可见的后果，**漏掉敏感扫描的后果是永久的**（一旦进 git 历史就只能重写全部历史 + force push）。

- **正确姿势**：`/commit`（用户主动触发，或 `/add` 预检完全干净后的自动衔接）。流程内 commit 与 push 用 `&&` 串成一条，带 `# AI_AUTHORIZED_COMMIT` 标记。
- **授权不免检**：用户当轮说「提交吧」也不构成跳过 skill 的理由——授权解决的是「能不能提交」，skill 解决的是「该不该提交」（扫描结果可能让这次提交不该发生）。两者都要过。
- **工具强制**：`extensions/git-commit-guard.ts` 放行前查 `state/commit-gate.json` 这张闸门。闸门只由 `/commit` 流程用 `python3 ~/.pi/agent/patch/commit-gate/gate.py begin` 打开（默认 30 分钟），流程结束 / 失败 / 命中检测终止 / 用户中断都要 `gate.py end` 关上；裸 commit 会被直接拒，报错信息里给出开闸与关闸命令。
- **边界**：本条只管「用什么流程提交」，不改变下方授权与暂存区规则；`~/.pi/agent` 这类不是 git 仓库的目录、以及脚本自己内部执行的 git 操作（如 agents-infra 发布脚本、`worktree-adopt.py`）不受影响。

## commit skill 的触发与终止

- **触发来源两种（2026-10-01 修订）**：① 用户当前 `/commit` 指令——只看当前消息、不看历史（历史消息里的 `/commit` 不触发续跑或重跑）；当前消息字面含 `/commit` 仍要先理解意图——讨论 / 举例 / 引用不算，只有「用户当下明确要执行提交」才走流程；② add skill 预检完全干净后的自动衔接（2026-10-01 用户立）——本次 `/add` 预检结果「至少 1 个文件加入暂存区 + 需人工过目 0 个 + 不建议入库 0 个」时，由 add skill 直接进入本流程。除这两种来源外不得触发（不自发、不续跑、不自动进入）。
- **命中即彻底终止，不暂停续跑**：流程中一旦命中敏感内容扫描或 cache 检测，立即终止（不 commit / push），不存在「暂停 → 续跑」；要再次提交须重新触发（用户重新输入 `/commit`，或重新 `/add` 并预检完全干净）从头走完整流程。

## 版本信息一致性（VERSION 文件为唯一权威）

项目根 `VERSION` 文件是整个项目版本号的**唯一权威来源**，所有涉及版本信息的文件（`package.json` 的 `version`、CHANGELOG、README 徽章与正文、`package.nls.json`、构建产物命名等）必须与它**核心数字一致**（major.minor.patch 逐一相同）。前缀差异允许（`v1.2.3`、`Version 1.2.3`、`"version": "1.2.3"` 与 `1.2.3` 一致）；后缀（`-beta`、`-rc.1` 等）不自动豁免，需判断是否有意区分。手动改版本号先改 `VERSION` 再同步其它引用处，避免基线漂移。`VERSION` 与 `CHANGELOG.md` 是项目标配（任何项目都必须有，缺失由 commit skill 第 9m 步自动新建）。/commit 流程做一致性检测，不一致即彻底终止。

**项目若还有自带版本号的对外发布物**（如群公告 `docs/community/announcement.txt`），其版本号必须与 `VERSION` **完全一致**——同一套编号，bump 一个必须同步 bump 另一个（2026-10-02 立）。这条由工具强制：全局 git pre-commit hook + pi 端 `version-guard.ts` 两层拦截 commit / tag（仅当仓库同时存在 `VERSION` 与 `docs/community/announcement.txt` 时生效，其它项目零影响）；逃生门与详细判定见守卫说明。

## 版本发布状态必须实测 GitHub Release

判断「某版本是否已发布」必须实测：`gh release view vX.Y.Z -R <owner>/<repo>`（返回 Release 详情即已发布、`not found` 即未发布）或 `gh release list`；`git tag -l` 作旁证。**不得凭 VERSION / package.json 版本号、CHANGELOG 条目、commit 历史（「bump to X」只说明版本号改了、不等于已发布）、工作区状态推断**——这些在发版前就会就位，是必要不充分条件（曾因轻信 git log 快照把改动塞进已发布条目被纠正）。口径：**版本号取值看 VERSION，发布状态看 GitHub Release**。

## 发版失败一律递进版本，失败历史原样保留（2026-11-12 用户立）

发版构建（如 cmux 的 `build-macos`）失败时，**不用「同版本重试」、不改写或删除已经建出来的东西**：

- **不删、不改**已存在的 tag 与 GitHub Release——哪怕它没有构建产物、或产物内容是坏的。它们是失败历史，原样保留。
- **不移动 tag**：不用 `git tag -f`、不用 `git push --force` 改写 tag 指向。
- **递进一个版本**：把 `VERSION` bump 到下一个修订号（r19 失败 → r20 → r21 …），在新版本里修掉问题后重新发版；CHANGELOG 写清这次失败的原因与补救。
- 允许给失败版本的 Release **追加**一句说明（「构建失败，由 rN 取代」）——只追加，不删改原有内容。

理由：改写 / 删除已发布的 tag 是不可逆操作，会让人手里的引用、缓存的发布记录、Release 页面的历史证据失真；递进版本则让「哪次成功、哪次失败」完整可查。用户原话：「以后发版失败都是递进一个版本，保留失败历史记录原样不动。」

工具强制：`release-history-guard.ts` 拦截删除 / 改写已发布 tag 与 Release 的命令（`git tag -d`、`git push --delete <tag>`、`git push --force <tag>`、`gh release delete`、`git tag -f`），逃生门 `# AI_AUTHORIZED_RELEASE_HISTORY` 仅限用户当轮明确要求。

## CHANGELOG 记录纪律（每次增删改必记 + 防回归）

项目根有 `CHANGELOG.md` 时，**每一次文件增删改操作**（新建、编辑、重命名、删除，含 skill / rules / 配置 / 文档变更）都必须记录，且写清**为什么改**（触发原因 / 要解决的问题）+ **改了什么**（具体变更内容），按「新增 / 变更 / 移除」分类。**记录不用问**——改完直接顺手记入，问「要不要记」是多余的反 confirm。`CHANGELOG.md` 为项目标配（缺失由 commit skill 第 9m 步自动新建）。边界：只读查看不产生变更的不记；盯盘高频信号写 `signals/` 属运行时数据流不逐条记，但信号**机制**变更必须记。

### 溯源与防回归（核心要求）

新改动涉及 CHANGELOG 已有记录的文件 / 功能 / 规则时，必须：① **回溯历史条目**，理解当初为什么改；② **评估回归风险**——新改动是否删除 / 弱化了当初的修复逻辑、恢复了被移除的问题行为、改变了当初设定的参数 / 条件 / 边界；③ 有回归风险**必须立即、明确告知用户**（原来解决什么问题、新改动哪部分会破坏它、不处理的后果、建议的处理方式：保留修复 / 兼容调整 / 接受回归并记录）；④ 无回归则照常执行。

## 先 build + unit-test 通过再 Release（2026-12-27 用户立）

发版的顺序是「tag → 构建与测试全绿 → Release」，不是「tag 一推就算发了」。

- **不许先宣布发布**：tag 推上去时构建 / 测试通常刚开始（cmux 的 build 约 86 分钟、unit-tests 更久），此时只有 tag、还没有 Release——汇报只能说「tag 已推、CI 进行中」，不能说「已发版」。
- **Release 创建前置**：该 tag 的构建 workflow 与测试 workflow 必须全部 `completed` + `success`。用 `gh run list` 或 `gh api repos/<owner>/<repo>/actions/runs` 逐条确认，缺一条就等，有失败就走递进版本规则。
- **workflow 自动建 Release 的项目**（build 成功后由 `workflow_run` 建 Release 并挂资产）：创建条件必须同时覆盖构建与测试。测试并行跑、失败只标红自己、Release 照样建的实现不合格，先改 workflow（走项目 PR）再发版。
- 想提前验证：`workflow_dispatch` 从 main 跑一次构建 + 测试，绿了再打 tag。
