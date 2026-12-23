# macmini 可用模型清单（用户动态维护）

2026-12-01 用户立：

> macmini 上面能够使用的模型设置两个名单：一个是无需用户授权即可使用的默认模型名单，
> 另外一个是需要用户授权才可以使用的模型名单。

两档之外没有第三种：默认名单全跑不通时**停下来向用户汇报**，不自动切到别的模型。

## 清单在哪

`allowlist.json`（本目录）。守卫 `~/.pi/agent/extensions/macmini-model-guard.ts`
**每次调用时实时读取**，所以改完不用重启会话、也不用改代码。

当前两档（2026-12-23）：

| 档位 | 完整模型名 | 说明 |
|---|---|---|
| 默认（无需授权） | `tokenplus/deepseek/deepseek-v4.1-flash-1214` | TokenPlus 1214，思考等级 `max`；与本机 `settings.json` 的默认模型一致（2026-12-23 加入） |
| 默认（无需授权） | `tokenplus/deepseek/deepseek-v4.1-flash-1017` | TokenPlus 固定快照，思考等级 `max`；保留作备选 |
| 授权（需用户同意） | （空） | 用户按需添加 |

## 授权名单怎么用

授权名单里的模型**不会被自动选中**——`pick.py` 只从默认名单里挑。要用它必须满足两点：

1. 用户当轮明确同意（AI 不得自行决定）；
2. 启动命令末尾加 `# AI_AUTHORIZED_MODEL`，条目写了 `thinking` 还要带该思考等级（如 `--thinking max`）。

两档之外的模型即使在命令里加了 `# AI_AUTHORIZED_MODEL` 也会被拦——先把模型加进某个名单再说。

## 选模型：pick.py

```bash
python3 ~/.pi/agent/patch/macmini-models/pick.py          # 看两档名单 + 本次该用哪个
python3 ~/.pi/agent/patch/macmini-models/pick.py --json   # 机器可读
python3 ~/.pi/agent/patch/macmini-models/pick.py --check-model <模型>   # 排查用：默认名单 exit 0
```

`pick.py` 直接取默认名单第一项，不做网络额度探测（名单里已没有需要查额度的模型）：

```
👉 本次用：tokenplus/deepseek/deepseek-v4.1-flash-1017
   原因：默认名单第一项（不做额度探测；跑不通就向用户汇报，不要自行换模型）
   启动：pi -n <名字> --model tokenplus/deepseek/deepseek-v4.1-flash-1017 --thinking max
```

跑不通时（网络 / 认证 / 模型报错）附错误原文向用户汇报，不要自行改用名单外的模型顶替。

## 怎么改

直接编辑 `allowlist.json`：

- `defaultModels` / `authorizedModels` 都是数组，字段 `{ "model": "provider/model", "display": "给人看的名字", "thinking": "max（可选）", "note": "备注（可选）" }`；
- `model` 必须写 pi 里能直接用的**完整名**（provider/model，与 `--model` 后面的值一字不差）；
- `defaultModels` 必须非空；`authorizedModels` 可以为空数组；
- `thinking` 写进授权名单时，放行要求命令带该等级；写进默认名单时，`pick.py` 会把 `--thinking` 一并给到启动命令。

改完跑一次校验：

```bash
python3 ~/.pi/agent/patch/macmini-models/check.py          # 只校验格式
python3 ~/.pi/agent/patch/macmini-models/check.py --ping   # 在 macmini 上逐个实测
```

## 守卫怎么用它

- 默认名单里的模型 → 放行，不需要任何标记；
- 授权名单里的模型 → 不带 `# AI_AUTHORIZED_MODEL` 就拦下（提示先取得用户同意）；
- 两档之外的模型 → 一律拦下，带标记也不放行；
- 命令不带 `--model` → 取 `settings.json` 的默认 provider/model，不在默认名单里就拦；
- 名单缺失 / 解析失败 → 保守拦截并提示修清单；
- 逃生标记：`# AI_AUTHORIZED_MODEL`（仅限用户当轮明确同意用授权名单里的模型，AI 不得自行添加）。

## 2026-12-23 变更（全局默认切 1214）

用户决定全局默认模型改为 `ds-1214-max`（`settings.json` / `models.json` 同步改）。
本清单同步把 `tokenplus/deepseek/deepseek-v4.1-flash-1214` 加进默认名单并排在第一位
（`pick.py` 取默认名单第一项），原 `1017` 保留作备选。

## 2026-12-06 变更（停用 magpie）

用户决定不再使用 magpie：原默认名单的 5 个 `magpie/auto/*` 模型全部移除，
`tokenplus/deepseek/deepseek-v4.1-flash-1017` 从授权名单移入默认名单
（它是停用 magpie 后 macmini 上可用的通用模型，与本机默认一致）。

同时移除：

- `extensions/magpie-quota.ts`（magpie 额度扩展）与对应文档；
- `patch/magpie-tunnel/`（本机 launchd 常驻的 SSH 反向隧道）及 `com.xhq.magpie-tunnel` 服务；
- `models.json` 里的 magpie provider（156 个模型）；
- `pick.py` 的额度查询逻辑（原 `extensions/magpie-quota.ts` 口径）。

## 2026-12-01 变更（从单清单 + 兜底改为两档）

- **`models` → `defaultModels`**、**`fallback` → `authorizedModels`**：用户点名的模型进默认名单，付费模型进授权名单；
- **取消自动兜底**：以前默认名单不可用会自动走付费模型，现在不自动切了，`pick.py` 给出「停下来向用户汇报」的结论。
