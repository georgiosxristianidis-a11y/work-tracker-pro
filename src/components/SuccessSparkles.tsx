import { useEffect, useRef } from 'react';
import type { CelebrationHandle } from '../lib/particle-celebration';

/**
 * GPU-accelerated particle morph celebration.
 * Particles assemble from chaos into ✓, then disperse.
 * Dynamically loads WebGL shaders only when triggered so boot stays lean.
 */
interface SuccessSparklesProps {
  active: boolean;
  glyph?: string;
  count?: number;
  duration?: number;
}

export const SuccessSparkles = ({
  active,
  glyph = '✓',
  count = 1200,
  duration = 1500,
}: SuccessSparklesProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<CelebrationHandle | null>(null);

  useEffect(() => {
    if (!active) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || document.documentElement.dataset.powerSave === 'true';
    if (reducedMotion) return;

    let cancelled = false;

    void import('../lib/particle-celebration')
      .then(({ createCelebration, hexToGL }) => {
        if (cancelled || !canvasRef.current) return;
        const target = canvasRef.current;
        const accent = getComputedStyle(target).getPropertyValue('--a').trim();
        const color = hexToGL(accent);

        const dpr = Math.min(window.devicePixelRatio || 1, 3);
        const rect = target.getBoundingClientRect();
        target.width = rect.width * dpr;
        const rootEl = typeof document !== 'undefined' ? document.documentElement : null;
        const isDarkTheme = rootEl ? (rootEl.classList.contains('dark') || rootEl.classList.contains('indigo')) : true;
        const blendMode = isDarkTheme ? 'additive' : 'normal';

        const celebration = createCelebration(target, {
          glyph,
          color,
          count,
          duration,
          blendMode,
        });

        if (celebration) {
          handleRef.current = celebration;
          celebration.start();
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      handleRef.current?.dispose();
      handleRef.current = null;
    };
  }, [active, count, duration, glyph]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 pointer-events-none z-50"
      style={{ width: '100%', height: '100%' }}
      aria-hidden="true"
    />
  );
};
