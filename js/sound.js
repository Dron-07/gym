// sound.js — avisos cortos de los ejercicios por tiempo, generados al vuelo (sin archivos).
// Se mezclan con la música y respetan el modo silencio del iPhone.

let context = null;

/** Notas de cada aviso: [frecuencia en Hz, inicio y duración en segundos]. */
const CUES = {
  count: [[660, 0, 0.07]],
  work: [[990, 0, 0.24]],
  rest: [[520, 0, 0.24]],
  done: [[784, 0, 0.14], [988, 0.15, 0.14], [1318, 0.3, 0.32]],
};
const VOLUME = 0.35;

/** Prepara el sonido. Hay que llamarla dentro de un toque: si no, Safari no deja sonar nada. */
export function unlockSound() {
  try {
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) return;
    if (!context) {
      // 'ambient' no corta lo que ya esté sonando.
      if (navigator.audioSession) navigator.audioSession.type = 'ambient';
      context = new Context();
    }
    if (context.state !== 'running') context.resume().catch(() => {});
  } catch {
    /* sin sonido: el cronómetro funciona igual */
  }
}

/** Suena un aviso: 'count' | 'work' | 'rest' | 'done'. */
export function playCue(kind) {
  if (context?.state !== 'running') return;
  for (const [frequency, start, length] of CUES[kind]) {
    const at = context.currentTime + start;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    // Entrada y salida suaves para que no chasquee.
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(VOLUME, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + length + 0.02);
  }
}

/** Deja el sonido en reposo al salir del cronómetro. */
export function restSound() {
  context?.suspend().catch(() => {});
}
