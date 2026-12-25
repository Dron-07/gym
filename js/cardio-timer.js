// cardio-timer.js — cronómetro del cardio opcional. No usa el DOM.
// El tiempo se calcula siempre a partir de la hora, nunca contando tics.

import { isISODate, clamp } from './util.js';

const RUN_KEY = 'gymlog:cardio-run';
const MINUTE_MS = 60000;
const STALE_MS = 6 * 60 * MINUTE_MS;

/** Objetivo de la sesión en milisegundos. */
const targetOf = (run) => run.minutes * MINUTE_MS;

const isText = (value) => typeof value === 'string' && value !== '';

/** Comprueba todos los campos de una sesión guardada. */
function isValidRun(run) {
  if (!run || typeof run !== 'object') return false;
  if (!isISODate(run.date)) return false;
  if (!isText(run.routineId) || !isText(run.type)) return false;
  if (!Number.isFinite(run.minutes) || run.minutes <= 0) return false;
  if (!Number.isFinite(run.elapsedMs) || run.elapsedMs < 0) return false;
  return run.startedAt === null || Number.isFinite(run.startedAt);
}

/** Una sesión de otro día solo sigue viva si está en marcha y es reciente. */
function isCurrent(run, today, now) {
  if (run.date === today) return true;
  return run.startedAt !== null && now - run.startedAt < STALE_MS;
}

/** Crea una sesión ya en marcha. */
export function createRun({ date, routineId, type, minutes, now = Date.now() }) {
  return { date, routineId, type, minutes, elapsedMs: 0, startedAt: now };
}

/** Milisegundos transcurridos, entre 0 y el objetivo. */
export function elapsedOf(run, now = Date.now()) {
  // Si el reloj retrocede, el tramo en marcha cuenta como 0.
  const segment = run.startedAt === null ? 0 : Math.max(0, now - run.startedAt);
  return clamp(run.elapsedMs + segment, 0, targetOf(run));
}

/** Milisegundos que faltan para el objetivo. */
export function remainingOf(run, now = Date.now()) {
  return targetOf(run) - elapsedOf(run, now);
}

/** Indica si se ha alcanzado el objetivo. */
export function isComplete(run, now = Date.now()) {
  return remainingOf(run, now) === 0;
}

/** Devuelve una sesión nueva en pausa. */
export function pauseRun(run, now = Date.now()) {
  if (run.startedAt === null) return { ...run };
  return { ...run, elapsedMs: elapsedOf(run, now), startedAt: null };
}

/** Devuelve una sesión nueva en marcha. */
export function resumeRun(run, now = Date.now()) {
  if (run.startedAt !== null) return { ...run };
  return { ...run, startedAt: now };
}

/** Recupera la sesión guardada; borra la que no sirva. */
export function loadRun(today, now = Date.now()) {
  let text;
  try {
    text = localStorage.getItem(RUN_KEY);
  } catch {
    return null;
  }
  if (text === null) return null;
  let run = null;
  try {
    run = JSON.parse(text);
  } catch {
    // Contenido corrupto: se borra más abajo.
  }
  if (!isValidRun(run) || !isCurrent(run, today, now)) {
    clearRun();
    return null;
  }
  const { date, routineId, type, minutes, elapsedMs, startedAt } = run;
  return { date, routineId, type, minutes, elapsedMs, startedAt };
}

/** Guarda la sesión en curso. Nunca lanza. */
export function saveRun(run) {
  try {
    localStorage.setItem(RUN_KEY, JSON.stringify(run));
  } catch {
    // Sin almacenamiento la sesión solo vive en memoria.
  }
}

/** Borra la sesión guardada. Nunca lanza. */
export function clearRun() {
  try {
    localStorage.removeItem(RUN_KEY);
  } catch {
    // Sin almacenamiento no hay nada que borrar.
  }
}

/** Formatea milisegundos como 'm:ss', con los segundos redondeados hacia arriba. */
export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}
