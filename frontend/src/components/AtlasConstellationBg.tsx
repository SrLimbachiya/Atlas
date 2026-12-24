/**
 * Accent-Aware Living Cartographic Topographic Contours & Luminous Dust Canvas for Atlas.
 *
 * Inspired by Swiss topographic atlases and astronomical plotting tables:
 *  - Undulating multi-layered Bezier elevation contour lines drawn in crisp varying weights of `--primary`
 *  - Fine drifting dust motes with soft parallax response to cursor movement
 *  - Subtle cartographic coordinate grid ticks
 *  - Reacts live to accent/surface/theme changes via MutationObserver
 *  - Respects prefers-reduced-motion, Appearance Studio reduced-motion, and tab visibility
 */

import { useEffect, useRef } from 'react';

interface DustMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  depth: number;
  phase: number;
  phaseSpeed: number;
  accent: boolean;
}

function readPalette() {
  const root = document.documentElement;
  const styles = getComputedStyle(root);
  return {
    primaryHsl: styles.getPropertyValue('--primary').trim() || '213 94% 62%',
    fgHsl: styles.getPropertyValue('--foreground').trim() || '216 33% 96%',
    isDark: root.classList.contains('dark'),
    reducedMotion:
      root.dataset.motion === 'reduced' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
}

export function AtlasConstellationBg({ className = '' }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let palette = readPalette();
    let width = container.clientWidth || window.innerWidth;
    let height = container.clientHeight || window.innerHeight;
    let rafId = 0;
    let t = 0;

    // Smoothly interpolated normalized pointer offset (-1..1)
    const pointerTarget = { x: 0, y: 0 };
    const pointerSmooth = { x: 0, y: 0 };
    let motes: DustMote[] = [];

    const buildMotes = () => {
      const count = Math.max(28, Math.min(64, Math.round((width * height) / 16000)));
      motes = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: i % 7 === 0 ? 1.8 + Math.random() * 1.1 : 0.75 + Math.random() * 0.9,
        vx: (Math.random() - 0.5) * 0.14,
        vy: -0.06 - Math.random() * 0.14,
        depth: 0.3 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        phaseSpeed: 0.01 + Math.random() * 0.015,
        accent: i % 3 !== 0,
      }));
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildMotes();
    };

    resize();

    const drawFrame = (animate: boolean) => {
      ctx.clearRect(0, 0, width, height);
      const { primaryHsl, fgHsl, isDark } = palette;

      if (animate) {
        t += 0.0045;
        pointerSmooth.x += (pointerTarget.x - pointerSmooth.x) * 0.035;
        pointerSmooth.y += (pointerTarget.y - pointerSmooth.y) * 0.035;
      }

      const px = pointerSmooth.x * 26;
      const py = pointerSmooth.y * 18;

      // 1. Subtle architectural latitude/longitude hairline ticks
      const gridSpacing = 88;
      ctx.strokeStyle = `hsl(${fgHsl} / ${isDark ? 0.045 : 0.055})`;
      ctx.lineWidth = 1;
      for (let gx = (width % gridSpacing) / 2; gx < width; gx += gridSpacing) {
        for (let gy = (height % gridSpacing) / 2; gy < height; gy += gridSpacing) {
          ctx.beginPath();
          ctx.moveTo(gx - 3, gy);
          ctx.lineTo(gx + 3, gy);
          ctx.moveTo(gx, gy - 3);
          ctx.lineTo(gx, gy + 3);
          ctx.stroke();
        }
      }

      // 2. Sculpted organic topographic contour ribbons (sweeping diagonally across the canvas)
      const ribbonCount = 15;
      const steps = 42;
      for (let r = 0; r < ribbonCount; r++) {
        const norm = r / (ribbonCount - 1); // 0..1
        const isHeroContour = r === 4 || r === 9 || r === 12;
        const baseY = height * (0.12 + norm * 0.86) + py * (0.35 + norm * 0.65);

        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const u = s / steps;
          const x = -40 + u * (width + 80);
          // Multi-harmonic topographic elevation wave
          const wave1 = Math.sin(u * 4.2 + t * (0.9 + norm * 0.35) + r * 0.42) * (36 + norm * 24);
          const wave2 = Math.cos(u * 7.6 - t * 0.65 + r * 0.78) * 16;
          const ridge = Math.sin((u - 0.5) * Math.PI) * Math.cos(norm * Math.PI * 1.4 + t * 0.5) * 32;
          const parallaxShift = px * (0.25 + norm * 0.5) * Math.sin(u * Math.PI);
          const y = baseY + wave1 + wave2 + ridge + parallaxShift * 0.3;

          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        const alpha = isHeroContour
          ? isDark
            ? 0.34
            : 0.28
          : isDark
            ? 0.08 + Math.sin(norm * Math.PI) * 0.1
            : 0.07 + Math.sin(norm * Math.PI) * 0.09;

        ctx.strokeStyle = isHeroContour
          ? `hsl(${primaryHsl} / ${alpha.toFixed(3)})`
          : `hsl(${primaryHsl} / ${alpha.toFixed(3)})`;
        ctx.lineWidth = isHeroContour ? 1.35 : 0.8;
        ctx.stroke();
      }

      // 3. Nested cartographic elevation rings anchored off-center (asymmetric focal point)
      const focalX = width * 0.72 + px * 0.65;
      const focalY = height * 0.34 + py * 0.65;
      const rings = [86, 138, 204, 286, 380];
      rings.forEach((radius, idx) => {
        ctx.beginPath();
        const segs = 72;
        for (let s = 0; s <= segs; s++) {
          const angle = (s / segs) * Math.PI * 2;
          const wobble =
            Math.sin(angle * 3 + t * 0.8 + idx) * (6 + idx * 2.2) +
            Math.cos(angle * 5 - t * 0.6 + idx * 1.3) * (3 + idx);
          const rx = focalX + Math.cos(angle) * (radius + wobble);
          const ry = focalY + Math.sin(angle) * (radius * 0.78 + wobble * 0.8);
          if (s === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        const ringAlpha = (isDark ? 0.22 : 0.16) * (1 - idx * 0.15);
        ctx.strokeStyle = `hsl(${primaryHsl} / ${Math.max(0.04, ringAlpha).toFixed(3)})`;
        ctx.lineWidth = idx === 1 ? 1.2 : 0.75;
        ctx.stroke();
      });

      // Tiny accent crosshair at the cartographic focal point
      ctx.strokeStyle = `hsl(${primaryHsl} / ${isDark ? 0.55 : 0.45})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(focalX - 8, focalY);
      ctx.lineTo(focalX + 8, focalY);
      ctx.moveTo(focalX, focalY - 8);
      ctx.lineTo(focalX, focalY + 8);
      ctx.stroke();

      // 4. Fine luminous dust motes drifting upward with depth parallax
      for (const m of motes) {
        if (animate) {
          m.phase += m.phaseSpeed;
          m.x += m.vx;
          m.y += m.vy;
          if (m.y < -16) {
            m.y = height + 16;
            m.x = Math.random() * width;
          }
          if (m.x < -16) m.x = width + 16;
          else if (m.x > width + 16) m.x = -16;
        }

        const mx = m.x + px * m.depth * 0.5;
        const my = m.y + py * m.depth * 0.5;
        const shimmer = 0.45 + 0.55 * Math.sin(m.phase);
        const col = m.accent ? primaryHsl : fgHsl;

        if (m.r > 1.7) {
          const halo = ctx.createRadialGradient(mx, my, 0, mx, my, m.r * 5);
          halo.addColorStop(0, `hsl(${primaryHsl} / ${(0.35 * shimmer).toFixed(3)})`);
          halo.addColorStop(1, `hsl(${primaryHsl} / 0)`);
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(mx, my, m.r * 5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `hsl(${col} / ${((m.accent ? (isDark ? 0.85 : 0.65) : isDark ? 0.4 : 0.28) * shimmer).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(mx, my, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const loop = () => {
      if (!document.hidden) {
        drawFrame(!palette.reducedMotion);
      }
      if (!palette.reducedMotion) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    if (palette.reducedMotion) {
      drawFrame(false);
    } else {
      rafId = window.requestAnimationFrame(loop);
    }

    const onPointerMove = (e: PointerEvent) => {
      pointerTarget.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointerTarget.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const mo = new MutationObserver(() => {
      const next = readPalette();
      const wasReduced = palette.reducedMotion;
      palette = next;
      if (next.reducedMotion) {
        window.cancelAnimationFrame(rafId);
        drawFrame(false);
      } else if (wasReduced) {
        rafId = window.requestAnimationFrame(loop);
      }
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-accent', 'data-surface', 'data-motion', 'style'],
    });

    window.addEventListener('pointermove', onPointerMove, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {/* Focused accent light pool anchored behind the off-center topographic ridge */}
      <div
        className="absolute right-[-10%] top-[8%] h-[480px] w-[480px] rounded-full blur-[130px] opacity-25 dark:opacity-20 transition-colors duration-700"
        style={{ background: 'radial-gradient(circle, hsl(var(--primary) / 0.65), transparent 70%)' }}
      />
      <div
        className="absolute left-[-12%] bottom-[-15%] h-[420px] w-[420px] rounded-full blur-[120px] opacity-15 dark:opacity-15 transition-colors duration-700"
        style={{ background: 'radial-gradient(circle, hsl(var(--primary) / 0.45), transparent 70%)' }}
      />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
