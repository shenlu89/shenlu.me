"use client";

import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";
import {
	advanceTrail,
	buildTrailSegments,
	clamp01,
	evaluateWake,
	HERO_WAKE_FASTQ_SCORES,
	HERO_WAKE_FONT,
	HERO_WAKE_MIN_SPEED,
	HERO_WAKE_MOVE_TIMEOUT_MS,
	HERO_WAKE_SAMPLE_INTERVAL,
	type HeroTrailField,
	type HeroTrailPoint,
	type HeroWakeCell,
	packGenomeCells,
	smoothstep,
} from "@/lib/hero-wake";

export function getWakePalette(theme: string): {
	baseFill: string;
	ringFill: string;
	proteinRgb: string;
} {
	if (theme === "dark") {
		return {
			baseFill: "rgba(226, 232, 240, 0.16)",
			ringFill: "rgba(241, 245, 249, 0.56)",
			proteinRgb: "56, 189, 248",
		};
	}
	return {
		baseFill: "rgba(33, 33, 33, 0.15)",
		ringFill: "rgba(33, 33, 33, 0.50)",
		proteinRgb: "33, 148, 234",
	};
}

interface FadingTrail {
	trail: HeroTrailPoint[];
	p1: number;
	p2: number;
}

export function GenomeWakeBackground() {
	const { resolvedTheme } = useTheme();
	const theme = resolvedTheme || "light";
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const themeRef = useRef<string>(theme);
	const rebuildRef = useRef<(() => void) | null>(null);

	useEffect(() => {
		themeRef.current = theme;
		rebuildRef.current?.();
	}, [theme]);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		const prefersReduced =
			window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

		let cells: HeroWakeCell[] = [];
		let width = 0;
		let height = 0;
		let charW = 8;
		let dpr = 1;
		let baseCanvas: HTMLCanvasElement | null = null;
		let rafId = 0;
		let running = false;
		let lastTs = 0;
		let dt = 0;

		const pointer = {
			x: -9999,
			y: -9999,
			inside: false,
			vx: 0,
			vy: 0,
			lastMove: 0,
		};

		const liveTrail: HeroTrailPoint[] = [];
		let enterTime = 0;
		let phase1 = 0.9;
		let phase2 = 2.6;
		const fadingTrails: FadingTrail[] = [];

		const drawBase = () => {
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			if (baseCanvas) {
				ctx.drawImage(baseCanvas, 0, 0, width, height);
			}
		};

		const rebuild = () => {
			width = Math.max(1, window.innerWidth);
			height = Math.max(1, window.innerHeight);
			dpr = Math.min(window.devicePixelRatio || 1, 2);
			const palette = getWakePalette(themeRef.current);

			canvas.width = Math.round(width * dpr);
			canvas.height = Math.round(height * dpr);
			canvas.style.width = `${width}px`;
			canvas.style.height = `${height}px`;

			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.font = HERO_WAKE_FONT;
			ctx.textBaseline = "top";
			charW = ctx.measureText("mmmmmmmmmm").width / 10;

			cells = packGenomeCells(width, height, charW);
			if (rafId) {
				window.cancelAnimationFrame(rafId);
				rafId = 0;
			}
			running = false;
			liveTrail.length = 0;
			fadingTrails.length = 0;
			pointer.inside = false;
			pointer.vx = 0;
			pointer.vy = 0;

			baseCanvas = document.createElement("canvas");
			baseCanvas.width = Math.round(width * dpr);
			baseCanvas.height = Math.round(height * dpr);
			const baseCtx = baseCanvas.getContext("2d");
			if (baseCtx) {
				baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
				baseCtx.font = HERO_WAKE_FONT;
				baseCtx.textBaseline = "top";
				baseCtx.fillStyle = palette.baseFill;
				for (let i = 0; i < cells.length; i += 1) {
					const cell = cells[i];
					baseCtx.fillText(cell.ch, cell.x, cell.y);
				}
			}

			canvas.dataset.wakeActive = "false";
			drawBase();
		};

		rebuildRef.current = rebuild;

		const tick = (ts: number) => {
			const nowSec = ts / 1000;
			dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
			lastTs = ts;
			const palette = getWakePalette(themeRef.current);

			const isMovingLive =
				pointer.inside && ts - pointer.lastMove < HERO_WAKE_MOVE_TIMEOUT_MS;

			advanceTrail(liveTrail, nowSec, dt);
			for (let i = 0; i < fadingTrails.length; i += 1) {
				advanceTrail(fadingTrails[i].trail, nowSec, dt);
			}

			if (!isMovingLive && liveTrail.length > 0) {
				fadingTrails.push({
					trail: liveTrail.slice(),
					p1: phase1,
					p2: phase2,
				});
				if (fadingTrails.length > 1) {
					fadingTrails.shift();
				}
				liveTrail.length = 0;
			}

			for (let i = fadingTrails.length - 1; i >= 0; i -= 1) {
				if (fadingTrails[i].trail.length < 2) {
					fadingTrails.splice(i, 1);
				}
			}

			let hasWork = liveTrail.length > 0 || fadingTrails.length > 0;
			drawBase();

			const fields: HeroTrailField[] = fadingTrails.map((entry) => ({
				points: entry.trail,
				segments: buildTrailSegments(entry.trail),
				now: nowSec,
				isLive: false,
				p1: entry.p1,
				p2: entry.p2,
			}));

			if (isMovingLive && liveTrail.length > 1) {
				const livePoints: HeroTrailPoint[] = [
					{ ...liveTrail[0], x: pointer.x, y: pointer.y, t: nowSec },
					...liveTrail,
				];
				fields.push({
					points: livePoints,
					segments: buildTrailSegments(livePoints),
					now: nowSec,
					isLive: true,
					p1: phase1,
					p2: phase2,
				});
			}

			let highlightedCount = 0;
			for (let i = 0; i < cells.length; i += 1) {
				const cell = cells[i];
				let maxFill = 0;
				let maxRing = 0;

				for (let f = 0; f < fields.length; f += 1) {
					const sample = evaluateWake(cell, fields[f]);
					if (sample.fill > maxFill) maxFill = sample.fill;
					if (sample.ring > maxRing) maxRing = sample.ring;
				}

				const fillTarget = maxFill >= 0.5 ? 1 : 0;
				cell.blue = Math.max(fillTarget, cell.blue - 8.5 * dt);

				if (fillTarget > 0.5 && !cell.punct) {
					const idx = (Math.random() * HERO_WAKE_FASTQ_SCORES.length) | 0;
					cell.punct = HERO_WAKE_FASTQ_SCORES[idx];
				}
				if (cell.blue < 0.04) {
					cell.punct = "";
				}

				const ringOn = maxRing >= 0.5;
				const active = cell.blue > 0.04 || ringOn;

				if (active || cell.active) {
					ctx.clearRect(cell.x - 1, cell.y - 1, charW + 2, 21);
					ctx.font = HERO_WAKE_FONT;
					ctx.textBaseline = "top";
					if (cell.blue > 0.04) {
						const alpha = clamp01(1.1 * cell.blue);
						ctx.fillStyle = `rgba(${palette.proteinRgb}, ${alpha.toFixed(3)})`;
						ctx.fillText(cell.punct || cell.ch, cell.x, cell.y);
						highlightedCount += 1;
					} else if (ringOn) {
						ctx.fillStyle = palette.ringFill;
						ctx.fillText(cell.ch, cell.x, cell.y);
						highlightedCount += 1;
					} else {
						ctx.fillStyle = palette.baseFill;
						ctx.fillText(cell.ch, cell.x, cell.y);
					}
					cell.active = active;
				}

				if (active || cell.blue > 0.02) {
					hasWork = true;
				}
			}

			canvas.dataset.wakeActive = highlightedCount > 0 ? "true" : "false";

			if (hasWork || isMovingLive) {
				rafId = window.requestAnimationFrame(tick);
			} else {
				running = false;
			}
		};

		const ensureLoop = () => {
			if (!running) {
				running = true;
				lastTs = performance.now();
				rafId = window.requestAnimationFrame(tick);
			}
		};

		const onPointerMove = (e: PointerEvent) => {
			if (e.pointerType === "touch") return;
			const x = e.clientX;
			const y = e.clientY;
			const nowMs = performance.now();
			const nowSec = nowMs / 1000;
			const wasActive =
				pointer.inside && nowMs - pointer.lastMove < HERO_WAKE_MOVE_TIMEOUT_MS;
			const dx = x - pointer.x;
			const dy = y - pointer.y;

			if (wasActive && Math.hypot(dx, dy) < 0.1) return;

			if (wasActive) {
				const elapsed = Math.max(0.008, (nowMs - pointer.lastMove) / 1000);
				const ivx = dx / elapsed;
				const ivy = dy / elapsed;
				pointer.vx = 0.55 * pointer.vx + 0.45 * ivx;
				pointer.vy = 0.55 * pointer.vy + 0.45 * ivy;
			} else {
				pointer.vx = 0;
				pointer.vy = 0;
				enterTime = nowSec;
				phase1 = 100 * Math.random();
				phase2 = 100 * Math.random();
			}

			const speed = Math.hypot(pointer.vx, pointer.vy);
			if (
				speed >= HERO_WAKE_MIN_SPEED &&
				(liveTrail.length === 0 ||
					nowSec - liveTrail[0].t >= HERO_WAKE_SAMPLE_INTERVAL)
			) {
				const ramp = smoothstep((nowSec - enterTime) / 0.3);
				liveTrail.unshift({
					x,
					y,
					t: nowSec,
					vx: (pointer.vx / speed) * 42,
					vy: (pointer.vy / speed) * 42,
					radius: 72 * (0.8 + 0.2 * ramp),
				});
			}

			pointer.inside = true;
			pointer.lastMove = nowMs;
			pointer.x = x;
			pointer.y = y;
			ensureLoop();
		};

		const onPointerLeave = () => {
			pointer.inside = false;
			pointer.vx = 0;
			pointer.vy = 0;
			ensureLoop();
		};

		if (!prefersReduced) {
			window.addEventListener("pointermove", onPointerMove, { passive: true });
			document.documentElement.addEventListener("pointerleave", onPointerLeave);
		}

		window.addEventListener("resize", rebuild);
		rebuild();

		return () => {
			window.cancelAnimationFrame(rafId);
			window.removeEventListener("resize", rebuild);
			rebuildRef.current = null;
			if (!prefersReduced) {
				window.removeEventListener("pointermove", onPointerMove);
				document.documentElement.removeEventListener(
					"pointerleave",
					onPointerLeave,
				);
			}
		};
	}, []);

	return (
		<canvas
			ref={canvasRef}
			data-testid="hero-matrix-canvas"
			className="pointer-events-none fixed inset-0 z-0"
		/>
	);
}
