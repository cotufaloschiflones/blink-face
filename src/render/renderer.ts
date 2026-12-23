import { FACE_OVAL, PIECES, SHAPES, type PieceId } from '../face/pieces';
import { toPixels, type FaceFrame, type Point3, type Vec } from '../face/frame';
import type { View } from '../face/view';
import { Inpainter } from './inpaint';

const VERTEX = `#version 300 es
in vec2 aCorner;
uniform vec4 uRect;    // quad in source stage pixels: x, y, w, h
uniform mat3 uMove;    // source to destination stage pixels
uniform vec2 uStage;
out vec2 vSrc;
out vec2 vDst;
void main() {
  vSrc = uRect.xy + aCorner * uRect.zw;
  vDst = (uMove * vec3(vSrc, 1.0)).xy;
  gl_Position = vec4(vDst.x / uStage.x * 2.0 - 1.0, 1.0 - vDst.y / uStage.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
const int MAX_POINTS = 36;
in vec2 vSrc;
in vec2 vDst;
uniform int uMode;     // 0 camera, 1 wipe to skin, 2 cut-out
uniform sampler2D uCamera;
uniform sampler2D uSkin;
uniform vec4 uView;    // camera picture on the stage: x, y, w, h
uniform vec4 uRoi;     // area covered by the skin texture: x, y, w, h
uniform vec2 uShape[MAX_POINTS];
uniform int uShapeCount;
uniform vec2 uOval[MAX_POINTS];
uniform vec2 uEdge;    // solid margin, soft edge, in pixels
uniform float uUnit;
uniform float uAlpha;
uniform float uSeed;
out vec4 color;

vec3 camera(vec2 p) {
  vec2 uv = (p - uView.xy) / uView.zw;
  return texture(uCamera, vec2(1.0 - uv.x, uv.y)).rgb;
}
vec3 skin(vec2 p) { return texture(uSkin, (p - uRoi.xy) / uRoi.zw).rgb; }

float grain(vec2 p) {
  return fract(sin(dot(floor(p), vec2(12.9898, 78.233)) + uSeed) * 43758.5453) - 0.5;
}

// Signed distance to a polygon (Inigo Quilez).
float polygon(vec2 p, vec2 v[MAX_POINTS], int n) {
  float d = dot(p - v[0], p - v[0]);
  float s = 1.0;
  for (int i = 0, j = n - 1; i < n; j = i, i++) {
    vec2 e = v[j] - v[i];
    vec2 w = p - v[i];
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}

void main() {
  if (uMode == 0) {
    color = vec4(camera(vSrc), 1.0);
    return;
  }
  float d = polygon(vSrc, uShape, uShapeCount);
  float mask = (1.0 - smoothstep(uEdge.x, uEdge.x + uEdge.y, d)) * uAlpha;
  if (mask <= 0.002) discard;
  vec3 c;
  if (uMode == 1) {
    // Never paint skin over the hair or the background next to the temples.
    mask *= 1.0 - smoothstep(-0.03 * uUnit, 0.04 * uUnit, polygon(vDst, uOval, MAX_POINTS));
    c = skin(vSrc) + grain(vDst) * 0.022;
  } else {
    // Over the face, swap the skin tone around the piece for the one underneath,
    // so it blends in instead of looking like a sticker.
    float onFace = 1.0 - smoothstep(-0.12 * uUnit, 0.02 * uUnit, polygon(vDst, uOval, MAX_POINTS));
    c = camera(vSrc) + (skin(vDst) - skin(vSrc)) * onFace;
  }
  color = vec4(clamp(c, 0.0, 1.0) * mask, mask);
}`;

const SKIN_SIZE = 128;

export interface DrawnPiece {
  id: PieceId;
  /** Displacement from the piece's home, in face units. */
  offset: Vec;
  angle: number;
  alpha: number;
}

export interface Face {
  points: Point3[];
  frame: FaceFrame;
  homes: Record<PieceId, Vec>;
}

export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly program: WebGLProgram;
  private readonly cameraTexture: WebGLTexture;
  private readonly skinTexture: WebGLTexture;
  private readonly skinCanvas = document.createElement('canvas');
  private readonly skinCtx: CanvasRenderingContext2D;
  private readonly inpainter = new Inpainter(SKIN_SIZE);
  private readonly skinPixels = new Uint8Array(SKIN_SIZE * SKIN_SIZE * 4);
  private roi = { x: 0, y: 0, w: 1, h: 1 };

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.skinCanvas.width = this.skinCanvas.height = SKIN_SIZE;
    this.skinCtx = this.skinCanvas.getContext('2d', { willReadFrequently: true })!;

    this.program = link(gl, VERTEX, FRAGMENT);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(this.program, 'aCorner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.cameraTexture = texture(gl, 0);
    this.skinTexture = texture(gl, 1);
    gl.uniform1i(this.at('uCamera'), 0);
    gl.uniform1i(this.at('uSkin'), 1);
  }

  /** Load a new camera frame and rebuild the bare skin under the features. */
  setFrame(frame: HTMLCanvasElement, view: View, face: Face | null) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.cameraTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, frame);
    if (face) this.updateSkin(frame, view, face);
  }

  private updateSkin(frame: HTMLCanvasElement, view: View, face: Face) {
    const oval = FACE_OVAL.map((i) => face.points[i]);
    const xs = oval.map((p) => p.x);
    const ys = oval.map((p) => p.y);
    const margin = face.frame.unit * 0.1;
    const x = Math.min(...xs) - margin;
    const y = Math.min(...ys) - margin;
    const w = Math.max(...xs) + margin - x;
    const h = Math.max(...ys) + margin - y;
    this.roi = { x, y, w, h };

    const ctx = this.skinCtx;
    const S = SKIN_SIZE;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, S, S);
    // Stage pixels to skin texels, then the mirrored camera picture on the stage.
    ctx.setTransform(S / w, 0, 0, S / h, (-x * S) / w, (-y * S) / h);
    ctx.save();
    ctx.translate(view.x + view.w, view.y);
    ctx.scale(-1, 1);
    ctx.drawImage(frame, 0, 0, view.w, view.h);
    ctx.restore();

    // Keep only skin: inside the face, away from hair, background and features.
    ctx.globalCompositeOperation = 'destination-in';
    trace(ctx, oval);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineJoin = 'round';
    trace(ctx, oval);
    ctx.lineWidth = face.frame.unit * 0.12;
    ctx.stroke();
    for (const id of PIECES) {
      const { outline, erase } = SHAPES[id];
      trace(
        ctx,
        (erase.outline ?? outline).map((i) => face.points[i]),
      );
      ctx.lineWidth = (erase.expand + erase.feather) * 2 * face.frame.unit;
      ctx.fill();
      ctx.stroke();
    }

    this.inpainter.run(ctx.getImageData(0, 0, S, S).data, this.skinPixels);
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.skinTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.skinPixels);
  }

  /** `wipe` goes from 0 (untouched face) to 1 (blank face). */
  draw(view: View, face: Face | null, wipe: number, pieces: DrawnPiece[]) {
    const { gl, canvas } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(view.stageW * dpr);
    const height = Math.round(view.stageH * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.uniform2f(this.at('uStage'), view.stageW, view.stageH);
    gl.uniform4f(this.at('uView'), view.x, view.y, view.w, view.h);

    gl.uniform1i(this.at('uMode'), 0);
    gl.uniform4f(this.at('uRect'), 0, 0, view.stageW, view.stageH);
    gl.uniformMatrix3fv(this.at('uMove'), false, IDENTITY);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!face || wipe <= 0) return;

    const { roi } = this;
    gl.uniform4f(this.at('uRoi'), roi.x, roi.y, roi.w, roi.h);
    gl.uniform2fv(this.at('uOval'), flatten(face.points, FACE_OVAL));
    gl.uniform1f(this.at('uUnit'), face.frame.unit);
    gl.uniform1f(this.at('uSeed'), Math.random() * 100);

    gl.uniform1i(this.at('uMode'), 1);
    gl.uniform1f(this.at('uAlpha'), wipe);
    for (const id of PIECES) {
      const { outline, erase } = SHAPES[id];
      this.patch(face, erase.outline ?? outline, erase);
    }

    gl.uniform1i(this.at('uMode'), 2);
    for (const piece of pieces) {
      if (piece.alpha <= 0) continue;
      gl.uniform1f(this.at('uAlpha'), piece.alpha);
      gl.uniformMatrix3fv(this.at('uMove'), false, pieceMatrix(face, piece));
      this.patch(face, SHAPES[piece.id].outline, SHAPES[piece.id].cut);
    }
  }

  private patch(face: Face, outline: number[], edge: { expand: number; feather: number }) {
    const { gl } = this;
    const expand = edge.expand * face.frame.unit;
    const feather = edge.feather * face.frame.unit;
    const margin = expand + feather;
    const xs = outline.map((i) => face.points[i].x);
    const ys = outline.map((i) => face.points[i].y);
    const x = Math.min(...xs) - margin;
    const y = Math.min(...ys) - margin;
    gl.uniform4f(
      this.at('uRect'),
      x,
      y,
      Math.max(...xs) + margin - x,
      Math.max(...ys) + margin - y,
    );
    gl.uniform2fv(this.at('uShape'), flatten(face.points, outline));
    gl.uniform1i(this.at('uShapeCount'), outline.length);
    gl.uniform2f(this.at('uEdge'), expand, feather);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private at(name: string) {
    if (!this.uniforms.has(name)) {
      this.uniforms.set(name, this.gl.getUniformLocation(this.program, name));
    }
    return this.uniforms.get(name)!;
  }
}

const IDENTITY = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

/** Rotate around the piece's home, then move it by its offset. */
function pieceMatrix(face: Face, piece: DrawnPiece): Float32Array {
  const home = face.homes[piece.id];
  const move = toPixels(face.frame, piece.offset);
  const cos = Math.cos(piece.angle);
  const sin = Math.sin(piece.angle);
  return new Float32Array([
    cos,
    sin,
    0,
    -sin,
    cos,
    0,
    home.x + move.x - cos * home.x + sin * home.y,
    home.y + move.y - sin * home.x - cos * home.y,
    1,
  ]);
}

function flatten(points: Vec[], indices: readonly number[]): Float32Array {
  const out = new Float32Array(indices.length * 2);
  indices.forEach((index, i) => {
    out[i * 2] = points[index].x;
    out[i * 2 + 1] = points[index].y;
  });
  return out;
}

export function trace(ctx: CanvasRenderingContext2D, points: Vec[]) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

function texture(gl: WebGL2RenderingContext, unit: number): WebGLTexture {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader failed to compile');
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'Program failed to link');
  }
  return program;
}
