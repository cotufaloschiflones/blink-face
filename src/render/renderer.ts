import type { Face } from '../face/face';
import { FACE_OVAL, PIECES, SHAPES, type PieceId } from '../face/pieces';
import { toPixels, type Vec } from '../face/frame';
import { pixelRatio, type View } from '../face/view';
import { SKIN_SIZE, skinArea, type Rect, type Skin } from './skin';

/**
 * Measuring the distance to the outlines is by far the dearest part, so it is
 * done once per camera frame on a small texture instead of on every screen pixel.
 */
const MASK_VERTEX = `#version 300 es
in vec2 aCorner;
uniform vec4 uRect;    // quad in stage pixels: x, y, w, h
uniform vec4 uArea;    // area covered by the masks: x, y, w, h
out vec2 vPos;
void main() {
  vPos = uRect.xy + aCorner * uRect.zw;
  gl_Position = vec4((vPos - uArea.xy) / uArea.zw * 2.0 - 1.0, 0.0, 1.0);
}`;

/** One on screen, two being analysed and one just analysed. */
const FRAMES = 4;

const OUTLINE_POINTS = 36;

/**
 * Signed distance to a polygon (Inigo Quilez). Each outline needs a function of
 * its own: when both are passed as arguments to a shared one, Adreno 618 phones
 * return the wrong distance.
 */
const distanceTo = (name: string, points: string) => `
float ${name}(vec2 p) {
  float d = 1e9;
  float s = 1.0;
  vec2 previous = ${points}[POINTS - 1];
  for (int i = 0; i < POINTS; i++) {
    vec2 point = ${points}[i];
    vec2 e = previous - point;
    vec2 w = p - point;
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= point.y, p.y < previous.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
    previous = point;
  }
  return s * sqrt(d);
}`;

const MASK_FRAGMENT = `#version 300 es
precision highp float;
const int POINTS = ${OUTLINE_POINTS};
in vec2 vPos;
uniform vec2 uShape[POINTS];
uniform vec2 uOval[POINTS];
uniform bool uInside;  // keep it within the face
uniform vec2 uEdge;    // solid margin, soft edge, in pixels
uniform float uUnit;
uniform vec4 uChannel;
out vec4 color;

${distanceTo('shapeDistance', 'uShape')}
${distanceTo('ovalDistance', 'uOval')}

void main() {
  float mask = 1.0 - smoothstep(uEdge.x, uEdge.x + uEdge.y, shapeDistance(vPos));
  // Never paint skin over the hair or the background next to the temples.
  if (uInside) mask *= 1.0 - smoothstep(-0.03 * uUnit, 0.04 * uUnit, ovalDistance(vPos));
  color = uChannel * mask;
}`;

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
in vec2 vSrc;
in vec2 vDst;
uniform int uMode;     // 0 camera, 1 wipe to skin, 2 cut-out
uniform sampler2D uCamera;
uniform sampler2D uSkin;
uniform sampler2D uMasks;
uniform vec4 uView;    // camera picture on the stage: x, y, w, h
uniform vec4 uRoi;     // area covered by the skin texture: x, y, w, h
uniform vec4 uArea;    // area covered by the masks: x, y, w, h
uniform vec4 uChannel;
uniform float uAlpha;
uniform float uSeed;
out vec4 color;

vec3 camera(vec2 p) {
  vec2 uv = (p - uView.xy) / uView.zw;
  return texture(uCamera, vec2(1.0 - uv.x, uv.y)).rgb;
}
vec3 skin(vec2 p) { return texture(uSkin, (p - uRoi.xy) / uRoi.zw).rgb; }
vec4 masks(vec2 p) { return texture(uMasks, (p - uArea.xy) / uArea.zw); }

float grain(vec2 p) {
  return fract(sin(dot(floor(p), vec2(12.9898, 78.233)) + uSeed) * 43758.5453) - 0.5;
}

void main() {
  if (uMode == 0) {
    color = vec4(camera(vSrc), 1.0);
    return;
  }
  float mask = dot(masks(vSrc), uChannel) * uAlpha;
  vec3 c;
  if (uMode == 1) {
    c = skin(vSrc) + grain(vDst) * 0.022;
  } else {
    // Over the face, swap the skin tone around the piece for the one underneath,
    // so it blends in instead of looking like a sticker.
    c = camera(vSrc) + (skin(vDst) - skin(vSrc)) * masks(vDst).g;
  }
  color = vec4(clamp(c, 0.0, 1.0) * mask, mask);
}`;

const MASK_SIZE = 128;
/** What each channel of the mask texture holds. Neighbouring cut-outs never share one. */
const WIPE = [1, 0, 0, 0];
const ON_FACE = [0, 1, 0, 0];
const CUT: Record<PieceId, number[]> = {
  browR: [0, 0, 1, 0],
  browL: [0, 0, 1, 0],
  nose: [0, 0, 1, 0],
  eyeR: [0, 0, 0, 1],
  eyeL: [0, 0, 0, 1],
  mouth: [0, 0, 0, 1],
};

export interface DrawnPiece {
  id: PieceId;
  /** Displacement from the piece's home, in face units. */
  offset: Vec;
  angle: number;
  alpha: number;
}

const EMPTY: Rect = [0, 0, 1, 1];

export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly maskProgram: Program;
  private readonly program: Program;
  /** Camera frames and when they were taken: one on screen, the rest waiting for their analysis. */
  private readonly frames: { texture: WebGLTexture; at: number }[];
  private shownAt = 0;
  private readonly skinTexture: WebGLTexture;
  private readonly maskTexture: WebGLTexture;
  private readonly maskTarget: WebGLFramebuffer;
  private roi: Rect = EMPTY;
  private area: Rect = EMPTY;
  private wiped: Rect = EMPTY;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;

    this.maskProgram = new Program(gl, MASK_VERTEX, MASK_FRAGMENT);
    this.program = new Program(gl, VERTEX, FRAGMENT);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(CORNER);
    gl.vertexAttribPointer(CORNER, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);

    this.frames = Array.from({ length: FRAMES }, () => ({ texture: texture(gl), at: -Infinity }));
    this.skinTexture = texture(gl);
    this.maskTexture = texture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, MASK_SIZE, MASK_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.maskTarget = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.maskTexture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.program.use();
    gl.uniform1i(this.program.at('uCamera'), 0);
    gl.uniform1i(this.program.at('uSkin'), 1);
    gl.uniform1i(this.program.at('uMasks'), 2);
  }

  /** Keep the camera frame taken at `at` aside until `show` puts it on screen. */
  load(video: HTMLVideoElement, at: number) {
    const { gl } = this;
    // The oldest one is either off screen already or overtaken.
    const oldest = this.frames
      .filter((f) => f.at !== this.shownAt)
      .reduce((a, b) => (b.at < a.at ? b : a));
    oldest.at = at;
    this.bind(0, oldest.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
  }

  /** Switch to the frame taken at `at` and the face found in it. Without `skin`, keep the last. */
  show(at: number, face: Face | null, skin: Skin | null) {
    this.shownAt = at;
    if (!face) return;
    if (skin) {
      const { gl } = this;
      const S = SKIN_SIZE;
      this.bind(1, this.skinTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, skin);
    }
    // An older skin stretches to follow the face.
    this.roi = skinArea(face);
    this.drawMasks(face);
  }

  private drawMasks(face: Face) {
    const { gl, maskProgram: program } = this;
    const { unit } = face.frame;
    // A little air all around, because the borders are what lies beyond them too.
    this.area = around(face.points, unit * 0.15);

    // Unbind the texture that is about to be written.
    this.bind(2, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskTarget);
    gl.viewport(0, 0, MASK_SIZE, MASK_SIZE);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // Overlapping masks add up without going over 1, each channel on its own.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);

    program.use();
    gl.uniform4fv(program.at('uArea'), this.area);
    gl.uniform2fv(program.at('uOval'), flatten(face.points, FACE_OVAL));
    gl.uniform1f(program.at('uUnit'), unit);

    this.mask(face, FACE_OVAL, { expand: -0.12, feather: 0.14 }, ON_FACE);
    for (const id of PIECES) this.mask(face, SHAPES[id].outline, SHAPES[id].cut, CUT[id]);
    gl.uniform1i(program.at('uInside'), 1);
    const wiped = PIECES.map((id) => {
      const { outline, erase } = SHAPES[id];
      return this.mask(face, erase.outline ?? outline, erase, WIPE);
    });
    gl.uniform1i(program.at('uInside'), 0);
    this.wiped = around(
      wiped.flatMap(([x, y, w, h]) => [
        { x, y },
        { x: x + w, y: y + h },
      ]),
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private mask(face: Face, outline: number[], edge: Edge, channel: number[]): Rect {
    const { gl, maskProgram: program } = this;
    const { unit } = face.frame;
    const rect = patchOf(face, outline, edge);
    gl.uniform4fv(program.at('uRect'), rect);
    gl.uniform2fv(program.at('uShape'), flatten(face.points, outline));
    gl.uniform2f(program.at('uEdge'), edge.expand * unit, edge.feather * unit);
    gl.uniform4fv(program.at('uChannel'), channel);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return rect;
  }

  /** `wipe` goes from 0 (untouched face) to 1 (blank face). */
  draw(view: View, face: Face | null, wipe: number, pieces: DrawnPiece[]) {
    const { gl, canvas, program } = this;
    const width = Math.round(view.stageW * pixelRatio());
    const height = Math.round(view.stageH * pixelRatio());
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.bind(0, (this.frames.find((f) => f.at === this.shownAt) ?? this.frames[0]).texture);
    this.bind(1, this.skinTexture);
    this.bind(2, this.maskTexture);
    program.use();
    gl.uniform2f(program.at('uStage'), view.stageW, view.stageH);
    gl.uniform4f(program.at('uView'), view.x, view.y, view.w, view.h);

    this.quad(0, [0, 0, view.stageW, view.stageH], WIPE, 1);
    if (!face || wipe <= 0) return;

    gl.uniform4fv(program.at('uRoi'), this.roi);
    gl.uniform4fv(program.at('uArea'), this.area);
    gl.uniform1f(program.at('uSeed'), Math.random() * 100);
    this.quad(1, this.wiped, WIPE, wipe);
    for (const piece of pieces) {
      if (piece.alpha <= 0) continue;
      const { outline, cut } = SHAPES[piece.id];
      const move = pieceMatrix(face, piece);
      this.quad(2, patchOf(face, outline, cut), CUT[piece.id], piece.alpha, move);
    }
  }

  private quad(mode: number, rect: Rect, channel: number[], alpha: number, move = IDENTITY) {
    const { gl, program } = this;
    gl.uniform1i(program.at('uMode'), mode);
    gl.uniform4fv(program.at('uRect'), rect);
    gl.uniform4fv(program.at('uChannel'), channel);
    gl.uniform1f(program.at('uAlpha'), alpha);
    gl.uniformMatrix3fv(program.at('uMove'), false, move);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private bind(unit: number, texture: WebGLTexture | null) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
  }
}

interface Edge {
  expand: number;
  feather: number;
}

/** The area taken by an outline and its margins. */
function patchOf(face: Face, outline: number[], { expand, feather }: Edge): Rect {
  const margin = Math.max(0, expand + feather) * face.frame.unit;
  return around(
    outline.map((i) => face.points[i]),
    margin,
  );
}

function around(points: Vec[], margin = 0): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs) - margin;
  const y = Math.min(...ys) - margin;
  return [x, y, Math.max(...xs) + margin - x, Math.max(...ys) + margin - y];
}

const IDENTITY = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

/** Rotate around the piece's home, then move it by its offset. */
function pieceMatrix(face: Face, piece: DrawnPiece): Float32Array<ArrayBuffer> {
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

/** Shorter outlines repeat their last point, which adds nothing to the shape. */
function flatten(points: Vec[], indices: readonly number[]): Float32Array {
  const out = new Float32Array(OUTLINE_POINTS * 2);
  for (let i = 0; i < OUTLINE_POINTS; i++) {
    const { x, y } = points[indices[Math.min(i, indices.length - 1)]];
    out[i * 2] = x;
    out[i * 2 + 1] = y;
  }
  return out;
}

/** Every program reads the quad's corners from the same place. */
const CORNER = 0;

class Program {
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly program: WebGLProgram;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    vertex: string,
    fragment: string,
  ) {
    this.program = link(gl, vertex, fragment);
  }

  use() {
    this.gl.useProgram(this.program);
  }

  at(name: string) {
    if (!this.uniforms.has(name)) {
      this.uniforms.set(name, this.gl.getUniformLocation(this.program, name));
    }
    return this.uniforms.get(name)!;
  }
}

function texture(gl: WebGL2RenderingContext): WebGLTexture {
  const t = gl.createTexture()!;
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
  gl.bindAttribLocation(program, CORNER, 'aCorner');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'Program failed to link');
  }
  return program;
}
