import { FACE_OVAL, SHAPES, type PieceId } from '../face/pieces';
import type { Vec } from '../face/frame';
import type { Face } from '../face/face';
import { pixelRatio, type View } from '../face/view';
import { trace } from '../render/skin';

interface Scrap {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  size: number;
  color: string;
  life: number;
}

const COLORS = ['#ffd034', '#e5352b', '#ffffff', '#7ff0dd'];
const GRAVITY = 1500;

/** Outlines and paper confetti drawn over the camera. */
export class Overlay {
  private readonly ctx: CanvasRenderingContext2D;
  private scraps: Scrap[] = [];
  private dirty = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  burst(at: Vec, amount: number) {
    for (let i = 0; i < amount; i++) {
      const direction = Math.random() * Math.PI * 2;
      const speed = 150 + Math.random() * 450;
      this.scraps.push({
        x: at.x,
        y: at.y,
        vx: Math.cos(direction) * speed,
        vy: Math.sin(direction) * speed - 250,
        angle: Math.random() * 6,
        spin: (Math.random() - 0.5) * 16,
        size: 7 + Math.random() * 9,
        color: COLORS[i % COLORS.length],
        life: 1.1,
      });
    }
  }

  draw(view: View, dt: number, face: Face | null, guide: PieceId | null, framing: boolean) {
    const active = this.scraps.length > 0 || (face && (guide || framing));
    if (!active && !this.dirty) return;
    this.dirty = !!active;

    const { ctx, canvas } = this;
    const dpr = pixelRatio();
    const w = Math.round(view.stageW * dpr);
    const h = Math.round(view.stageH * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, view.stageW, view.stageH);

    if (face && framing) this.outline(face, FACE_OVAL, 0.03);
    if (face && guide) this.outline(face, SHAPES[guide].outline, 0.025);

    this.scraps = this.scraps.filter((s) => (s.life -= dt) > 0);
    for (const s of this.scraps) {
      s.vy += GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.angle += s.spin * dt;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.globalAlpha = Math.min(1, s.life * 3);
      ctx.fillStyle = s.color;
      ctx.fillRect(-s.size / 2, -s.size / 3, s.size, s.size * 0.66);
      ctx.restore();
    }
  }

  private outline(face: Face, indices: readonly number[], width: number) {
    const { ctx } = this;
    const unit = face.frame.unit;
    trace(
      ctx,
      indices.map((i) => face.points[i]),
    );
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(3, unit * width);
    ctx.setLineDash([unit * 0.05, unit * 0.075]);
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
}
