# 两个平台的模型白名单（固定，不在名单内的一律不调用）

> 定稿：**2026-12-19**。只有两个平台会充钱：**TokenPlus** 与 **WaveSpeed**。每个平台一份白名单，用途互不重叠——TokenPlus 负责日常与「换厂商复核」，WaveSpeed 负责前沿外援。价格是目录/公开价，以实际账单为准。

## 一、TokenPlus 白名单（6 个，含 1 个替补候选）

能力面：只有中文开源谱系（DeepSeek / Kimi / GLM / Qwen / MiniMax / Tencent / StepFun / Seed / Ernie…），**没有 GPT / Claude / Gemini**。所以它的角色是「主力 + 复核池」，不是前沿外援。

| # | 模型 ID | 角色 | 建议档位 | 参考价 USD /M（in / out） |
|---|---|---|---|---|
| T1 | `deepseek/deepseek-v4.1-flash-1017` | **L0 默认主力**（当前默认模型） | high | 0.09 / 0.37 |
| T2 | `moonshot-ai/kimi-k3.1-pro` | **L1 复核 A**：Moonshot 谱系、1M 上下文、开源最强 | max | 约 2 / 10 |
| T3 | `z-ai/glm-5.4` | **L1 复核 B**：智谱谱系，长文/规则一致性审查强；**不支持工具调用**，只给纯文本审查 | max | 约 2.1 / 6.6 |
| T4 | `qwen/qwen-3.8-max` | **L1 复核 C**：阿里谱系，`reasoning_effort` 可控，适合带推理的复算 | xhigh | 约 1.7 / 5.1 |
| T5 | `deepseek/deepseek-v4-pro` | **L1' 同厂加算力**：只用于「同一思路要更强」，**不能充当第二意见** | high | 约 1.3 / 4 |
| T6 | `hy4.1-flash`（腾讯混元，无斜杠前缀） | **1214 档的便宜替身**（2026-12-24 接入）：10 题 oracle 全部通过、工具调用与缓存正常；只作替补与「第四家」候选，**不进 L0 默认与必用复核组合** | high | 0.475 / 1.9（缓存 0.019，不分峰谷） |

> **T6 定位说明（2026-12-24 实测）**：折后价约 1214 的 0.6 倍、1017 促销价的 1.88 倍（30 天真实用量口径：1017 CNY 327 / hy4.1 CNY 613 / 1214 CNY 1021）。10 题 oracle（数值、逻辑、代码、规则审查、格式）首轮 9/10——C2 题思考跑飞耗尽 14k 输出预算、正文为空，重跑两次通过；同题输出 token 是 1017 的 3 倍以上。用法：**只走 `high` 档、max_tokens 给足、核对非空**；能力与 1017 持平、钱比 1017 贵，不能替代默认主力。

**复核必用 T2/T3/T4 中的两家**——它们分属三个不同训练谱系。T1 与 T5 同属 DeepSeek，和我的初判共享同一类偏差，不能当独立裁判。

## 二、WaveSpeed 白名单（4 个）

能力面：141 个模型，**含前沿三家**（Anthropic 15 / OpenAI 23 / Google 15）。这就是 L2 / L3 的唯一出口。OpenAI 兼容接口在 `https://llm.wavespeed.ai/v1`。

| # | 模型 ID | 角色 | 建议档位 | 参考价 USD /M（in / out） |
|---|---|---|---|---|
| W1 | `anthropic/claude-fable-5.2` | **L3 主力**：研究级数学、形式化推导、仓库级重构 | max（常规用 xhigh） | 8 / 40（cache 读 0.2） |
| W2 | `openai/gpt-6.3-astra` | **L2 主力**：竞态根因、自主长跑、前端 | max（常规 xhigh） | 8 / 40（cache 读 0.4） |
| W3 | `google/gemini-4-neon` | **第三方复核 / 长上下文**：与 W1、W2 不同厂商 | xhigh（成本敏感用 high） | 3 / 15 |
| W4 | `openai/gpt-6.1-sol` | **批量低价二审**：高级数学只比 Astra 低不到 1 分 | max | 2 / 10 |

## 三、明确不进白名单（以后不再重复讨论）

| 模型 | 理由 |
|---|---|
| `anthropic/claude-opus-5.5`、`claude-sonnet-5.5` | 被 W1 覆盖；只在 W1 额度耗尽时临时顶替，不进常备名单 |
| `google/gemini-4-carbon` / `gemini-4-argon` | 被 W3 覆盖（Neon 同代更便宜、长上下文更好） |
| `openai/gpt-6.2-astra` / `gpt-6-sol` / `gpt-5.6-*` | 被 W2 / W4 覆盖，留旧版只会让选型犹豫 |
| WaveSpeed 上的 qwen / deepseek / kimi / glm 系列 | 与 TokenPlus 重复，走 TokenPlus 更便宜、直连更稳 |
| 任何图像 / 视频模型 | 本白名单只管文本推理与代码 |

## 四、档位到白名单的映射（route.py 按此输出）

| 档 | 场景 | 平台 | 模型 | 档位 |
|---|---|---|---|---|
| L0 | 日常、文档、脚本、有 oracle 的修复 | TokenPlus | T1 | high |
| L1 | 口径复算、结论证伪（要不同前提） | TokenPlus | T2 + T3（或 T4）两家 | max / xhigh |
| L2 | 竞态根因、自主长跑、跨文件重构、前端 | WaveSpeed | W2（重构用 W1） | xhigh，难任务 max |
| L3 | 无 oracle 的长链推导（定理、证明、方法学判定） | WaveSpeed | W1 | max |
| 批量 | 大量小任务的二审 | WaveSpeed | W4 | max |

## 五、启用状态与前提

- TokenPlus：**已接**，key 在 `~/.pi/agent/auth.json` 的 `tokenplus`，目录 46 个模型。
- WaveSpeed：provider 已写入 `~/.pi/agent/models.json`（4 个白名单模型），**缺 key**——没 key 时 `pi auth check --provider wavespeed` 返回 `credentials_not_configured`，L2 / L3 按 SKILL.md 第五步降级。

### 凭据放哪儿（实测确认，别写错字段）

`models.json` 里两个字段含义不同，写反会静默失效：

- `api`：**协议形态**，固定写 `openai-completions`（不是 key！）
- `apiKey`：凭据，可写 `$ENV_VAR` 引用环境变量（如 `$WAVESPEED_API_KEY`）
- 真正的 key 放 `~/.pi/agent/auth.json` 的 `wavespeed` 条目：`{"type":"api_key","key":"<key>"}`

**`type` 必须是 `api_key`**（不是 `api`）——写错不会报语法错，只是 `pi auth check` 持续 `not_ready`，切线时才发现没接上（2026-12-19 实际踩过一次）。

两处（auth.json 或同名环境变量）任一处存在即可；都放也以 auth.json 为准。

验证三连：

```bash
pi auth check --provider wavespeed          # 期望 status=ready
pi --list-models | grep wavespeed           # 期望看到 4 个白名单模型
python3 scripts/route.py --check            # 白名单是否还在目录里
```

### 怎么「请教」（不会切换当前会话的模型）

加 provider 只是把模型**变为可选**，会话使用的模型只由 `/model` 或启动参数 `--model` 决定。实际请教走脚本：

```bash
~/.pi/agent/skills/llm-escalation/scripts/consult.sh \
  --model wavespeed/anthropic/claude-fable-5.2 --level max --prompt-file /tmp/consult.md
```

脚本内部执行的是：

```bash
pi -p --no-session -ne -nc -ns --model 'wavespeed/anthropic/claude-fable-5.2:max' "$(cat /tmp/consult.md)"
```

- `-p`：跑完即退；`--no-session`：不落盘、不污染会话
- `-ne -nc -ns`：不带我们的扩展 / AGENTS.md / 技能——让外援只用它自己的判断，不被我们的规则带偏
- `--model` 支持 `provider/id:<thinking>`，档位直接跟在冒号后（`max` / `xhigh` / `high`）
- 本会话的模型、上下文、会话文件全程不变；把返回文本当输入看完即可
- 脚本会先查凭据，并在先后打印英文 footer；余额不足时退出码 4（**不自动回退**）

TokenPlus 的复核同样走这个脚本，把平台换成 `tokenplus`，例：
`--model tokenplus/moonshot-ai/kimi-k3.1-pro --level max`。

## 六、复核模型的选择顺序（避免每次纠结）

1. 有数学/统计成分 → T4（qwen-3.8-max，可开推理）
2. 有长文/规则一致性成分 → T3（glm-5.4，纯文本）
3. 其余（代码、口径、数据） → T2（kimi-k3.1-pro，工具与多模态齐）
4. 要第二家时，取上面顺序里**下一个没用过的**——保证两家谱系不同。
