import type { LevelName } from '../game/levels';
import type { Grade } from '../game/scoring';
import type { CameraProblem } from '../face/tracker';

const en = {
  tagline: 'Your face goes blank and its features fall from above. Blink to stick each one in place.',
  play: 'Play',
  freePlay: 'Free play',
  privacy: 'Uses your front camera. Images stay on this device.',
  best: 'Best: {score}',
  loading: 'Waking up the camera…',
  loadingHint: 'The first time takes a few seconds.',
  retry: 'Try again',
  menu: 'Menu',
  frameNoFace: 'Show your face',
  frameCloser: 'Come closer',
  frameFarther: 'Move back a little',
  frameCenter: 'Center your face',
  frameHold: 'Hold still…',
  frameReady: 'Blink to start',
  frameReadyHint: 'You can also tap the screen or press space',
  level: 'Level {n}',
  score: 'Score',
  streak: 'Streak ×{n}',
  extraLife: 'Extra life!',
  paused: 'Paused',
  resume: 'Resume',
  lost: 'Where did you go?',
  lostHint: 'The game goes on when your face is back.',
  likeness: 'alike',
  nextLevel: 'Next level',
  again: 'Play again',
  anotherFace: 'Another face',
  savePhoto: 'Save photo',
  sharePhoto: 'Share photo',
  gameOver: 'Game over',
  gameOverStats: '{score} points, level {level}',
  newBest: '{score} points, your best yet!',
  levelStats: '{score} points so far',
  mute: 'Mute',
  unmute: 'Unmute',
  pause: 'Pause',
  livesLeft: '{n} lives left',
  levels: {
    warmup: ['Warm-up', 'Blink when the piece fits its outline'],
    noGuides: ['No cheat sheet', 'Same thing, without outlines'],
    sway: ['Pendulum', 'Pieces swing from side to side'],
    loose: ['On the loose', 'They no longer follow you: move your head under them'],
    spin: ['Merry-go-round', 'They spin: blink when they are upright'],
    rise: ['Upside down', 'Now they come from below'],
    ghost: ['Now you see it', 'They vanish before they arrive'],
    chaos: ['Pure cubism', 'Two tricks at once, and faster'],
    free: ['Free play', 'No score, just silly faces'],
  } satisfies Record<LevelName, [string, string]>,
  grades: {
    perfect: 'Nailed it!',
    great: 'Great!',
    fine: 'So close',
    bad: 'Oops…',
    awful: 'Disaster!',
    missed: 'You dropped it!',
  } satisfies Record<Grade, string>,
  /** From the best likeness to the worst. */
  verdicts: [
    'Your own twin',
    'Your mother would know you',
    'Passport photo material',
    'A distant cousin',
    'A Picasso',
    'Modern art',
  ],
  problems: {
    insecure: ['The camera needs HTTPS', 'Open the game on localhost or through an https:// address.'],
    denied: ['No camera permission', 'Allow the camera for this page in the browser and try again.'],
    missing: ['No camera found', 'Connect one and try again.'],
    busy: ['The camera did not start', 'Another app may be using it. Close it and try again.'],
    model: ['The face detector did not load', 'Check your connection and try again.'],
  } satisfies Record<CameraProblem, [string, string]>,
};

const es: typeof en = {
  tagline: 'Tu cara se queda en blanco y las piezas caen del cielo. Parpadea para pegar cada una en su sitio.',
  play: 'Jugar',
  freePlay: 'Modo libre',
  privacy: 'Usa tu cámara frontal. Las imágenes no salen de este dispositivo.',
  best: 'Récord: {score}',
  loading: 'Despertando la cámara…',
  loadingHint: 'La primera vez tarda unos segundos.',
  retry: 'Reintentar',
  menu: 'Menú',
  frameNoFace: 'Enséñame la cara',
  frameCloser: 'Acércate',
  frameFarther: 'Aléjate un poco',
  frameCenter: 'Centra la cara',
  frameHold: 'Quieto ahí…',
  frameReady: 'Parpadea para empezar',
  frameReadyHint: 'También puedes tocar la pantalla o pulsar espacio',
  level: 'Nivel {n}',
  score: 'Puntos',
  streak: 'Racha ×{n}',
  extraLife: '¡Vida extra!',
  paused: 'En pausa',
  resume: 'Seguir',
  lost: '¿Dónde te has metido?',
  lostHint: 'El juego sigue en cuanto vuelva tu cara.',
  likeness: 'de parecido',
  nextLevel: 'Siguiente nivel',
  again: 'Otra partida',
  anotherFace: 'Otra cara',
  savePhoto: 'Guardar foto',
  sharePhoto: 'Compartir foto',
  gameOver: 'Fin de la partida',
  gameOverStats: '{score} puntos, nivel {level}',
  newBest: '{score} puntos, ¡nuevo récord!',
  levelStats: 'Llevas {score} puntos',
  mute: 'Quitar sonido',
  unmute: 'Poner sonido',
  pause: 'Pausa',
  livesLeft: 'Te quedan {n} vidas',
  levels: {
    warmup: ['Calentamiento', 'Parpadea cuando la pieza encaje en su silueta'],
    noGuides: ['Sin chuleta', 'Lo mismo, pero sin siluetas'],
    sway: ['Péndulo', 'Las piezas se balancean'],
    loose: ['Piezas sueltas', 'Ya no te siguen: ponte tú debajo'],
    spin: ['Tiovivo', 'Giran: parpadea cuando estén derechas'],
    rise: ['Al revés', 'Ahora vienen desde abajo'],
    ghost: ['Visto y no visto', 'Desaparecen antes de llegar'],
    chaos: ['Cubismo puro', 'Dos trampas a la vez, y más rápido'],
    free: ['Modo libre', 'Sin puntos, solo caras raras'],
  },
  grades: {
    perfect: '¡Clavado!',
    great: '¡Muy bien!',
    fine: 'Casi, casi',
    bad: 'Uy…',
    awful: '¡Desastre!',
    missed: '¡Se te cayó!',
  },
  verdicts: [
    'Tu doble exacto',
    'Tu madre te reconocería',
    'Foto del DNI',
    'Un primo lejano',
    'Un Picasso',
    'Arte contemporáneo',
  ],
  problems: {
    insecure: ['La cámara necesita HTTPS', 'Abre el juego en localhost o con una dirección https://.'],
    denied: ['Sin permiso para la cámara', 'Permite la cámara para esta página en el navegador y reinténtalo.'],
    missing: ['No encuentro ninguna cámara', 'Conecta una y reinténtalo.'],
    busy: ['La cámara no arranca', 'Puede que la esté usando otra aplicación. Ciérrala y reinténtalo.'],
    model: ['No se ha cargado el detector de caras', 'Revisa la conexión y reinténtalo.'],
  },
};

const spanish = navigator.language.toLowerCase().startsWith('es');
export const text = spanish ? es : en;

type PlainKey = { [K in keyof typeof en]: (typeof en)[K] extends string ? K : never }[keyof typeof en];

export function t(key: PlainKey, values: Record<string, string | number> = {}): string {
  return text[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name]));
}

export const formatNumber = (n: number) => n.toLocaleString(spanish ? 'es-ES' : 'en-US');

export function verdict(likeness: number): string {
  const steps = [92, 78, 60, 40, 20];
  const i = steps.findIndex((s) => likeness >= s);
  return text.verdicts[i < 0 ? steps.length : i];
}

/** Fill the static texts of the page. */
export function translatePage() {
  document.documentElement.lang = spanish ? 'es' : 'en';
  for (const el of document.querySelectorAll<HTMLElement>('[data-t]')) {
    el.textContent = t(el.dataset.t as PlainKey);
  }
}
