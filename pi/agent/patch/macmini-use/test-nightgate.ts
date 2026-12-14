/**
 * nightgate.ts（macmini 夜间禁时段）的回归测试。
 *
 * 用法：
 *   bun ~/.pi/agent/patch/macmini-use/test-nightgate.ts
 *
 * 为什么单列：时段是用户手工定的人工规则（2026-12-07 立 21:30–09:30，2026-12-14 改为
 * 01:00–08:00），而判定是「含起点、不含终点」的区间运算——差一分钟就误拦或误放行，改时段时
 * 最容易改坏这一处。这里用固定时间戳（按 UTC+8 口径构造）把边界钉死。
 */

import {
	NIGHT_END_MIN,
	NIGHT_START_MIN,
	NIGHT_WINDOW_LABEL,
	beijingClock,
	inNightWindow,
	nightNote,
} from "../../extensions/macmini-use/nightgate.ts";

let failed = 0;
let passed = 0;

function eq(name: string, actual: unknown, expected: unknown): void {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) {
		passed += 1;
		return;
	}
	failed += 1;
	console.error(`❌ ${name}\n   期望: ${e}\n   实际: ${a}`);
}

/** 把「北京时间的 HH:MM」转成时间戳（固定 UTC+8，不看本机时区）。 */
function beijing(hhmm: string, day = 14): number {
	const [h, m] = hhmm.split(":").map(Number);
	return Date.UTC(2026, 11, day, h - 8, m, 0);
}

// ---- 常量与文案 ----
eq("禁时段起点 = 01:00", NIGHT_START_MIN, 60);
eq("禁时段终点 = 08:00", NIGHT_END_MIN, 480);
eq("文案标签", NIGHT_WINDOW_LABEL, "北京时间 01:00–08:00");

// ---- 边界：01:00 含、08:00 不含 ----
const cases: Array<[string, boolean]> = [
	["00:00", false],
	["00:59", false],
	["01:00", true],
	["01:01", true],
	["03:30", true],
	["07:59", true],
	["08:00", false],
	["08:01", false],
	["12:00", false],
	["21:30", false], // 旧窗口起点，现在必须放行
	["23:59", false],
	["09:30", false], // 旧窗口终点
];
for (const [time, expected] of cases) {
	const ts = beijing(time);
	eq(`北京时间 ${time} 禁=${expected}`, inNightWindow(ts), expected);
	// 时钟口径自检：构造的时间戳换算回北京时间应还原同一个时刻
	eq(`北京时间 ${time} 的时钟文本`, beijingClock(ts).text, time);
}

// ---- 跨日一致性：同一时刻换一天不影响判定 ----
eq("次日 01:00 仍判禁", inNightWindow(beijing("01:00", 15)), true);
eq("次日 08:00 仍判放行", inNightWindow(beijing("08:00", 15)), false);

// ---- nightNote 的剩余时长 ----
eq("03:30 剩余", nightNote(beijing("03:30")).includes("还有 4 小时 30 分 解禁"), true);
eq("07:59 剩余", nightNote(beijing("07:59")).includes("还有 1 分钟 解禁"), true);
eq("01:00 剩余", nightNote(beijing("01:00")).includes("还有 7 小时 0 分 解禁"), true);

// ---- 收尾
if (failed > 0) {
	console.error(`\n${failed} 个用例失败，${passed} 个通过`);
	process.exit(1);
}
console.log(`✅ nightgate 全部通过（${passed} 个用例）`);
