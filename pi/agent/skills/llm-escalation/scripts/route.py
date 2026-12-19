#!/usr/bin/env python3
"""按客观特征给出模型升级决策（LLM 路由）。

用法：
  python3 route.py --oracle none --files 12 --nondeterministic --failed 2 --kind race
  python3 route.py --oracle strong --kind refactor
  python3 route.py --oracle none --files 2 --kind proof --irreversible --log

判定逻辑见 SKILL.md 第二步；模型分配见 SKILL.md 第三步。
本脚本只做确定性的档位判定与记账，不调用任何模型。
"""

import argparse
import csv
import os
import sys
from datetime import datetime, timezone

LEDGER = os.path.expanduser("~/.pi/agent/state/llm-escalation/ledger.csv")

LEDGER_FIELDS = [
    "ts", "task_kind", "oracle", "files", "nondeterministic",
    "irreversible", "failed_rounds", "level", "model", "cost_usd",
    "resolved", "my_initial_call", "notes",
]

# 任务类型 -> (单独用时会落到的档, 首选模型, 首选档位, 备选, 每题估算成本 USD)
KINDS = {
    "proof":     ("L3", "Claude Fable 5.2", "max",   "GPT-6.3 Astra (max)；落地用专用 prover + 内核反馈", 14.6),
    "redteam":   ("L2", "Claude Fable 5.2", "max",   "复核 Gemini 4 Neon (xhigh)，必须换厂商", 14.6),
    "refactor":  ("L2", "Claude Fable 5.2", "xhigh", "GPT-6.3 Astra (max)", 17.7),
    "race":      ("L2", "GPT-6.3 Astra",   "max",   "Claude Fable 5.2 (max)", 5.5),
    "recompute": ("L1", "Qwen3.8-Max",      "xhigh", "Kimi K3.1 Pro (max)，换厂商即可、不必最贵", 1.0),
    "ui":        ("L2", "GPT-6.3 Astra",    "max",   "Gemini 4 Carbon (high)", 5.5),
    "bulk":      ("L1", "GPT-6.1 Sol",      "max",   "GPT-6.2 Sol (max)", 1.1),
    "doc":       ("L0", "默认模型",          "high",  "无", 0.0),
    "none":      ("L0", "默认模型",          "high",  "无", 0.0),
}

LEVEL_ORDER = {"L0": 0, "L1": 1, "L2": 2, "L3": 3, "L4": 4}


def decide(args):
    reasons = []
    level = KINDS[args.kind][0]

    # 规则 1：有强 oracle 就不升级
    if args.oracle == "strong":
        if level in ("L2", "L3"):
            reasons.append("O=strong（有编译/测试可机械判错）→ 降到 L0，自己迭代更快")
            level = "L0"
        else:
            reasons.append("O=strong → 保持 L0")

    # 规则 2：无 oracle + 不可逆 = 必须至少 L2
    if args.oracle == "none" and args.irreversible:
        if LEVEL_ORDER[level] < 2:
            reasons.append("O=none 且不可逆（错了不报错、代价收不回）→ 至少 L2")
            level = "L2"

    # 规则 3：研究级推导才给 L3
    if level == "L3" and not (args.oracle == "none" and args.kind in ("proof", "redteam")):
        reasons.append("不属于无 oracle 的长链推导 → 从 L3 降到 L2（max 相对 xhigh 多为噪声）")
        level = "L2"

    # 规则 4：非确定性且已失败两轮以上
    if args.nondeterministic and args.failed >= 2 and LEVEL_ORDER[level] < 2:
        reasons.append("N=是且已失败 %d 轮 → 不再试第三轮，升到 L2" % args.failed)
        level = "L2"

    # 规则 5：波及面大且 oracle 不够强
    if args.files >= 10 and args.oracle != "strong" and LEVEL_ORDER[level] < 2:
        reasons.append("S=%d 个文件且 O≠strong → 升到 L2" % args.files)
        level = "L2"

    # 规则 6：换厂商的独立复算永远停在 L1
    if args.kind == "recompute":
        if level != "L1":
            reasons.append("口径复算要的是「不共享你的前提」，不是智力 → 固定 L1")
        level = "L1"

    # 规则 7：纯文档/调研一律不升级
    if args.kind in ("doc", "none") and level != "L0":
        reasons.append("文档 / 调研 / 脚本 / 流程类 → L0")
        level = "L0"

    if not reasons:
        if level == "L0":
            reasons.append("未命中任何升级条件 → 自己做")
        else:
            reasons.append("未命中阈值但任务类型本身属高风险类别 → 保持 %s" % level)

    return level, reasons


def pick(level, kind):
    if level == "L0":
        return KINDS["doc"][1], KINDS["doc"][2], KINDS["doc"][3], 0.0
    if level == "L1":
        _, model, effort, alt, cost = KINDS["recompute"]
        return model, effort, alt, cost
    # L2 / L3 用任务类型的首选；L3 一律 max
    _, model, effort, alt, cost = KINDS[kind] if kind in KINDS else KINDS["refactor"]
    if level == "L3":
        effort = "max"
    return model, effort, alt, cost


def template_for(kind, level):
    if level == "L0":
        return None
    if kind in ("redteam", "recompute"):
        return "A 证伪造"
    if kind in ("race",):
        return "B 根因"
    if kind in ("refactor", "ui"):
        return "C 重构"
    if kind == "proof":
        return "A 证伪 + 附上不变量与假设清单（工具：Lean 内核反馈）"
    return "A 证伪（改写目标为「找出它不成立的理由」）"


def main():
    p = argparse.ArgumentParser(description="LLM 升级决策（不调用模型）")
    p.add_argument("--oracle", choices=["strong", "weak", "none"], default="weak")
    p.add_argument("--files", type=int, default=1, help="波及文件/模块数")
    p.add_argument("--nondeterministic", action="store_true")
    p.add_argument("--irreversible", action="store_true")
    p.add_argument("--failed", type=int, default=0, help="同一问题已失败轮数")
    p.add_argument("--kind", choices=sorted(KINDS), default="none")
    p.add_argument("--log", action="store_true", help="追加一行到 ledger.csv")
    p.add_argument("--notes", default="")
    args = p.parse_args()

    level, reasons = decide(args)
    model, effort, alt, cost = pick(level, args.kind)
    tpl = template_for(args.kind, level)

    print("=" * 60)
    print("档位：%s" % level)
    print("理由：")
    for r in reasons:
        print("  - %s" % r)
    print("-" * 60)
    if level == "L0":
        if args.oracle == "strong":
            print("下一步：自己做。有编译/测试可机械判错，升级只会更慢更贵。")
        else:
            print("下一步：自己做。这类任务升级收益低于成本，别花这份钱。")
    else:
        print("主选：%s（%s）" % (model, effort))
        print("备选：%s" % alt)
        print("问法：SKILL.md 第四步 · %s" % tpl)
        print("每题估算成本：约 USD %.2f" % cost)
        print("铁律：不给结论，只给数据与口径，要求它先独立复算。")
    print("=" * 60)

    if args.log:
        row = {
            "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "task_kind": args.kind,
            "oracle": args.oracle,
            "files": args.files,
            "nondeterministic": int(args.nondeterministic),
            "irreversible": int(args.irreversible),
            "failed_rounds": args.failed,
            "level": level,
            "model": model if level != "L0" else "",
            "cost_usd": "%.2f" % cost if level != "L0" else "0",
            "resolved": "",
            "my_initial_call": "",
            "notes": args.notes,
        }
        new = not os.path.exists(LEDGER)
        os.makedirs(os.path.dirname(LEDGER), exist_ok=True)
        with open(LEDGER, "a", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=LEDGER_FIELDS)
            if new:
                w.writeheader()
            w.writerow(row)
        print("已记账：%s（事后补 resolved / my_initial_call 两列）" % LEDGER)

    return 0


if __name__ == "__main__":
    sys.exit(main())
