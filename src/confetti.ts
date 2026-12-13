/** A short burst on a throwaway canvas. Skipped when the visitor prefers reduced motion. */
export function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = Object.assign(document.createElement('canvas'), { className: 'confetti', width: innerWidth, height: innerHeight });
  canvas.setAttribute('aria-hidden', 'true');
  (document.fullscreenElement ?? document.body).append(canvas);
  const c = canvas.getContext('2d')!;
  const colors = ['#5b2bd9', '#9b7bf0', '#e8a400', '#ffcf4d', '#cfc2f8'];
  const bits = Array.from({ length: 160 }, (_, i) => ({
    x: canvas.width / 2, y: canvas.height * 0.45, vx: (Math.random() - 0.5) * 18, vy: -Math.random() * 17 - 4,
    w: 6 + Math.random() * 6, spin: Math.random() * 6, color: colors[i % colors.length]!
  }));
  const started = performance.now();
  const frame = (t: number) => {
    c.clearRect(0, 0, canvas.width, canvas.height);
    for (const b of bits) {
      b.vy += 0.4; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.spin += 0.2;
      c.fillStyle = b.color;
      c.fillRect(b.x, b.y, b.w, b.w * Math.abs(Math.cos(b.spin)));
    }
    if (t - started < 2600) requestAnimationFrame(frame); else canvas.remove();
  };
  requestAnimationFrame(frame);
}
