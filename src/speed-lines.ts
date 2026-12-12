/** Crisp peripheral anime/arcade radial speed streaks for high-speed runs, Boost, and 360° Loops. */
export function createSpeedLines(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  const rays = Array.from({ length: 56 }, (_, i) => ({
    angle: (i / 56) * Math.PI * 2 + (i % 3) * 0.03,
    phase: (i * 0.37) % 1,
    speed: 1.7 + (i % 5) * 0.45,
    width: 1.1 + (i % 3) * 0.8,
    inner: 0.48 + (i % 4) * 0.055,
  }));

  let w = 0;
  let h = 0;
  let smoothIntensity = 0;

  return {
    resize(width: number, height: number) {
      w = Math.max(1, Math.round(width));
      h = Math.max(1, Math.round(height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    },
    render(intensity: number, color: string, elapsedSeconds: number, dt: number, reducedMotion: boolean) {
      const target = reducedMotion ? 0 : Math.max(0, Math.min(1, intensity));
      smoothIntensity += (target - smoothIntensity) * Math.min(1, dt * 11);
      if (smoothIntensity < 0.015) {
        if (w > 0 && h > 0) ctx.clearRect(0, 0, w, h);
        return;
      }
      ctx.clearRect(0, 0, w, h);
      const cx = w * 0.5;
      const cy = h * 0.48;
      const radius = Math.hypot(cx, cy);
      ctx.save();
      ctx.lineCap = "round";
      for (const ray of rays) {
        const cycle = (ray.phase + elapsedSeconds * ray.speed) % 1;
        const startR = radius * (ray.inner + cycle * 0.16);
        const endR = radius * (ray.inner + 0.36 + cycle * 0.44);
        const alpha = Math.sin(cycle * Math.PI) * smoothIntensity * 0.62;
        if (alpha <= 0.01) continue;
        const cos = Math.cos(ray.angle);
        const sin = Math.sin(ray.angle);
        ctx.strokeStyle = color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = ray.width * (0.75 + smoothIntensity * 0.9);
        ctx.beginPath();
        ctx.moveTo(cx + cos * startR, cy + sin * startR);
        ctx.lineTo(cx + cos * endR, cy + sin * endR);
        ctx.stroke();
      }
      ctx.restore();
    },
  };
}
