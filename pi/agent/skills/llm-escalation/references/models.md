# 模型能力参考表（按细分榜，非综合分）

> 快照日期：**2026-12-19**。榜单每月都会变，用之前先看本页底部「刷新方法」；超过 45 天未刷新就把本页数字当参考、不当作依据。

## 一、按任务细分的最强者

| 细分能力 | 榜单 | 第一 | 关键分（档位） |
|---|---|---|---|
| 研究级数学 | FrontierMath v2 Tiers 1-3（Epoch AI，285 私有题，可用 Python） | Claude Fable 5.2 | 95.1%（max） |
| 同上，第二 | 同上 | GPT-6.3 Astra | 94.4%（max） |
| 同上，性价比 | 同上 | GPT-6.1 Sol | 93.7%（max），单价约四分之一 |
| 最新比赛题 | MathArena（IRT 期望分） | GPT-6.3 Astra | 97.7% ±2.6%（max），每题约 USD 9.29 |
| 论文级 / 竞赛数学（新题） | MathArena | Gemini 4 Neon | 84.8%（high），每题约 USD 14.19 |
| 自主终端长跑 | Terminal-Bench 4.1（官方，模型+agent） | GPT-6.3 Astra（Codex） | 68.18%（max） |
| 同上，第二梯队 | 同上 | Fable 5.2 / Opus 5.5 | 65.76%（max） |
| 仓库级修 bug | SWE-bench Pro / FrontierSWE v2 | Claude Fable 5.2 | 93% / 69.9% |
| 前端代码 | Frontend Code Arena | GPT-6 Astra 系 | 1793（第一） |
| 网页生成 | WebDev Arena | Gemini 4 Carbon | 1768 |
| 形式化证明（Lean 4） | PutnamBench | 专用 prover（非通用模型） | 100% |
| 开源权重最强 | 多榜综合 | Kimi K3.1 Pro | Terminal-Bench 4.1 64.14%（max） |

## 二、三个「不要用」的榜

- **FrontierMath Tier 4**：43 题已被打穿，多家并列 100%，没有区分度。
- **AIME 2026 / HMMT Feb 2026**：榜首多为厂商自报、无独立复现，且新一代旗舰未参赛。
- **SWE-bench Verified**：2026-09 已被维护方归档（饱和），不再跑新模型。

## 三、档位常识（跨榜通用）

- **max 不是默认答案**：多数任务上 max 相对 xhigh 只多 0.2～0.4 个点，成本翻倍以上；只有「无 oracle 的长链推导」值得 max。
- **高分档不一定更好**：有模型在更高档位上反而降分（成本涨、过度思考），升级档位后要复测。
- **每任务成本 ≠ 单价**：单价便宜的模型可能因输出长而每题更贵（数学长推理上见过单价一半、每题贵 53% 的情况）。
- **厂家默认档普遍偏低**：不少模型 API 默认是 medium，报出的成绩却是 max 档的，别把两者混为一谈。

## 四、当前实际接得上的模型（本机）

以 `~/.pi/agent/models.json` 为准，写本页时只有：

- TokenPlus：DeepSeek V4.1 Flash（固定快照 / 自动路由）、hy4.1-flash（腾讯混元 Flash，2026-12-24 接入，1214 档的便宜替身）
- 火山 coding-plan：GLM 5.3 / 5.3-flash、Doubao Seed 2.1、DeepSeek V4 Pro / V4.1 Flash、Kimi K2.7-Code / K2.8-Preview / K3、MiniMax M3
- 百炼：Qwen3.8-Max（xhigh 可用）

→ 结论：前沿三家（OpenAI / Anthropic / Google）**未接入**，所以 L2 / L3 目前只能降级处理（见 SKILL.md 第五步）。

## 五、刷新方法（每月一次，约 10 分钟）

1. 查细分榜，别查综合榜：
   - 数学：Epoch AI FrontierMath v2（Tiers 1-3 与 Tier 4 分开看）、MathArena
   - 代码：Terminal-Bench 官方榜（注意版本号，4.0/4.1 与 2.x 不可比）、SWE-bench Pro（标准化脚手架那份）、FrontierSWE v2
   - 前端：Frontend Code Arena / WebDev Arena
   - 形式化：PutnamBench
2. 每个榜只看**前三名 + 它们各自的推理档位**，并记下「谁在哪个档位跑的」。
3. 更新本页第一张表与 SKILL.md 的模型分配表；只改数字与名字，不改决策逻辑。
4. 若某细分的第一名换了厂商，检查 SKILL.md 里「换厂商」的复核组合是否还成立。
