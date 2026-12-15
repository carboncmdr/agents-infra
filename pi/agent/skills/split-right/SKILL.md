---
name: split-right
description: 在 cmux 里一条命令把已有 tab 搬到左/右/上/下新分屏（封装 cmux split-off），快速搭左右对照版面：不点 Split Right 按钮、不鼠标拖、不多出空终端、TUI 进程不重启。MUST USE 当用户说「分屏」「左右对照」「split right」「把这个 tui 放到右边」「把文档挪到左边」「一边看文档一边敲命令」「cmux 怎么分屏」「把两个终端并排」等任何要把现有面板并排的场景；也用于把指定 surface（如 markdown 面板）搬到新分屏、或只分屏不夺焦点。NOT for：新建空分屏（用 cmux new-split）、新建 workspace、跨窗口搬 tab、非 cmux 终端（Ghostty / iTerm）里的分屏。
---

# split-right（cmux 一键左右对照）

把一个**已经在用**的 tab 搬到指定方向的新分屏，原 pane 保留其余 tab——不新建空终端、不鼠标拖、surface 身份不变（TUI 进程不重启，pi 自己在被搬的 surface 里也安全）。

底层就是 cmux 原生命令 `cmux split-off`，脚本只补了三件事：默认取当前 surface、搬前校验源 pane 不会变空、默认把焦点跟过去。

## 用法

```bash
# 默认：当前 tab（$CMUX_SURFACE_ID）搬到右边，焦点跟过去
bash ~/.pi/agent/skills/split-right/scripts/split-right.sh

# 搬到左边 / 上边 / 下边
bash ~/.pi/agent/skills/split-right/scripts/split-right.sh left

# 搬另一个 tab（例如把 md 文档搬到右边，自己留在原地继续敲）
bash ~/.pi/agent/skills/split-right/scripts/split-right.sh --surface surface:7 --focus false

# 只看校验结果与将执行的命令，不动布局
bash ~/.pi/agent/skills/split-right/scripts/split-right.sh --dry-run
```

| 参数 | 默认 | 说明 |
|---|---|---|
| 方向（位置参数） | `right` | `left` / `right` / `up` / `down` |
| `--surface` | `$CMUX_SURFACE_ID` | 要搬的 surface：UUID 或 `surface:N` 引用 |
| `--workspace` | `$CMUX_WORKSPACE_ID` | 解析引用与校验用的 workspace；只在显式传入时才转发给 cmux |
| `--focus` | `true` | 搬完把焦点放到被搬的 surface；`false` = 保持原地 |
| `--dry-run` | 关 | 只校验 + 打印命令 |

退出码：`0` 成功；`2` 参数错；`3` 找不到 surface / cmux；`4` 源 pane 只剩一个 tab；`5` cmux 返回失败。

## 等价原生命令

```bash
cmux split-off --surface "$CMUX_SURFACE_ID" right --focus true
```

- `--surface` 是必填项，不写会报 `requires --surface`；本 skill 用 `$CMUX_SURFACE_ID` 补齐
- `--focus` 原生默认 **false**（布局命令默认不动焦点），所以手动敲命令时要显式带 `true`
- 与「把 tab 拖到 pane 边缘」、socket 的 `surface.split_off` / `drag_surface_to_split` 是同一套实现
- 键盘等价物：`⌥⇧⌘→`（Move Surface to Pane on Right），菜单 View 与命令面板 `⌘⇧P` 里同名

## 和内置快捷键的差别（该用哪个）

| | 本 skill（`split-off`） | `⌥⇧⌘→` |
|---|---|---|
| 目标方向已有 pane | **总是**新建一层分屏 | 优先搬进已有 pane |
| 源 pane 只剩这一个 tab | 拒绝（见下） | 允许，并在腾空的 pane 补一个新终端 |
| 触发方式 | 命令行 / 脚本 / 会话里一次调用 | 键盘 |

要「干净地新建一层」用本 skill；要「快速把 tab 塞进旁边已有 pane」用快捷键。

## 唯一硬性边界：源 pane 不能只剩它一个 tab

搬走会让源 pane 变空时，cmux 直接拒绝（`invalid_state: splitting off would leave the source pane empty`）。脚本在搬之前就用 `cmux list-panes --json` 查到该 pane 的 `surface_count`，小于 2 时提前拦住并给出两条出路：

1. 先在源 pane 里开第二个 tab：`cmux new-surface --type terminal --pane pane:N`（或把另一个标签页拖进去），再搬；
2. 直接用 `⌥⇧⌘→`——它允许搬走并在原处补一个终端（代价正是你不想要的那个空标签页）。

## 找别的 tab 的 surface

```bash
cmux list-panes --workspace "$CMUX_WORKSPACE_ID" --json | jq '.panes[] | {ref, surface_count, surface_refs}'
cmux list-pane-surfaces --pane pane:1000190007        # 人读版：带标题与 * 选中标记
```

## 环境前提

- 在 cmux 的终端里跑（`$CMUX_SURFACE_ID` / `$CMUX_WORKSPACE_ID` 已注入）。本机当前 `automation.socketControlMode = automation`，从 Ghostty 等外部终端也能连；若改成 `cmuxOnly`，外部终端会被拒（`Access denied`）。
- 校验依赖 `jq`（本机 `/usr/bin/jq` 已有）；缺 jq 时脚本跳过预检，交给 cmux 自己报错。

## 验证与回退

```bash
# 搬完的布局（脚本成功后会自己打印一遍）
cmux list-panes --workspace "$CMUX_WORKSPACE_ID" --json | jq -r '.panes[] | "\(.ref) tabs=\(.surface_count) selected=\(.selected_surface_ref)"'

# 搬错了：搬回原 pane（原 pane 还在时有效）
cmux move-surface --surface surface:7 --pane pane:3 --focus true
```

## 实现要点（scripts/split-right.sh）

参数解析 → 取 surface（`--surface` 优先，否则 `$CMUX_SURFACE_ID`）→ 用 `cmux list-panes --json` 定位所在 pane 并检查 `surface_count` → 调 `cmux split-off --surface … <direction> --focus …` → 打印结果与当前 pane 摘要。`--dry-run` 停在打印命令那一步。
