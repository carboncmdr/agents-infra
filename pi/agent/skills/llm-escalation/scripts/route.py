#!/usr/bin/env python3
"""按客观特征给出模型升级决策（LLM 路由），只用两个平台的固定白名单。

用法：
  python3 route.py --oracle none --files 12 --nondeterministic --failed 2 --kind race
  python3 route.py --oracle strong --kind refactor
  python3 route.py --oracle none --kind proof --irreversible --log
  python3 route.py --check          # 校验白名单在实时目录里是否仍有效

判定逻辑见 SKILL.md 第二步；白名单见 references/providers-whitelist.md。
本脚本不调用任何模型。
"""

import argparse
import csv
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone

LEDGER = os.path.expanduser("~/.pi/agent/state/llm-escalation/ledger.csv")

LEDGER_FIELDS = [
    "ts", "task_kind", "oracle", "files", "nondeterministic",
    "irreversible", "failed_rounds", "level", "platform", "model",
    "cost_usd", "resolved", "my_initial_call", "notes",
]

# 白名单：平台 -> {编号: (模型 ID, 参考单价 in/out USD per M)}
WHITELIST = {
    "tokenplus": {
        "T1": ("deepseek/deepseek-v4.1-flash-1017", 0.09, 0.37),
        "T2": ("moonshot-ai/kimi-k3.1-pro", 2.0, 10.0),
        "T3": ("z-ai/glm-5.4", 2.1, 6.6),
        "T4": ("qwen/qwen-3.8-max", 1.7, 5.1),
        "T5": ("deepseek/deepseek-v4-pro", 1.3, 4.0),
    },
    "wavespeed": {
        "W1": ("anthropic/claude-fable-5.2", 8.0, 40.0),
        "W2": ("openai/gpt-6.3-astra", 8.0, 40.0),
        "W3": ("google/gemini-4-neon", 3.0, 15.0),
        "W4": ("openai/gpt-6.1-sol", 2.0, 10.0),
    },
}

# 任务类型 -> (默认档, 主选编号, 主选档位, 复核/备选说明)
KINDS = {
    "proof":     ("L3", "W1", "max",   "落地用专用 prover + 内核反馈；W2 做第二意见"),
    "redteam":   ("L2", "W1", "max",   "复核必须换厂商：W3（xhigh）"),
    "refactor":  ("L2", "W1", "xhigh", "备选 W2（max）；不变量清单先写出来"),
    "race":      ("L2", "W2", "max",   "备选 W1（max）；失败日志给原文、不要摘要"),
    "recompute": ("L1", "T2", "max",   "两家不同谱系：T2 + T3（或 T4）"),
    "ui":        ("L2", "W2", "max",   "备选 W3（xhigh）"),
    "bulk":      ("L1", "W4", "max",   "大量小任务二审；不要用于关键结论"),
    "doc":       ("L0", "T1", "high",  "无"),
    "none":      ("L0", "T1", "high",  "无"),
}

LEVEL_ORDER = {"L0": 0, "L1": 1, "L2": 2, "L3": 3, "L4": 4}


def decode(number):
    for platform, entries in WHITELIST.items():
        if number in entries:
            mid, pin, pout = entries[number]
            return platform, mid, pin, pout
    raise KeyError(number)


def decide(args):
    reasons = []
    level = KINDS[args.kind][0]

    if args.oracle == "strong":
        if level in ("L2", "L3"):
            reasons.append("O=strong（有编译/测试可机械判错）→ 降到 L0，自己迭代更快")
            level = "L0"
        else:
            reasons.append("O=strong → 保持 L0")

    if args.oracle == "none" and args.irreversible:
        if LEVEL_ORDER[level] < 2:
            reasons.append("O=none 且不可逆（错了不报错、代价收不回）→ 至少 L2")
            level = "L2"

    if level == "L3" and not (args.oracle == "none" and args.kind in ("proof", "redteam")):
        reasons.append("不属于无 oracle 的长链推导 → 从 L3 降到 L2（max 相对 xhigh 多为噪声）")
        level = "L2"

    if args.nondeterministic and args.failed >= 2 and LEVEL_ORDER[level] < 2:
        reasons.append("N=是且已失败 %d 轮 → 不再试第三轮，升到 L2" % args.failed)
        level = "L2"

    if args.files >= 10 and args.oracle != "strong" and LEVEL_ORDER[level] < 2:
        reasons.append("S=%d 个文件且 O≠strong → 升到 L2" % args.files)
        level = "L2"

    if args.kind == "recompute" and level != "L1":
        reasons.append("口径复算要的是「不共享你的前提」，不是智力 → 固定 L1")
        level = "L1"

    if args.kind in ("doc", "none") and level != "L0":
        reasons.append("文档 / 调研 / 脚本 / 流程类 → L0")
        level = "L0"

    if not reasons:
        reasons.append("未命中升级条件 → 自己做" if level == "L0"
                       else "任务类型本身属高风险类别 → 保持 %s" % level)

    return level, reasons


def chosen(level, kind):
    """返回 (编号, 档位)。L1 走 TokenPlus 复核，L2/L3 走 WaveSpeed 前沿。"""
    if level == "L0":
        return "T1", "high"
    if level == "L1":
        return KINDS[kind][1] if KINDS[kind][1].startswith("T") else "T2", "max"
    number, effort = KINDS[kind][1], KINDS[kind][2]
    if level == "L3":
        effort = "max"
    return number, effort


def estimate_cost(pin, pout, level):
    """粗估单次请教成本：按 30K 输入 + 8K 输出（复核类典型量级），max 档输出按 3 倍算。"""
    mult = 3.0 if level in ("L3",) else 1.0
    return (30_000 * pin + 8_000 * mult * pout) / 1_000_000


def ws_catalog():
    with urllib.request.urlopen("https://llm.wavespeed.ai/v1/models", timeout=30) as r:
        d = json.loads(r.read().decode())
    return {m["id"] for m in d.get("data", []) if "id" in m}


def tp_catalog():
    auth = json.load(open(os.path.expanduser("~/.pi/agent/auth.json")))
    key = auth["tokenplus"]["key"]
    req = urllib.request.Request(
        "https://api.tokenplus.cn/v1/models", headers={"Authorization": "Bearer " + key})
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.loads(r.read().decode())
    return {m["id"] for m in d.get("data", []) if "id" in m}


def check():
    print("=" * 60)
    print("白名单校验（实时目录比对）")
    print("=" * 60)
    ok = True
    for platform, fetch in (("tokenplus", tp_catalog), ("wavespeed", ws_catalog)):
        try:
            live = fetch()
        except Exception as e:
            print("❌ %-10s 目录拉取失败：%s %s" % (platform, type(e).__name__, str(e)[:80]))
            ok = False
            continue
        for num, (mid, pin, pout) in WHITELIST[platform].items():
            hit = mid in live
            print("%s %-10s %-3s %-34s %s" % (
                "✅" if hit else "❌", platform, num, mid,
                "USD %.2f / %.2f per M" % (pin, pout)))
            ok = ok and hit
    print("-" * 60)
    print("结论：%s（模型下架要更新 references/providers-whitelist.md）" % ("全部有效" if ok else "有失效项"))
    print("=" * 60)
    return 0 if ok else 1


def main():
    p = argparse.ArgumentParser(description="LLM 升级决策（两个平台白名单，不调用模型）")
    p.add_argument("--oracle", choices=["strong", "weak", "none"], default="weak")
    p.add_argument("--files", type=int, default=1)
    p.add_argument("--nondeterministic", action="store_true")
    p.add_argument("--irreversible", action="store_true")
    p.add_argument("--failed", type=int, default=0)
    p.add_argument("--kind", choices=sorted(KINDS), default="none")
    p.add_argument("--log", action="store_true")
    p.add_argument("--check", action="store_true", help="校验白名单是否仍有效")
    p.add_argument("--notes", default="")
    args = p.parse_args()

    if args.check:
        return check()

    level, reasons = decide(args)
    number, effort = chosen(level, args.kind)
    platform, mid, pin, pout = decode(number)
    cost = estimate_cost(pin, pout, level)

    print("=" * 60)
    print("档位：%s" % level)
    for r in reasons:
        print("  - %s" % r)
    print("-" * 60)
    if level == "L0":
        print("下一步：自己做（TokenPlus %s / %s）" % (number, mid))
        print("升级只会更慢更贵。" if args.oracle == "strong" else "这类任务升级收益低于成本。")
    else:
        print("平台：%s" % platform)
        print("主选：%s  （编号 %s，档位 %s）" % (mid, number, effort))
        print("配套：%s" % KINDS[args.kind][3])
        print("参考单价：USD %.2f / %.2f per M；单次粗估约 USD %.3f" % (pin, pout, cost))
        if platform == "wavespeed":
            print("前提：WAVESPEED_API_KEY 已设置，否则按 SKILL.md 第五步降级。")
        print("铁律：不给结论，只给数据与口径，要求它先独立复算。")
    print("=" * 60)

    if args.log:
        row = {
            "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "task_kind": args.kind, "oracle": args.oracle, "files": args.files,
            "nondeterministic": int(args.nondeterministic),
            "irreversible": int(args.irreversible), "failed_rounds": args.failed,
            "level": level,
            "platform": platform if level != "L0" else "",
            "model": mid if level != "L0" else "",
            "cost_usd": "%.2f" % cost if level != "L0" else "0",
            "resolved": "", "my_initial_call": "", "notes": args.notes,
        }
        new = not os.path.exists(LEDGER)
        os.makedirs(os.path.dirname(LEDGER), exist_ok=True)
        with open(LEDGER, "a", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=LEDGER_FIELDS)
            if new:
                w.writeheader()
            w.writerow(row)
        print("已记账：%s（事后补 resolved / my_initial_call）" % LEDGER)

    return 0


if __name__ == "__main__":
    sys.exit(main())
