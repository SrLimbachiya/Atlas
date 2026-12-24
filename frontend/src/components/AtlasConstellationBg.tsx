/**
 * Refined Accent-Aware Architectural Contour & Ambient Dust Canvas for Atlas Login.
 *
 * Restrained, executive-grade background:
 *  - Calm, sweeping topographic elevation ribbons rendered in low-contrast `--primary`
 *  - Gentle radial vignette around the center so the solid Login card sits on a serene stage
 *  - Delicate, slow-drifting luminous dust motes with subtle pointer parallax
 *  - Live-synced to accent, surface, and light/dark theme via MutationObserver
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

    const pointerTarget = { x: 0, y: 0 };
    const pointerSmooth = { x: 0, y: 0 };
    let motes: DustMote[] = [];

    const buildMotes = () => {
      const count = Math.max(22, Math.min(46, Math.round((width * height) / 28000)));
      motes = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: i % 8 === 0 ? 1.5 + Math.random() * 0.7 : 0.7 + Math.random() * 0.75,
        vx: (Math.random() - 0.5) * 0.09,
        vy: -0.04 - Math.random() * 0.1,
        depth: 0.25 + Math.random() * 0.75,
        phase: Math.random() * Math.PI * 2,
        phaseSpeed: 0.008 + Math.random() * 0.012,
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
        t += 0.0032;
        pointerSmooth.x += (pointerTarget.x - pointerSmooth.x) * 0.03;
        pointerSmooth.y += (pointerTarget.y - pointerSmooth.y) * 0.03;
      }

      const px = pointerSmooth.x * 20;
      const py = pointerSmooth.y * 14;

      // 1. Subtle architectural dot grid (whisper-quiet spatial structure)
      const step = 64;
      ctx.fillStyle = `hsl(${fgHsl} / ${isDark ? 0.045 : 0.055})`;
      for (let gx = (width % step) / 2; gx < width; gx += step) {
        for (let gy = (height % step) / 2; gy < height; gy += step) {
          ctx.fillRect(gx, gy, 1, 1);
        }
      }

      // 2. Harmonious sweeping topographic contour family (clean, fluid, disciplined)
      const ribbonCount = 12;
      const segments = 54;
      for (let r = 0; r < ribbonCount; r++) {
        const norm = r / (ribbonCount - 1);
        const edgeFade = Math.sin(norm * Math.PI); // brightest in middle band, softly fading at top/bottom
        const isPrimaryLine = r === 4 || r === 7;
        const baseY = height * (0.14 + norm * 0.72) + py * (0.25 + norm * 0.55);

        ctx.beginPath();
        for (let s = 0; s <= segments; s++) {
          const u = s / segments;
          const x = -32 + u * (width + 64);
          // Smooth, low-frequency architectural wave (no jittery high-frequency noise)
          const waveA = Math.sin(u * 3.1 + t + r * 0.28) * (34 + edgeFade * 22);
          const waveB = Math.cos(u * 5.2 - t * 0.55 + r * 0.45) * 12;
          const drift = Math.sin(u * Math.PI) * px * (0.18 + norm * 0.22);
          const y = baseY + waveA + waveB + drift * 0.25;

          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        const alpha = isPrimaryLine
          ? isDark
            ? 0.24
            : 0.22
          : (isDark ? 0.055 : 0.05) + edgeFade * (isDark ? 0.085 : 0.075);

        ctx.strokeStyle = `hsl(${primaryHsl} / ${alpha.toFixed(3)})`;
        ctx.lineWidth = isPrimaryLine ? 1.15 : 0.75;
        ctx.stroke();
      }

      // 3. Delicate drifting luminous dust motes
      for (const m of motes) {
        if (animate) {
          m.phase += m.phaseSpeed;
          m.x += m.vx;
          m.y += m.vy;
          if (m.y < -12) {
            m.y = height + 12;
            m.x = Math.random() * width;
          }
          if (m.x < -12) m.x = width + 12;
          else if (m.x > width + 12) m.x = -12;
        }

        const mx = m.x + px * m.depth * 0.45;
        const my = m.y + py * m.depth * 0.45;
        const pulse = 0.4 + 0.6 * Math.sin(m.phase);

        if (m.r > 1.45) {
          const halo = ctx.createRadialGradient(mx, my, 0, mx, my, m.r * 5.5);
          halo.addColorStop(0, `hsl(${primaryHsl} / ${(0.28 * pulse).toFixed(3)})`);
          halo.addColorStop(1, `hsl(${primaryHsl} / 0)`);
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(mx, my, m.r * 5.5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `hsl(${primaryHsl} / ${((isDark ? 0.68 : 0.52) * pulse).toFixed(3)})`;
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
      className={`pointer-events-none fixed inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {/* Soft top-edge atmospheric accent glow (restrained, never muddy) */}
      <div
        className="absolute left-1/2 -top-44 -translate-x-1/2 h-[420px] w-[760px] rounded-full blur-[130px] opacity-20 dark:opacity-15 transition-colors duration-700"
        style={{ background: 'radial-gradient(ellipse at center, hsl(var(--primary) / 0.7), transparent 72%)' }}
      />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      {/* Gentle central radial calm-zone so the solid card reads effortlessly */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(520px 380px at 50% 50%, hsl(var(--background) / 0.52), transparent 75%)',
        }}
      />
    </div>
  );
}
