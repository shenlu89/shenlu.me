export const HERO_WAKE_FASTQ_SCORE_STRING =
	"!\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJ";

export const HERO_WAKE_FASTQ_SCORES: readonly string[] = Array.from(
	HERO_WAKE_FASTQ_SCORE_STRING,
);

export const HERO_GENOME_BASES = ["A", "T", "G", "C", "N"] as const;
export type GenomeBase = (typeof HERO_GENOME_BASES)[number];

export const HERO_WAKE_FONT =
	'13px ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
export const HERO_WAKE_LINE_HEIGHT = 24;
export const HERO_WAKE_TOP_OFFSET = 4;
export const HERO_WAKE_FILL_SPAN = 240;
export const HERO_WAKE_RING_SPAN = 480;
export const HERO_WAKE_SAMPLE_INTERVAL = 1 / 60;
export const HERO_WAKE_MAX_AGE = 2;
export const HERO_WAKE_MIN_SPEED = 60;
export const HERO_WAKE_MOVE_TIMEOUT_MS = 120;
export const HERO_WAKE_MAX_DIST = 592;

export const HERO_WAKE_ECHO_RINGS = [
	{ at: 52, k: 0.78, s: 0.6 },
	{ at: 108, k: 0.58, s: 0.56 },
] as const;

export const HERO_POEM_WORDS: string[] = [
	"the surface is a second sky cloud passes through it then a gull then the tremble of my own breath as i lean too close nothing here is still only slow",
	"anemones open with the patience of clocks weed lifts and settles as though the water were remembering a wave it once carried farther up the shore",
	"when a drop falls from my sleeve the whole pool answers at once rings running outward until they meet the stone and come back folded over themselves smaller quieter braided into a pattern that was never quite round",
	"light bends through the moving glass and the sand below it wavers letters on a page read through tears i count the returns four five then the surface forgets and the sky is whole again",
	"farther out the real sea keeps its own time heavy and unhurried sending the same news up the channel it has always sent the pool listens it repeats every word in a smaller voice",
	"and then when it is sure no one is watching it goes back to being a mirror low tide leaves the rock shelf glazed and quiet and the pools that remain are small enough to hold in one long look",
	"a shrimp no bigger than a comma drifts above the sand its shadow arriving a moment before it does",
]
	.join(" ")
	.split(/\s+/);

export interface HeroWakeCell {
	x: number;
	y: number;
	cx: number;
	cy: number;
	ch: string;
	jitter: number;
	punct: string;
	blue: number;
	active: boolean;
}

export interface HeroTrailPoint {
	x: number;
	y: number;
	t: number;
	vx: number;
	vy: number;
	radius: number;
}

export interface HeroTrailSegment {
	p0: HeroTrailPoint;
	p1: HeroTrailPoint;
	dx: number;
	dy: number;
	length: number;
	s: number;
}

export interface HeroTrailField {
	points: HeroTrailPoint[];
	segments: HeroTrailSegment[];
	now: number;
	isLive: boolean;
	p1: number;
	p2: number;
}

export interface HeroWakeSample {
	fill: number;
	ring: number;
}

export function clamp01(value: number): number {
	if (value < 0) return 0;
	if (value > 1) return 1;
	return value;
}

export function smoothstep(value: number): number {
	const t = clamp01(value);
	return t * t * (3 - 2 * t);
}

export function hashFloat(seed: number): number {
	const x = 43758.5453 * Math.sin(127.1 * seed + 311.7);
	return x - Math.floor(x);
}

export function valueNoise(x: number): number {
	const i = Math.floor(x);
	const base = hashFloat(i);
	return base + (hashFloat(i + 1) - base) * smoothstep(x - i);
}

export function sampleGenomeBase(seed: number): GenomeBase {
	const r = hashFloat(seed);
	if (r < 0.235) return "A";
	if (r < 0.47) return "T";
	if (r < 0.705) return "G";
	if (r < 0.94) return "C";
	return "N";
}

export function packGenomeCells(
	width: number,
	height: number,
	charWidth: number,
): HeroWakeCell[] {
	const safeCharW = Math.max(1, charWidth);
	const cols = Math.max(1, Math.floor(width / safeCharW));
	const rows = Math.max(
		1,
		Math.floor((height - HERO_WAKE_TOP_OFFSET) / HERO_WAKE_LINE_HEIGHT) + 1,
	);
	const cells: HeroWakeCell[] = [];

	for (let row = 0; row < rows; row += 1) {
		const y = HERO_WAKE_TOP_OFFSET + HERO_WAKE_LINE_HEIGHT * row;
		for (let col = 0; col < cols; col += 1) {
			const ch = sampleGenomeBase(row * 1009 + col * 17 + 42);
			const x = col * safeCharW;
			cells.push({
				x,
				y,
				cx: x + safeCharW / 2,
				cy: y + 6.5 + 2,
				ch,
				jitter: 2 * (hashFloat(1000 * row + col) - 0.5) * 0.05,
				punct: "",
				blue: 0,
				active: false,
			});
		}
	}

	return cells;
}

export function advanceTrail(
	trail: HeroTrailPoint[],
	nowSec: number,
	dtSec: number,
): void {
	const decay = Math.exp(-1.4 * dtSec);
	const step = (1 - decay) / 1.4;
	for (let i = 0; i < trail.length; i += 1) {
		const pt = trail[i];
		pt.x += pt.vx * step;
		pt.y += pt.vy * step;
		pt.vx *= decay;
		pt.vy *= decay;
		pt.radius = Math.min(82, pt.radius + 8 * dtSec);
	}
	while (
		trail.length > 0 &&
		nowSec - trail[trail.length - 1].t >= HERO_WAKE_MAX_AGE
	) {
		trail.pop();
	}
}

export function buildTrailSegments(
	points: HeroTrailPoint[],
): HeroTrailSegment[] {
	let acc = 0;
	const segments: HeroTrailSegment[] = [];
	for (let i = 1; i < points.length; i += 1) {
		const p0 = points[i - 1];
		const p1 = points[i];
		const dx = p1.x - p0.x;
		const dy = p1.y - p0.y;
		const length = Math.hypot(dx, dy);
		segments.push({ p0, p1, dx, dy, length, s: acc });
		acc += length;
	}
	return segments;
}

export function evaluateWake(
	cell: HeroWakeCell,
	field: HeroTrailField,
): HeroWakeSample {
	const result: HeroWakeSample = { fill: 0, ring: 0 };
	const { points, segments, now, isLive, p1, p2 } = field;
	if (points.length === 0 || segments.length === 0) return result;

	const head = points[0];
	const hdx = cell.cx - head.x;
	const hdy = cell.cy - head.y;
	if (hdx * hdx + hdy * hdy > HERO_WAKE_MAX_DIST * HERO_WAKE_MAX_DIST) {
		return result;
	}

	let bestDistSq = Infinity;
	let bestS = 0;
	let bestBorn = 0;
	let bestRadius = 0;
	let beyondTail = 0;
	let side = 1;

	for (let i = 0; i < segments.length; i += 1) {
		const seg = segments[i];
		if (seg.length < 0.01) continue;
		const rawT =
			((cell.cx - seg.p0.x) * seg.dx + (cell.cy - seg.p0.y) * seg.dy) /
			(seg.length * seg.length);
		const t = clamp01(rawT);
		const ox = cell.cx - (seg.p0.x + seg.dx * t);
		const oy = cell.cy - (seg.p0.y + seg.dy * t);
		const distSq = ox * ox + oy * oy;
		if (distSq < bestDistSq) {
			bestDistSq = distSq;
			bestS = seg.s + t * seg.length;
			if (i === 0 && rawT < 0) {
				bestS = rawT * seg.length;
			}
			bestBorn = seg.p0.t + (seg.p1.t - seg.p0.t) * t;
			bestRadius = seg.p0.radius + (seg.p1.radius - seg.p0.radius) * t;
			beyondTail = Math.max(0, rawT - 1) * seg.length;
			side = seg.dx * oy - seg.dy * ox >= 0 ? 1 : -1;
		}
	}

	const dist = Math.sqrt(bestDistSq);
	if (
		bestS < 0 ||
		bestS > HERO_WAKE_RING_SPAN ||
		beyondTail > 12 ||
		bestRadius < 1
	) {
		return result;
	}

	const age = now - bestBorn;
	const fade =
		(1 - smoothstep((age - 1.3) / 0.7)) *
		(1 - smoothstep((bestS - (HERO_WAKE_RING_SPAN - 90)) / 90));
	const shrink = 1 - 0.3 * smoothstep((age - 1.5) / 0.5);
	const innerMod =
		1 +
		0.07 * Math.sin(8 * bestBorn + p1) +
		0.04 * Math.sin(17 * bestBorn + p2) +
		cell.jitter;
	const fillRadius =
		44 *
		Math.min(1, bestRadius / 72) *
		(bestS < HERO_WAKE_FILL_SPAN
			? Math.sin((Math.PI * bestS) / HERO_WAKE_FILL_SPAN)
			: 0) *
		innerMod;

	if (isLive && bestS < HERO_WAKE_FILL_SPAN) {
		const ratio = dist / Math.max(1, fillRadius);
		if (ratio < 1) {
			result.fill = (1 - smoothstep((ratio - 0.7) / 0.3)) * fade;
		}
	}

	const spread = clamp01(bestS / 170);
	const phaseOffset = side > 0 ? 0 : 37.7;
	const outerMod =
		1 +
		0.14 * (2 * valueNoise(2.3 * bestBorn + p1 + phaseOffset) - 1) +
		0.065 * (2 * valueNoise(5.1 * bestBorn + p2 + phaseOffset) - 1) +
		cell.jitter;
	const outerRadius = Math.max(
		bestRadius * shrink * outerMod * spread,
		fillRadius + 24 * clamp01(bestS / 64),
	);
	const pinch = 1 - smoothstep((bestS - 192) / 48);
	const innerBound =
		outerRadius +
		(Math.min(outerRadius, 0.7 * fillRadius) - outerRadius) * pinch;
	const bandDist =
		Math.max(innerBound - dist, 0, dist - outerRadius) / (4 + 13 * spread);
	result.ring = 0.95 * Math.exp(-0.5 * bandDist * bandDist) * fade;

	for (let i = 0; i < HERO_WAKE_ECHO_RINGS.length; i += 1) {
		const echo = HERO_WAKE_ECHO_RINGS[i];
		const along = (bestS - echo.at) / 26;
		const echoRadius = outerRadius * echo.k;
		const across = (dist - echoRadius) / Math.max(1, 0.18 * echoRadius);
		const strength =
			Math.exp(-0.5 * along * along) *
			Math.exp(-0.5 * across * across) *
			echo.s *
			fade;
		if (strength > result.ring) {
			result.ring = strength;
		}
	}

	return result;
}
