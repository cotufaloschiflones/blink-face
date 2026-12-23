import '@fontsource/dela-gothic-one/latin-400.css';
import '@fontsource/zen-maru-gothic/latin-500.css';
import '@fontsource/zen-maru-gothic/latin-700.css';
import './style.css';
import { BlinkDetector, type Blink } from './face/blink';
import { isHandheld } from './device';
import type { Face } from './face/face';
import type { Vec } from './face/frame';
import type { PieceId } from './face/pieces';
import { Tracker, TrackerError, type CameraProblem } from './face/tracker';
import { coverView, type View } from './face/view';
import { FREE_PLAY, getLevel, type Level } from './game/levels';
import { positionOf, Round, type RoundEvent, type Surroundings } from './game/round';
import { MAX_LIVES, Session, type Grade } from './game/scoring';
import { Renderer, type DrawnPiece } from './render/renderer';
import { animateHero } from './ui/hero';
import { formatNumber, t, text, translatePage, verdict } from './ui/i18n';
import { Overlay } from './ui/overlay';
import { canShare, exportPhoto, makePhoto } from './ui/photo';
import { Sound } from './ui/sound';

type Screen = 'menu' | 'loading' | 'error' | 'framing' | 'play' | 'result';

/** Typical delay between a real blink and its camera frame reaching us. */
const CAMERA_DELAY_MS = 50;
const WIPE_SECONDS = 0.7;
const BANNER_SECONDS = 2.4;
/** Longest step the game takes at once. */
const MAX_STEP_SECONDS = 0.1;
/** Skips every other refresh of a 120 Hz phone, which costs battery and heat for little gain. */
const MIN_REFRESH_MS = isHandheld ? 10 : 0;
const FACE_LOST_MS = 350;
/** Seconds before the result at which the photo is taken, once the eyes are fully open. */
const PHOTO_AT = 0.6;
const FRAMING_HOLD_MS = 900;
const BEST_KEY = 'blink-face:best';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;

const ui = {
  stage: $('stage'),
  pops: $('pops'),
  flash: $('flash'),
  framing: document.querySelector<HTMLElement>('.framing')!,
  hud: document.querySelector<HTMLElement>('.hud')!,
  banner: $('banner'),
  lost: $('lost'),
  tray: $('tray'),
  lives: $('lives'),
  pauseDialog: $<HTMLDialogElement>('pause-dialog'),
  photo: $<HTMLCanvasElement>('photo'),
};

const tracker = new Tracker();
const blinks = new BlinkDetector();
const sound = new Sound();
const overlay = new Overlay($<HTMLCanvasElement>('overlay'));
const hero = animateHero($<SVGSVGElement>('hero'));
let renderer: Renderer | null = null;

let screen: Screen = 'menu';
let view: View | null = null;
let face: Face | null = null;
let faceSeenAt = 0;
let framedSince: number | null = null;
let mode: 'challenge' | 'free' = 'challenge';
let session = new Session();
let round: Round | null = null;
/** Seconds before the round starts, while its banner is on screen. */
let countdown = 0;
/** Seconds until the result card shows, once the round is over. */
let ending: number | null = null;
let photoPending = false;
let wipe = 0;

/* ---------- Screens ---------- */

function show(next: Screen) {
  screen = next;
  document.body.dataset.screen = next;
  if (next === 'menu') hero.start();
  else hero.stop();
  if (next !== 'play') sound.slide(null, false);
}

async function openCamera(chosen: typeof mode) {
  mode = chosen;
  sound.unlock();
  show('loading');
  try {
    renderer ??= new Renderer($<HTMLCanvasElement>('camera'));
    await tracker.start();
  } catch (e) {
    console.error(e);
    tracker.stop();
    showProblem(e instanceof TrackerError ? e.problem : 'model');
    return;
  }
  // The player may have gone back to the menu while the camera was starting.
  if (document.body.dataset.screen !== 'loading') return tracker.stop();
  startFraming();
}

function showProblem(problem: CameraProblem) {
  const [title, hint] = text.problems[problem];
  $('error-title').textContent = title;
  $('error-hint').textContent = hint;
  show('error');
}

function startFraming() {
  blinks.reset();
  framedSince = null;
  round = null;
  wipe = 0;
  show('framing');
}

function goToMenu() {
  if (ui.pauseDialog.open) ui.pauseDialog.close();
  tracker.stop();
  face = null;
  round = null;
  view = null;
  ui.lost.hidden = true;
  showBest();
  show('menu');
}

/* ---------- Game flow ---------- */

function startGame() {
  session = new Session();
  sound.start();
  startRound();
}

function startRound() {
  const level = mode === 'free' ? FREE_PLAY : getLevel(session.level);
  round = new Round(level);
  countdown = BANNER_SECONDS;
  ending = null;
  ui.hud.classList.toggle('free', mode === 'free');
  $('level-name').textContent =
    mode === 'free'
      ? t('freePlay')
      : `${t('level', { n: level.number })} · ${text.levels[level.name][0]}`;
  drawTray();
  drawScore();
  showBanner(level);
  show('play');
}

function showBanner(level: Level) {
  const [title, hint] = text.levels[level.name];
  $('banner-level').textContent = level.number ? t('level', { n: level.number }) : '';
  $('banner-title').textContent = title;
  $('banner-hint').textContent = hint;
  ui.banner.style.setProperty('--time', `${BANNER_SECONDS}s`);
  ui.banner.classList.remove('show');
  void ui.banner.offsetWidth; // Restart the animation.
  ui.banner.classList.add('show');
}

function handle(event: RoundEvent) {
  switch (event.type) {
    case 'spawned':
      trayItem(event.id).classList.add('now');
      break;
    case 'armed':
      sound.armed();
      break;
    case 'placed':
      land(event.id, event.precision, event.grade);
      break;
    case 'missed':
      land(event.id, 0, 'missed');
      break;
    case 'done':
      ending = 0.8;
      photoPending = true;
      break;
  }
}

function land(id: PieceId, precision: number, grade: Grade) {
  sound.slide(null, false);
  sound.grade(grade);
  const item = trayItem(id);
  item.classList.remove('now');
  item.dataset.grade = grade;

  const placed = round!.placed.find((p) => p.id === id);
  const at = placed
    ? positionOf({ frame: face!.frame, home: face!.homes[id] }, placed.offset)
    : { x: view!.stageW / 2, y: view!.stageH * 0.75 };
  if (grade === 'perfect') overlay.burst(at, 36);
  if (grade === 'great') overlay.burst(at, 12);

  if (mode === 'free') {
    if (grade === 'missed') popup(at, grade, text.grades[grade]);
    return;
  }
  const livesBefore = session.lives;
  const points = session.record(precision, grade);
  popup(at, grade, text.grades[grade], points ? `+${points}` : '');
  drawScore(session.lives < livesBefore);
  if (session.lives === 0) {
    ending = 1.4;
    photoPending = true;
  }
}

function finishRound() {
  const finished = round!;
  const over = mode === 'challenge' && session.lives === 0;
  const { likeness } = finished;
  $('likeness').textContent = `${likeness} %`;
  $('verdict').textContent = verdict(likeness);

  const next = $('next');
  const stats = $('result-stats');
  if (mode === 'free') {
    $('result-kicker').textContent = t('freePlay');
    stats.textContent = '';
    next.textContent = t('anotherFace');
  } else if (over) {
    const record = saveBest(session.score);
    $('result-kicker').textContent = t('gameOver');
    stats.textContent = t(record ? 'newBest' : 'gameOverStats', {
      score: formatNumber(session.score),
      level: session.level,
    });
    next.textContent = t('again');
  } else {
    $('result-kicker').textContent = `${t('level', { n: session.level })} · ${text.levels[finished.level.name][0]}`;
    const extraLife = session.finishLevel(likeness);
    const points = t('levelStats', { score: formatNumber(session.score) });
    stats.textContent = extraLife ? `${points}. ${t('extraLife')}` : points;
    next.textContent = t('nextLevel');
  }
  show('result');
  next.focus({ preventScroll: true });
}

function continueGame() {
  if (mode === 'challenge' && session.lives === 0) startGame();
  else startRound();
}

function takePhoto() {
  if (!face || !view || !renderer || !round) return;
  const { likeness } = round;
  const photo = makePhoto(renderer.canvas, view, face.frame, {
    title: verdict(likeness),
    detail: `${likeness} % ${t('likeness')} · Blink Face`,
  });
  ui.photo.getContext('2d')!.drawImage(photo, 0, 0);
  sound.shutter();
  ui.flash.animate([{ opacity: 0.9 }, { opacity: 0 }], { duration: 450, easing: 'ease-out' });
}

/** The player's blink, or its tap/space stand-in, and when it began (ms). */
function act(began: number) {
  if (paused()) return;
  if (screen === 'framing' && ui.framing.classList.contains('ready')) startGame();
  else if (screen === 'play' && round && face && countdown <= 0 && ending === null) {
    const event = round.drop(began);
    if (event) handle(event);
  }
}

const paused = () => ui.pauseDialog.open;
const watching = () => screen === 'framing' || screen === 'play' || screen === 'result';

function pause() {
  if (screen !== 'play' || paused()) return;
  sound.slide(null, false);
  ui.pauseDialog.showModal();
}

/* ---------- Frame loop ---------- */

let last = performance.now();
let lastRefresh = 0;
function tick(refresh: number) {
  requestAnimationFrame(tick);
  if (refresh - lastRefresh < MIN_REFRESH_MS) return;
  lastRefresh = refresh;
  const now = performance.now();
  // After a hiccup, slow the game down instead of letting pieces jump.
  const dt = Math.min((now - last) / 1000, MAX_STEP_SECONDS);
  last = now;
  if (!renderer || !tracker.running || !watching()) return;

  const blink = readFace(now);
  analyseNext();
  if (!view) return;

  if (screen === 'framing') updateFraming(now);
  if (screen === 'play' && !paused()) updatePlay(dt, now);
  // After moving the piece to where the new camera frame shows it.
  if (blink) act(blink.onset - CAMERA_DELAY_MS);
  if (screen !== 'framing') wipe = Math.min(1, wipe + dt / WIPE_SECONDS);

  renderer.draw(view, face, wipe, visiblePieces());
  if (photoPending && face && !blinks.closed && (ending ?? 0) <= PHOTO_AT) {
    photoPending = false;
    takePhoto();
  }
  const guide = screen === 'play' && round?.level.guides ? (round.falling?.id ?? null) : null;
  overlay.draw(view, dt, face, guide, screen === 'framing');
}

/** Send the newest camera frame to be analysed, if its turn has come. */
function analyseNext() {
  if (!renderer || !watching() || !tracker.ready) return;
  const at = tracker.now;
  renderer.load(tracker.video, at);
  tracker.submit(currentView(), at);
}

function currentView(): View {
  const { clientWidth, clientHeight } = ui.stage;
  const { videoWidth, videoHeight } = tracker.video;
  return coverView(clientWidth, clientHeight, videoWidth, videoHeight);
}

/** What is on screen is always the last analysed frame, so patches never slip against it. */
function readFace(now: number): Blink | null {
  const analysis = tracker.take();
  if (!analysis) return null;
  view = analysis.view;
  face = analysis.face;
  renderer!.show(analysis.at, face, analysis.skin);
  if (!face) return null;
  faceSeenAt = now;
  return blinks.update(analysis.at, analysis.blinkLeft, analysis.blinkRight);
}

function updateFraming(now: number) {
  const problem = framingProblem();
  if (problem) framedSince = null;
  else framedSince ??= now;
  const ready = framedSince !== null && now - framedSince > FRAMING_HOLD_MS;
  ui.framing.classList.toggle('ready', ready);
  const title = t(problem ?? (ready ? 'frameReady' : 'frameHold'));
  const el = $('frame-title');
  if (el.textContent !== title) el.textContent = title;
}

/** Pieces need room to fall, so the face must be neither huge nor glued to the top. */
function framingProblem() {
  if (!face || !view) return 'frameNoFace';
  const top = face.points[10];
  const chin = face.points[152];
  const height = Math.hypot(chin.x - top.x, chin.y - top.y);
  const { origin, unit } = face.frame;
  if (height > view.stageH * 0.66 || unit > view.stageW * 0.62) return 'frameFarther';
  if (height < view.stageH * 0.2) return 'frameCloser';
  const centered =
    Math.abs(origin.x - view.stageW / 2) < view.stageW * 0.25 &&
    top.y > view.stageH * 0.08 &&
    chin.y < view.stageH * 0.97;
  return centered ? null : 'frameCenter';
}

function updatePlay(dt: number, now: number) {
  const lost = now - faceSeenAt > FACE_LOST_MS;
  if (ui.lost.hidden === lost) {
    ui.lost.hidden = !lost;
    if (lost) sound.slide(null, false);
  }
  // `lost` also covers a camera that stops sending frames, which leaves `face` stale.
  if (!round || !face || lost) return;

  if (ending !== null) {
    if ((ending -= dt) <= 0 && !photoPending) finishRound();
    return;
  }
  if (countdown > 0) {
    countdown -= dt;
    return;
  }
  round.update(dt, now, blinks.closed, surroundings).forEach(handle);
  const { falling } = round;
  if (falling) sound.slide(falling.progress, falling.direction === -1);
}

function surroundings(id: PieceId): Surroundings {
  const { frame, homes, points } = face!;
  const home = homes[id];
  const vertical = (y: number) => (y - home.y) / frame.unit;
  return {
    frame,
    home,
    screenTop: vertical(0),
    screenBottom: vertical(view!.stageH),
    forehead: vertical(points[10].y),
    chin: vertical(points[152].y),
    stageWidth: view!.stageW,
  };
}

function visiblePieces(): DrawnPiece[] {
  if (!round) return [];
  const pieces: DrawnPiece[] = round.placed.map((p) => ({ ...p, alpha: 1 }));
  const { falling } = round;
  if (falling && ending === null) {
    pieces.push({
      id: falling.id,
      offset: falling.offset,
      angle: falling.angle,
      alpha: falling.opacity,
    });
  }
  return pieces;
}

/* ---------- HUD ---------- */

const ICONS: Record<PieceId, { icon: string; mirror: boolean }> = {
  browL: { icon: 'p-brow', mirror: true },
  browR: { icon: 'p-brow', mirror: false },
  eyeL: { icon: 'p-eye', mirror: true },
  eyeR: { icon: 'p-eye', mirror: false },
  nose: { icon: 'p-nose', mirror: false },
  mouth: { icon: 'p-mouth', mirror: false },
};

function drawTray() {
  ui.tray.innerHTML = Object.entries(ICONS)
    .map(
      ([id, { icon, mirror }]) =>
        `<li data-id="${id}" class="${mirror ? 'mirror' : ''}"><svg><use href="#${icon}"/></svg></li>`,
    )
    .join('');
}

const trayItem = (id: PieceId) => ui.tray.querySelector<HTMLElement>(`[data-id="${id}"]`)!;

function drawScore(lostLife = false) {
  $('score').textContent = formatNumber(session.score);
  $('streak').textContent =
    mode === 'challenge' && session.combo > 1 ? t('streak', { n: session.combo }) : '';
  ui.lives.setAttribute('aria-label', t('livesLeft', { n: session.lives }));
  ui.lives.innerHTML = Array.from({ length: MAX_LIVES }, (_, i) => {
    const state = i < session.lives ? '' : lostLife && i === session.lives ? 'gone hit' : 'gone';
    return `<svg class="${state}"><use href="#i-life"/></svg>`;
  }).join('');
}

function popup(at: Vec, grade: Grade, title: string, detail = '') {
  const el = document.createElement('p');
  el.className = 'pop';
  el.dataset.grade = grade;
  el.textContent = title;
  if (detail) {
    const small = document.createElement('small');
    small.textContent = detail;
    el.append(small);
  }
  ui.pops.append(el);
  // Beside the piece rather than over it, and always inside the screen.
  const half = el.offsetWidth / 2 + 16;
  const { stageW, stageH } = view!;
  const unit = face?.frame.unit ?? 100;
  el.style.left = `${Math.min(Math.max(at.x, half), Math.max(half, stageW - half))}px`;
  el.style.top = `${Math.min(Math.max(at.y - unit * 0.55, 120), stageH - 140)}px`;
  el.addEventListener('animationend', () => el.remove());
}

function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(score: number): boolean {
  if (score <= readBest()) return false;
  try {
    localStorage.setItem(BEST_KEY, String(score));
  } catch {
    // Private windows may refuse storage; the record just will not be kept.
  }
  return true;
}

function showBest() {
  const best = readBest();
  $('best').textContent = best ? t('best', { score: formatNumber(best) }) : '';
}

function drawMute() {
  const button = $('mute');
  button.setAttribute('aria-label', t(sound.muted ? 'unmute' : 'mute'));
  button.querySelector('use')!.setAttribute('href', sound.muted ? '#i-muted' : '#i-sound');
}

/* ---------- Wiring ---------- */

translatePage();
showBest();
drawMute();
$('pause').setAttribute('aria-label', t('pause'));
$('save').textContent = t(canShare ? 'sharePhoto' : 'savePhoto');

tracker.onready = analyseNext;
$('play').addEventListener('click', () => openCamera('challenge'));
$('free').addEventListener('click', () => openCamera('free'));
$('retry').addEventListener('click', () => openCamera(mode));
$('error-menu').addEventListener('click', goToMenu);
$('result-menu').addEventListener('click', goToMenu);
$('pause-menu').addEventListener('click', goToMenu);
$('pause').addEventListener('click', pause);
$('resume').addEventListener('click', () => ui.pauseDialog.close());
// The dialog hands the focus back to the pause button; the space bar belongs to the game.
ui.pauseDialog.addEventListener('close', () => $('pause').blur());
$('next').addEventListener('click', continueGame);
$('save').addEventListener('click', () => exportPhoto(ui.photo));
$('mute').addEventListener('click', () => {
  sound.toggle();
  drawMute();
  // Give the space bar back to the game.
  $('mute').blur();
});
ui.stage.addEventListener('pointerdown', (e) => {
  if (!(e.target as Element).closest('button, .card')) act(performance.now());
});
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || (e.target as Element).closest('button')) return;
  e.preventDefault();
  act(performance.now());
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

show('menu');
requestAnimationFrame(tick);
