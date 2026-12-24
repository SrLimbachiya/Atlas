/** About Developer — Full-Viewport Scoped Animated Stage + Open Editorial Bento Layout */

import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bug,
  Check,
  Code2,
  Copy,
  Github,
  Globe,
  Heart,
  Mail,
  Scale,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import { AtlasLogo } from '@/components/AtlasLogo';
import { Button } from '@/components/ui/button';

const REPO_URL = 'https://github.com/SrLimbachiya/Atlas';
const ISSUES_URL = 'https://github.com/SrLimbachiya/Atlas/issues/new/choose';
const DEV_EMAIL = 'Sr.limbachiya7@gmail.com';

const WAYS_TO_HELP = [
  {
    icon: Star,
    title: 'Star & Share on GitHub',
    subtitle: 'Helps other engineers and privacy-first teams discover Atlas.',
    href: REPO_URL,
  },
  {
    icon: Code2,
    title: 'Contribute Code or Parsers',
    subtitle: 'PRs for MCP tools, multilingual quality, UI craft, or fixes are always welcome.',
    href: REPO_URL,
  },
  {
    icon: Bug,
    title: 'Share Edge Cases & Ideas',
    subtitle: 'Report a tricky document format or suggest a workflow improvement.',
    href: ISSUES_URL,
  },
  {
    icon: Globe,
    title: 'Test Languages & Platforms',
    subtitle: 'Help verify Indic/global scripts and macOS, Linux, and Windows setups.',
    href: `${REPO_URL}/issues`,
  },
];

interface Orb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  speed: number;
  hueShift: number;
}

interface StarDot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  speed: number;
  depth: number;
}

interface Streak {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  len: number;
}

function parseHsl(raw: string): [number, number, number] {
  const nums = raw.match(/[\d.]+/g);
  if (nums && nums.length >= 3) {
    return [Number(nums[0]), Number(nums[1]), Number(nums[2])];
  }
  return [213, 94, 62];
}

function readPalette() {
  const root = document.documentElement;
  const styles = getComputedStyle(root);
  const raw = styles.getPropertyValue('--primary').trim() || '213 94% 62%';
  const [h, s, l] = parseHsl(raw);
  return {
    h,
    s,
    l,
    primaryHsl: raw,
    isDark: root.classList.contains('dark'),
    reducedMotion:
      root.dataset.motion === 'reduced' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
}

/** Full-viewport accent-aware Aurora Mesh + Starlight Field + Shooting Streaks (rendered ONLY when About tab is open) */
export function AboutFullPageCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let pal = readPalette();
    let w = window.innerWidth;
    let h = window.innerHeight;
    let rafId = 0;
    let t = 0;

    const pointerTarget = { x: w * 0.5, y: h * 0.35, active: false };
    const pointerSmooth = { x: w * 0.5, y: h * 0.35 };

    let orbs: Orb[] = [];
    let stars: StarDot[] = [];
    let streaks: Streak[] = [];

    const seed = () => {
      orbs = [
        { x: w * 0.22, y: h * 0.25, vx: 0.22, vy: 0.14, r: Math.max(w, h) * 0.34, phase: 0, speed: 0.004, hueShift: 0 },
        { x: w * 0.78, y: h * 0.3, vx: -0.18, vy: 0.16, r: Math.max(w, h) * 0.32, phase: 2.1, speed: 0.0035, hueShift: 26 },
        { x: w * 0.52, y: h * 0.78, vx: 0.14, vy: -0.15, r: Math.max(w, h) * 0.3, phase: 4.2, speed: 0.003, hueShift: -22 },
      ];
      const count = Math.max(42, Math.min(88, Math.round((w * h) / 18000)));
      stars = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.18,
        vy: -0.07 - Math.random() * 0.18,
        r: i % 8 === 0 ? 2.1 + Math.random() * 1.1 : 0.8 + Math.random() * 0.95,
        phase: Math.random() * Math.PI * 2,
        speed: 0.014 + Math.random() * 0.02,
        depth: 0.3 + Math.random() * 0.9,
      }));
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    };

    resize();

    const draw = (animate: boolean) => {
      ctx.clearRect(0, 0, w, h);
      const { h: hue, s: sat, l: light, primaryHsl, isDark } = pal;

      if (animate) {
        t += 0.005;
        pointerSmooth.x += (pointerTarget.x - pointerSmooth.x) * 0.04;
        pointerSmooth.y += (pointerTarget.y - pointerSmooth.y) * 0.04;
      }

      const normPx = (pointerSmooth.x / Math.max(1, w) - 0.5) * 2;
      const normPy = (pointerSmooth.y / Math.max(1, h) - 0.5) * 2;

      // 1. Living breathing Aurora Mesh Orbs (clearly visible, sculptural depth)
      for (const orb of orbs) {
        if (animate) {
          orb.phase += orb.speed;
          orb.x += orb.vx + Math.sin(orb.phase) * 0.25;
          orb.y += orb.vy + Math.cos(orb.phase * 0.8) * 0.2;
          if (orb.x < -orb.r * 0.2 || orb.x > w + orb.r * 0.2) orb.vx *= -1;
          if (orb.y < -orb.r * 0.2 || orb.y > h + orb.r * 0.2) orb.vy *= -1;
        }
        const oh = (hue + orb.hueShift + 360) % 360;
        const os = Math.min(95, sat);
        const ol = isDark ? Math.max(46, Math.min(64, light)) : Math.max(48, Math.min(68, light + 8));
        const ox = orb.x + normPx * 28;
        const oy = orb.y + normPy * 20;
        const grad = ctx.createRadialGradient(ox, oy, 0, ox, oy, orb.r);
        grad.addColorStop(0, `hsla(${oh}, ${os}%, ${ol}%, ${isDark ? 0.2 : 0.14})`);
        grad.addColorStop(0.5, `hsla(${oh}, ${os}%, ${ol}%, ${isDark ? 0.07 : 0.05})`);
        grad.addColorStop(1, `hsla(${oh}, ${os}%, ${ol}%, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(ox, oy, orb.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Interactive pointer halo glow
      if (pointerTarget.active) {
        const pGrad = ctx.createRadialGradient(pointerSmooth.x, pointerSmooth.y, 0, pointerSmooth.x, pointerSmooth.y, 260);
        pGrad.addColorStop(0, `hsl(${primaryHsl} / ${isDark ? 0.14 : 0.1})`);
        pGrad.addColorStop(1, `hsl(${primaryHsl} / 0)`);
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(pointerSmooth.x, pointerSmooth.y, 260, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Sweeping luminous silk ribbon waves
      const ribbons = 7;
      for (let r = 0; r < ribbons; r++) {
        const norm = r / (ribbons - 1);
        const yBase = h * (0.14 + norm * 0.74) + normPy * (14 + norm * 22);
        ctx.beginPath();
        const segs = 56;
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const x = -24 + u * (w + 48);
          const y =
            yBase +
            Math.sin(u * 3.2 + t * (0.95 + norm * 0.25) + r * 0.6) * (34 + norm * 18) +
            Math.cos(u * 5.8 - t * 0.6 + r * 0.9) * 12 +
            Math.sin(u * Math.PI) * normPx * 18;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const alpha = (isDark ? 0.14 : 0.13) + Math.sin(norm * Math.PI) * (isDark ? 0.18 : 0.14);
        ctx.strokeStyle = `hsl(${primaryHsl} / ${alpha.toFixed(3)})`;
        ctx.lineWidth = r === 2 || r === 4 ? 1.4 : 0.85;
        ctx.stroke();
      }

      // 4. Twinkling starlight field
      for (const st of stars) {
        if (animate) {
          st.phase += st.speed;
          st.x += st.vx;
          st.y += st.vy;
          if (st.y < -14) {
            st.y = h + 14;
            st.x = Math.random() * w;
          }
          if (st.x < -14) st.x = w + 14;
          else if (st.x > w + 14) st.x = -14;
        }
        const sx = st.x + normPx * st.depth * 20;
        const sy = st.y + normPy * st.depth * 14;
        const pulse = 0.35 + 0.65 * Math.sin(st.phase);

        if (st.r > 1.8) {
          const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, st.r * 6.5);
          g.addColorStop(0, `hsl(${primaryHsl} / ${(0.45 * pulse).toFixed(3)})`);
          g.addColorStop(1, `hsl(${primaryHsl} / 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(sx, sy, st.r * 6.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = `hsl(${primaryHsl} / ${((isDark ? 0.85 : 0.65) * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Occasional delicate shooting starlight streaks
      if (animate && streaks.length < 3 && Math.random() < 0.018) {
        streaks.push({
          x: w * (0.25 + Math.random() * 0.75),
          y: Math.random() * h * 0.45,
          vx: -4.2 - Math.random() * 2.4,
          vy: 1.9 + Math.random() * 1.4,
          life: 0,
          maxLife: 38 + Math.random() * 22,
          len: 70 + Math.random() * 48,
        });
      }
      if (streaks.length > 0) {
        const next: Streak[] = [];
        for (const m of streaks) {
          m.life += animate ? 1 : 0;
          m.x += m.vx;
          m.y += m.vy;
          if (m.life >= m.maxLife) continue;
          const a = Math.sin((m.life / m.maxLife) * Math.PI) * (isDark ? 0.7 : 0.5);
          const mag = Math.hypot(m.vx, m.vy) || 1;
          const tx = m.x - (m.vx / mag) * m.len;
          const ty = m.y - (m.vy / mag) * m.len;
          const grad = ctx.createLinearGradient(m.x, m.y, tx, ty);
          grad.addColorStop(0, `hsl(${primaryHsl} / ${a.toFixed(3)})`);
          grad.addColorStop(1, `hsl(${primaryHsl} / 0)`);
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(m.x, m.y);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          next.push(m);
        }
        streaks = next;
      }
    };

    const loop = () => {
      if (!document.hidden) draw(!pal.reducedMotion);
      if (!pal.reducedMotion) rafId = window.requestAnimationFrame(loop);
    };

    if (pal.reducedMotion) draw(false);
    else rafId = window.requestAnimationFrame(loop);

    const onMove = (e: PointerEvent) => {
      pointerTarget.x = e.clientX;
      pointerTarget.y = e.clientY;
      pointerTarget.active = true;
    };
    const onLeave = () => {
      pointerTarget.active = false;
    };

    const mo = new MutationObserver(() => {
      const next = readPalette();
      const wasReduced = pal.reducedMotion;
      pal = next;
      if (next.reducedMotion) {
        window.cancelAnimationFrame(rafId);
        draw(false);
      } else if (wasReduced) {
        rafId = window.requestAnimationFrame(loop);
      }
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-accent', 'data-surface', 'data-motion', 'style'],
    });

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave);
    return () => {
      window.cancelAnimationFrame(rafId);
      mo.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
      aria-hidden="true"
    />
  );
}

export function AboutDeveloperTab() {
  const [copiedEmail, setCopiedEmail] = useState(false);

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(DEV_EMAIL);
      setCopiedEmail(true);
      toast.success('Email copied to clipboard', { description: DEV_EMAIL });
      window.setTimeout(() => setCopiedEmail(false), 2200);
    } catch {
      toast.error('Could not copy email');
    }
  };

  return (
    <div className="relative z-10 space-y-8 py-4 sm:py-6">
      {/* ── 1. OPEN EDITORIAL HERO (Floats cleanly over the living canvas — NO nested box!) ── */}
      <section className="mx-auto max-w-2xl text-center space-y-5 pt-2 sm:pt-4 atlas-fade-up">
        <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-card/75 backdrop-blur-md px-3.5 py-1 text-[11.5px] font-medium text-foreground shadow-sm">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span>Built independently by Sr Limbachiya</span>
          <span className="text-border">·</span>
          <span className="font-mono text-[10.5px] text-primary">MIT Open Source</span>
        </div>

        <h2 className="font-display text-3xl sm:text-[42px] font-semibold tracking-[-0.035em] leading-[1.1] text-foreground">
          Crafted for people who{' '}
          <span className="text-primary">own their knowledge.</span>
        </h2>

        <p className="mx-auto max-w-xl text-sm sm:text-[15px] leading-relaxed text-muted-foreground">
          I created <strong className="font-semibold text-foreground">Atlas</strong> so individuals and teams can
          search, reason, and collaborate across private documents in any language—entirely on their own machine,
          with strict role boundaries and zero cloud lock-in.
        </p>

        {/* Clean Centered Action Pills */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <Button
            asChild
            size="default"
            className="group h-10 rounded-full px-5 text-xs sm:text-[13px] font-medium shadow-md transition-all hover:brightness-105 active:scale-[0.98]"
            style={{ boxShadow: '0 10px 26px -10px hsl(var(--primary) / 0.65)' }}
          >
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
              <Star className="mr-1.5 h-3.5 w-3.5 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110" />
              Star Atlas on GitHub
              <ArrowUpRight className="ml-1.5 h-3.5 w-3.5 opacity-85 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </a>
          </Button>

          <Button
            asChild
            size="default"
            variant="outline"
            className="h-10 rounded-full border-border/80 bg-card/75 backdrop-blur-md px-4 text-xs sm:text-[13px] font-medium hover:bg-card"
          >
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
              <Github className="mr-1.5 h-3.5 w-3.5" />
              View Source
            </a>
          </Button>

          <Button
            type="button"
            size="default"
            variant="outline"
            onClick={handleCopyEmail}
            className="h-10 rounded-full border-border/80 bg-card/75 backdrop-blur-md px-4 text-xs sm:text-[13px] font-medium hover:bg-card"
            title={`Copy ${DEV_EMAIL}`}
          >
            {copiedEmail ? (
              <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Mail className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" />
            )}
            <span>{copiedEmail ? 'Email Copied' : DEV_EMAIL}</span>
            {!copiedEmail && <Copy className="ml-1.5 h-3 w-3 opacity-55" />}
          </Button>
        </div>
      </section>

      {/* ── 2. ASYMMETRIC FROSTED BENTO GRID (Airy, translucent glass over living backdrop) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Polite Invitation & Clean Actionable List */}
        <div
          className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-border/75 bg-card/80 backdrop-blur-xl p-6 shadow-lg atlas-fade-up"
          style={{ animationDelay: '70ms' }}
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.14em] text-primary">
                <Heart className="h-3.5 w-3.5" />
                <span>Support the project</span>
              </div>
              <h3 className="font-display text-lg font-semibold tracking-tight text-foreground">
                Would you like to help Atlas grow?
              </h3>
              <p className="text-xs sm:text-[13px] leading-relaxed text-muted-foreground">
                Atlas is free and open source with no strings attached. If it has been helpful to you, even a tiny
                contribution—a GitHub star, a bug report, or a pull request—goes a long way.
              </p>
            </div>

            <div className="divide-y divide-border/60">
              {WAYS_TO_HELP.map((item) => {
                const Icon = item.icon;
                return (
                  <a
                    key={item.title}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary transition-transform duration-200 group-hover:scale-105">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-foreground group-hover:text-primary transition-colors">
                          {item.title}
                        </div>
                        <p className="text-xs text-muted-foreground leading-snug mt-0.5">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground/60 transition-all group-hover:text-primary group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </a>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Creator Card + Principles */}
        <div
          className="lg:col-span-5 flex flex-col justify-between gap-5 rounded-2xl border border-border/75 bg-card/80 backdrop-blur-xl p-6 shadow-lg atlas-fade-up"
          style={{ animationDelay: '130ms' }}
        >
          <div className="space-y-5">
            {/* Creator Signature */}
            <div className="flex items-center gap-3.5">
              <div className="relative shrink-0 atlas-float-gentle">
                <div
                  className="flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-background font-display text-lg font-bold tracking-tight text-primary"
                  style={{ boxShadow: '0 8px 22px -8px hsl(var(--primary) / 0.45)' }}
                >
                  SL
                </div>
              </div>
              <div className="min-w-0">
                <div className="font-display text-base font-semibold text-foreground">Sr Limbachiya</div>
                <div className="text-xs text-muted-foreground">Creator &amp; Solo Maintainer</div>
              </div>
            </div>

            <p className="text-xs sm:text-[13px] leading-relaxed text-muted-foreground">
              Thank you sincerely for trying Atlas. Every release is shaped by real-world workflows—from Indic &amp;
              multilingual parsing to space-isolated enterprise security. If you have ideas or want to collaborate,
              my inbox is always open.
            </p>

            {/* Clean 3-row Pillars */}
            <div className="space-y-2.5 border-t border-border/60 pt-4 text-xs">
              <div className="flex items-center gap-2.5">
                <Scale className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="font-medium text-foreground">MIT License</span>
                <span className="text-muted-foreground ml-auto">Free &amp; transparent</span>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span className="font-medium text-foreground">100% Local-First</span>
                <span className="text-muted-foreground ml-auto">Zero tracking</span>
              </div>
              <div className="flex items-center gap-2.5">
                <AtlasLogo size="sm" />
                <span className="font-medium text-foreground">Atlas Platform</span>
                <span className="text-muted-foreground ml-auto">In-folder vault</span>
              </div>
            </div>
          </div>

          <Button
            asChild
            variant="outline"
            className="group h-9 w-full rounded-xl border-primary/30 bg-primary/[0.06] text-xs font-medium text-foreground hover:bg-primary/15 hover:text-primary"
          >
            <a href={`mailto:${DEV_EMAIL}?subject=Hello%20from%20an%20Atlas%20User`}>
              <Mail className="mr-1.5 h-3.5 w-3.5 text-primary" />
              Say Hello to Sr Limbachiya
              <ArrowUpRight className="ml-auto h-3.5 w-3.5 opacity-70 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </a>
          </Button>
        </div>
      </div>
    </div>
  );
}
