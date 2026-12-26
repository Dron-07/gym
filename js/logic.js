import { addDays, weekStartISO, isISODate, clamp, round2, uid, RANGES } from './util.js';
// (propuesta) Valores por defecto no confirmados por el usuario: cámbialos aquí.
export const CONFIG = { WEEKLY_GOAL_DEFAULT: 3, REP_CAP_DEFAULT: 10, STAGNATION_SESSIONS: 3, KG_STEPS: [1, 2, 2.5, 5, 10], KG_MAX: 999, REPS_MAX: 100, DEFAULT_KG: 0, DEFAULT_REPS: 8,
  CARDIO_MIN: 5,
  CARDIO_MAX: 120,
  CARDIO_STEP: 5,
  CARDIO_MINUTES_DEFAULT: 15,
  // Ejercicios por tiempo, en segundos.
  HOLD_MIN: 5,
  HOLD_MAX: 600,
  HOLD_STEP: 5,
  REST_MAX: 120,
  TIMED_DEFAULT: { seconds: 30, rest: 10, reps: 5 }
};
/** Con el mismo peso gana quien hace más repes o, en los ejercicios por tiempo, más segundos en total. */
const effort = (log) => log.reps * (log.seconds ?? 1);
const better = (a, b) => a.kg > b.kg || (a.kg === b.kg && effort(a) > effort(b));
const renumber = (s, r) => s.exercises.filter(e => e.routineId === r).sort((a, b) => a.order - b.order).forEach((e, i) => { e.order = i; });
const maxOrder = (s, r, except) => Math.max(-1, ...s.exercises.filter(e => e.routineId === r && e !== except).map(e => e.order));
const cap = n => Number.isFinite(n) ? clamp(Math.round(n), 1, 100) : CONFIG.REP_CAP_DEFAULT;
/** Busca una rutina. */
export const getRoutine = (s, id) => s.routines.find(r => r.id === id) ?? null;
/** Busca un ejercicio. */
export const getExercise = (s, id) => s.exercises.find(e => e.id === id) ?? null;
/** Rutina a la que pertenece un registro: la propia donde se hizo o, si no, la del ejercicio. */
export function logRoutineId(s, log) {
  if (log.routineId && getRoutine(s, log.routineId)) return log.routineId;
  return getExercise(s, log.exerciseId)?.routineId ?? null;
}
/** Ejercicios activos de una rutina propia, en su orden. */
const customExercises = (s, routine) => routine.exerciseIds.map((id) => getExercise(s, id)).filter((e) => e && !e.archived);
/** Lista ejercicios activos. */
export const routineExercises = (s, r) => getRoutine(s, r)?.custom ? customExercises(s, getRoutine(s, r)) : s.exercises.filter(e => e.routineId === r && !e.archived).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'es'));
/** Lista ejercicios archivados. */
export const archivedExercises = (s, r) => s.exercises.filter(e => e.routineId === r && e.archived).sort((a, b) => a.name.localeCompare(b.name, 'es'));
/** Lista registros. */
export const exerciseLogs = (s, id) => s.logs.filter(l => l.exerciseId === id).sort((a, b) => a.date.localeCompare(b.date));
/** Busca un registro diario. */
export const logOn = (s, id, d) => s.logs.find(l => l.exerciseId === id && l.date === d) ?? null;
/** Busca el registro anterior. */
export const lastLogBefore = (s, id, d) => exerciseLogs(s, id).filter(l => l.date < d).at(-1) ?? null;
/** Calcula valores iniciales. */
export function prefill(s, id, today) { const l = logOn(s, id, today); if (l) return { kg: l.kg, reps: l.reps, source: 'today' }; const p = lastLogBefore(s, id, today); return p ? { kg: p.kg, reps: p.reps, source: 'last' } : { kg: CONFIG.DEFAULT_KG, reps: getExercise(s, id)?.timed?.reps ?? CONFIG.DEFAULT_REPS, source: 'default' }; }
/** Calcula la racha semanal. */
export function streakInfo(s, today) { const goal = s.settings.weeklyGoal, dates = new Set(s.logs.filter(l => l.date <= today).map(l => l.date)), count = new Map(); for (const d of dates) { const w = weekStartISO(d); count.set(w, (count.get(w) ?? 0) + 1); } const thisWeek = weekStartISO(today), thisWeekDays = count.get(thisWeek) ?? 0, thisWeekMet = thisWeekDays >= goal; let weeks = 0, w = addDays(thisWeek, -7); while ((count.get(w) ?? 0) >= goal) { weeks++; w = addDays(w, -7); } if (thisWeekMet) weeks++; return { weeks, goal, thisWeekDays, thisWeekMet, weekDays: Array.from({ length: 7 }, (_, i) => dates.has(addDays(thisWeek, i))) }; }
/** Resume una rutina. */
export function routineStatus(s, r, today) {
  const active = routineExercises(s, r);
  const dates = s.logs.filter((l) => l.date <= today && logRoutineId(s, l) === r).map((l) => l.date).sort();
  // Un ejercicio compartido hecho hoy en otra rutina no empieza esta.
  const startedToday = dates.at(-1) === today;
  return {
    total: active.length,
    doneToday: startedToday ? active.filter((e) => logOn(s, e.id, today)).length : 0,
    lastDate: dates.at(-1) ?? null,
    doneYesterday: dates.includes(addDays(today, -1))
  };
}
/** Sugiere el siguiente peso. */
export function weightSuggestion(s, id, today) { const e = getExercise(s, id), l = lastLogBefore(s, id, today); return e && !e.timed && l && l.reps >= e.repCap ? { fromKg: l.kg, toKg: Math.min(CONFIG.KG_MAX, round2(l.kg + e.step)), reps: l.reps, cap: e.repCap } : null; }
/** Detecta estancamiento. */
export function isStagnant(s, id) { const logs = exerciseLogs(s, id), n = CONFIG.STAGNATION_SESSIONS; if (logs.length < n + 1) return false; const best = logs.slice(0, -n).reduce((b, l) => better(l, b) ? l : b); return !logs.slice(-n).some(l => better(l, best)); }
/**
 * Guarda o sustituye un registro. `routineId` solo se anota si es una rutina propia; al corregir se
 * conserva la original. En un ejercicio por tiempo no hay peso y se anota lo que duraba cada repe.
 */
export function saveLog(s, { exerciseId, date, kg, reps, seconds, routineId, now }) { const exercise = getExercise(s, exerciseId); if (!exercise) throw new Error('Ejercicio no encontrado.'); if (exercise.timed) kg = 0; if (!isISODate(date)) throw new Error('Fecha no válida.'); if (!Number.isFinite(kg) || !Number.isFinite(reps)) throw new Error('Valores no válidos.'); kg = round2(clamp(kg, 0, CONFIG.KG_MAX)); reps = clamp(Math.round(reps), 1, CONFIG.REPS_MAX); const savedAt = now ?? Date.now(), old = logOn(s, exerciseId, date), log = old ?? { exerciseId, date, ...(getRoutine(s, routineId)?.custom ? { routineId } : {}) }; Object.assign(log, { kg, reps, savedAt }); if (exercise.timed) log.seconds = holdSeconds(seconds ?? log.seconds ?? exercise.timed.seconds); else delete log.seconds; if (!old) s.logs.push(log); s.logs.sort((a, b) => a.date.localeCompare(b.date) || a.exerciseId.localeCompare(b.exerciseId)); return s; }
/** Elimina un registro. */
export function deleteLog(s, id, date) { s.logs = s.logs.filter(l => l.exerciseId !== id || l.date !== date); return s; }
/** Añade un ejercicio. */
export function addExercise(s, { name, routineId, step, repCap, timed }) { name = String(name ?? '').trim(); if (!name) throw new Error('Escribe un nombre.'); if (!getRoutine(s, routineId)) throw new Error('Rutina no válida.'); let id; do { id = uid('ex'); } while (getExercise(s, id)); const e = { id, name, routineId, order: maxOrder(s, routineId) + 1, step: CONFIG.KG_STEPS.includes(step) ? step : 2.5, repCap: cap(repCap), archived: false, note: '', ...(timed ? { timed: cleanTimed(timed) } : {}) }; s.exercises.push(e); getRoutine(s, routineId).exerciseIds?.push(id); return e; }
/** Actualiza un ejercicio. */
/** Guarda la nota fija de un ejercicio (máquina, agarre, ajustes…). */
export function setExerciseNote(s, id, text) {
  const e = getExercise(s, id);
  if (!e) throw new Error('Ejercicio no encontrado.');
  e.note = String(text ?? '').slice(0, 500);
  return s;
}

export function updateExercise(s, id, patch) { const e = getExercise(s, id); if (!e) throw new Error('Ejercicio no encontrado.'); const name = 'name' in patch ? String(patch.name ?? '').trim() : e.name; if (!name) throw new Error('Escribe un nombre.'); if ('routineId' in patch && !getRoutine(s, patch.routineId)) throw new Error('Rutina no válida.'); if (patch.timed && hasWeights(s, id)) throw new Error('Este ejercicio ya tiene pesos guardados.'); e.name = name; if ('step' in patch) e.step = CONFIG.KG_STEPS.includes(patch.step) ? patch.step : 2.5; if ('repCap' in patch) e.repCap = cap(patch.repCap); if ('timed' in patch) setTimed(s, e, patch.timed); if ('routineId' in patch && patch.routineId !== e.routineId) { const old = e.routineId; e.routineId = patch.routineId; e.order = maxOrder(s, e.routineId, e) + 1; renumber(s, old); renumber(s, e.routineId); } return s; }
/** Cambia el archivo de un ejercicio. */
/** Elimina un ejercicio y todo su historial. No se puede deshacer. */
export function deleteExercise(s, id) {
  const e = getExercise(s, id);
  if (!e) throw new Error('Ejercicio no encontrado.');
  s.exercises = s.exercises.filter((x) => x.id !== id);
  s.logs = s.logs.filter((l) => l.exerciseId !== id);
  for (const r of s.routines) if (r.custom) r.exerciseIds = r.exerciseIds.filter((x) => x !== id);
  renumber(s, e.routineId);
  return s;
}

export function setArchived(s, id, archived) { const e = getExercise(s, id); if (!e) throw new Error('Ejercicio no encontrado.'); const was = e.archived; e.archived = !!archived; if (was && !e.archived) e.order = maxOrder(s, e.routineId, e) + 1; renumber(s, e.routineId); return s; }
/** Reordena los ejercicios. */
export function reorderExercises(s, r, ids) { if (getRoutine(s, r)?.custom) return setRoutineExercises(s, r, ids, { reorder: true }); const active = routineExercises(s, r), map = new Map(active.map(e => [e.id, e])), ordered = []; for (const id of ids) if (map.has(id)) { ordered.push(map.get(id)); map.delete(id); } ordered.push(...active.filter(e => map.has(e.id))); ordered.push(...s.exercises.filter(e => e.routineId === r && e.archived).sort((a, b) => a.order - b.order)); ordered.forEach((e, i) => { e.order = i; }); return s; }
/** Cambia el objetivo semanal. */
export function setWeeklyGoal(s, n) { if (Number.isFinite(n)) s.settings.weeklyGoal = clamp(Math.round(n), 1, 7); return s; }
/** Cambia el rango de la gráfica. */
export function setChartRange(s, range) { if (RANGES.includes(range)) s.settings.chartRange = range; return s; }

// ---------------------------------------------------------------- Ejercicios por tiempo

const whole = (n, min, max, fallback) => (Number.isFinite(n) ? clamp(Math.round(n), min, max) : fallback);
const holdSeconds = (n) => whole(n, CONFIG.HOLD_MIN, CONFIG.HOLD_MAX, CONFIG.TIMED_DEFAULT.seconds);

/**
 * Ajustes válidos de un ejercicio por tiempo: `seconds` dura cada repe, `rest` hay para colocarse
 * antes de cada una y `reps` es el número de repes con el que se empieza.
 */
export function cleanTimed({ seconds, rest, reps } = {}) {
  const base = CONFIG.TIMED_DEFAULT;
  return {
    seconds: holdSeconds(seconds),
    rest: whole(rest, 0, CONFIG.REST_MAX, base.rest),
    reps: whole(reps, 1, CONFIG.REPS_MAX, base.reps)
  };
}

/** Indica si un ejercicio tiene algún peso apuntado (entonces no puede pasar a ser por tiempo). */
export const hasWeights = (s, id) => s.logs.some((l) => l.exerciseId === id && l.kg > 0);

function setTimed(s, exercise, timed) {
  if (timed) exercise.timed = cleanTimed(timed);
  else delete exercise.timed;
}

// ---------------------------------------------------------------- Rutinas propias

/** Colores para las rutinas propias (los de las tres fijas y el del cardio no se repiten). */
export const ROUTINE_COLORS = [
  { id: 'morado', name: 'Morado', color: 'var(--purple)' },
  { id: 'rosa', name: 'Rosa', color: 'var(--pink)' },
  { id: 'amarillo', name: 'Amarillo', color: 'var(--yellow)' },
  { id: 'azul', name: 'Azul', color: 'var(--blue)' },
  { id: 'marron', name: 'Marrón', color: 'var(--brown)' }
];
export const ROUTINE_NAME_MAX = 30;

/** Rutinas que existen para el usuario (sin las eliminadas, que solo conservan su historial). */
export const listRoutines = (s) => s.routines.filter((r) => !r.deleted);
/** Rutinas que salen en la pantalla principal. */
export const homeRoutines = (s) => listRoutines(s).filter((r) => r.visible);
/** Primer color que no usa ninguna rutina propia. */
export function nextRoutineColor(s) {
  const used = new Set(listRoutines(s).map((r) => r.color));
  return (ROUTINE_COLORS.find((c) => !used.has(c.color)) ?? ROUTINE_COLORS[0]).color;
}

function cleanRoutine({ name, color }) {
  const text = String(name ?? '').trim().slice(0, ROUTINE_NAME_MAX);
  if (!text) throw new Error('Escribe un nombre.');
  if (!ROUTINE_COLORS.some((c) => c.color === color)) throw new Error('Color no válido.');
  return { name: text, short: text, color };
}
function customRoutine(s, id) {
  const routine = getRoutine(s, id);
  if (!routine?.custom) throw new Error('Rutina no válida.');
  return routine;
}

/** Crea una rutina propia, vacía y fuera de la pantalla principal. */
export function addRoutine(s, { name, color = nextRoutineColor(s) }) {
  const values = cleanRoutine({ name, color });
  let id;
  do { id = uid('rt'); } while (getRoutine(s, id));
  const routine = { id, ...values, custom: true, visible: false, exerciseIds: [] };
  s.routines.push(routine);
  return routine;
}

/** Cambia el nombre y el color de una rutina propia. */
export function updateRoutine(s, id, { name, color }) {
  Object.assign(customRoutine(s, id), cleanRoutine({ name, color }));
  return s;
}

/** Muestra u oculta una rutina en la pantalla principal. */
export function setRoutineVisible(s, id, visible) {
  const routine = getRoutine(s, id);
  if (!routine) throw new Error('Rutina no válida.');
  routine.visible = !!visible;
  return s;
}

/**
 * Elige los ejercicios de una rutina propia. Conserva el orden de los que ya estaban y
 * añade los nuevos al final; con `reorder` manda el orden de `ids`.
 */
export function setRoutineExercises(s, id, ids, { reorder = false } = {}) {
  const routine = customRoutine(s, id);
  const chosen = new Set(ids.filter((x) => getExercise(s, x)));
  const before = routine.exerciseIds;
  // Los archivados no se ven al elegir: siguen dentro por si se recuperan.
  const hidden = before.filter((x) => !chosen.has(x) && getExercise(s, x)?.archived);
  const kept = reorder ? [] : before.filter((x) => chosen.has(x));
  routine.exerciseIds = [...new Set([...kept, ...chosen, ...hidden])];
  return s;
}

/**
 * Elimina una rutina propia. Los ejercicios y sus pesos no se tocan. Si tiene historial o
 * ejercicios creados en ella, queda marcada para que el calendario conserve nombre y color.
 */
export function deleteRoutine(s, id) {
  const routine = customRoutine(s, id);
  const needed = s.exercises.some((e) => e.routineId === id) || s.logs.some((l) => l.routineId === id);
  if (needed) Object.assign(routine, { deleted: true, visible: false, exerciseIds: [] });
  else s.routines = s.routines.filter((r) => r !== routine);
  return s;
}

// ---------------------------------------------------------------- Cardio opcional

/** Tipos de cardio disponibles, en orden de presentación. */
export const CARDIO_TYPES = [
  { id: 'caminar', name: 'Caminar', icon: 'cardio-walk' },
  { id: 'correr', name: 'Correr', icon: 'cardio-run' },
  { id: 'bici', name: 'Bici', icon: 'cardio-bike' },
  { id: 'eliptica', name: 'Elíptica', icon: 'cardio-elliptical' },
  { id: 'otro', name: 'Otro', icon: 'cardio-other' }
];

const isCardioType = (id) => CARDIO_TYPES.some((t) => t.id === id);

/** Busca un tipo de cardio; si no existe, devuelve Caminar. */
export function cardioType(id) {
  return CARDIO_TYPES.find((t) => t.id === id) ?? CARDIO_TYPES[0];
}

/** Busca el cardio de una fecha. */
export function cardioOn(s, date) {
  return s.cardio.find((c) => c.date === date) ?? null;
}

/** Guarda o sustituye el cardio de una fecha y devuelve el registro. */
export function saveCardio(s, { date, type, minutes, now = Date.now() }) {
  if (!isISODate(date)) throw new Error('Fecha no válida.');
  if (!isCardioType(type)) throw new Error('Tipo de cardio no válido.');
  if (!Number.isFinite(minutes)) throw new Error('Minutos no válidos.');
  const record = {
    date,
    type,
    minutes: clamp(Math.round(minutes), 1, CONFIG.CARDIO_MAX),
    savedAt: now
  };
  deleteCardio(s, date);
  s.cardio.push(record);
  s.cardio.sort((a, b) => a.date.localeCompare(b.date));
  return record;
}

/** Elimina el cardio de una fecha. */
export function deleteCardio(s, date) {
  s.cardio = s.cardio.filter((c) => c.date !== date);
  return s;
}

/** Cambia los ajustes de cardio, ignorando los valores no válidos. */
export function setCardioSettings(s, patch) {
  const { enabled, type, minutes } = patch ?? {};
  const settings = s.settings.cardio;
  if (typeof enabled === 'boolean') settings.enabled = enabled;
  if (isCardioType(type)) settings.type = type;
  if (Number.isFinite(minutes)) {
    settings.minutes = clamp(Math.round(minutes), CONFIG.CARDIO_MIN, CONFIG.CARDIO_MAX);
  }
  return s;
}

/** Racha de cardio: se cuenta como la del gimnasio, pero con los días de cardio. */
export function cardioStreak(s, today) {
  return streakInfo({ settings: s.settings, logs: s.cardio }, today);
}
