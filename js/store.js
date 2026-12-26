import { RANGES, clamp, round2, isISODate } from './util.js';
import { CONFIG, CARDIO_TYPES, ROUTINE_COLORS, ROUTINE_NAME_MAX, cleanTimed, setCardioSettings } from './logic.js';
const NOTE_MAX = 500;
export const STORAGE_KEY = 'gymlog:v1';
export const ROUTINES = [
  { id: 'pecho', name: 'Pecho y tríceps', short: 'Pecho', color: 'var(--routine-pecho)' },
  { id: 'espalda', name: 'Espalda y bíceps', short: 'Espalda', color: 'var(--routine-espalda)' },
  { id: 'pierna', name: 'Pierna', short: 'Pierna', color: 'var(--routine-pierna)' }
];
const initial = [
  [['press-banca', 'Press banca', 2.5], ['press-inclinado', 'Press inclinado con mancuernas', 2], ['aperturas-polea', 'Aperturas en polea', 5], ['fondos', 'Fondos', 2.5], ['triceps-polea', 'Extensión de tríceps en polea', 5]],
  [['dominadas', 'Dominadas', 2.5], ['jalon-pecho', 'Jalón al pecho', 5], ['remo-barra', 'Remo con barra', 2.5], ['remo-polea', 'Remo en polea baja', 5], ['curl-barra', 'Curl con barra', 2.5]],
  [['sentadilla', 'Sentadilla', 2.5], ['prensa', 'Prensa', 10], ['peso-muerto-rumano', 'Peso muerto rumano', 5], ['curl-femoral', 'Curl femoral', 5], ['gemelos', 'Gemelos en máquina', 5]]
];
const routines = () => ROUTINES.map(r => ({ ...r, visible: true }));

/** Normaliza una rutina propia; devuelve null si no es válida. */
function normalizeCustomRoutine(r) {
  if (!r || typeof r !== 'object' || r.custom !== true) return null;
  if (typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !r.name.trim()) return null;
  const name = r.name.trim().slice(0, ROUTINE_NAME_MAX);
  const deleted = r.deleted === true;
  return {
    id: r.id,
    name,
    short: name,
    color: ROUTINE_COLORS.some((c) => c.color === r.color) ? r.color : ROUTINE_COLORS[0].color,
    custom: true,
    visible: r.visible === true && !deleted,
    exerciseIds: Array.isArray(r.exerciseIds) ? r.exerciseIds : [],
    ...(deleted ? { deleted } : {})
  };
}

/** Las tres fijas (con su visibilidad) y detrás las propias. */
function normalizeRoutines(list) {
  const raw = Array.isArray(list) ? list : [];
  const result = routines();
  for (const r of result) r.visible = raw.find((x) => x?.id === r.id)?.visible !== false;
  for (const item of raw) {
    const routine = normalizeCustomRoutine(item);
    if (routine && !result.some((r) => r.id === routine.id)) result.push(routine);
  }
  return result;
}
/** Ajustes de cardio por defecto. */
function defaultCardioSettings() {
  return { enabled: true, type: 'caminar', minutes: CONFIG.CARDIO_MINUTES_DEFAULT };
}

/** Normaliza un registro de cardio; devuelve null si no es válido. */
function normalizeCardio(c) {
  if (!c || typeof c !== 'object') return null;
  if (!isISODate(c.date)) return null;
  if (!CARDIO_TYPES.some((t) => t.id === c.type)) return null;
  if (!Number.isFinite(c.minutes)) return null;
  const minutes = Math.round(c.minutes);
  if (minutes < 1 || minutes > CONFIG.CARDIO_MAX) return null;
  return {
    date: c.date,
    type: c.type,
    minutes,
    savedAt: Number.isFinite(c.savedAt) ? c.savedAt : 0
  };
}

/** Deja un registro de cardio por fecha (el más reciente), ordenados. */
function normalizeCardioList(list) {
  const byDate = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const item = normalizeCardio(raw);
    if (!item) continue;
    const previous = byDate.get(item.date);
    if (!previous || item.savedAt >= previous.savedAt) byDate.set(item.date, item);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Un registro por tiempo no lleva peso y dura un número razonable de segundos. */
const isHold = (log) => log.kg === 0 && Number.isFinite(log.seconds) && Math.round(log.seconds) >= 1 && Math.round(log.seconds) <= CONFIG.HOLD_MAX;

/** Crea el estado inicial. */
export function defaultState() { return { schema: 1, settings: { weeklyGoal: 3, chartRange: '3M', autoAdvance: true, timerSound: true, cardio: defaultCardioSettings() }, routines: routines(), exercises: initial.flatMap((group, i) => group.map(([id, name, step], order) => ({ id, name, routineId: ROUTINES[i].id, order, step, repCap: 10, archived: false, note: '' }))), logs: [], cardio: [] }; }
/** Valida y normaliza un estado sin modificarlo. */
export function normalize(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Archivo no válido: no contiene datos.');
  if (raw.schema !== 1) throw new Error('Archivo no válido: versión desconocida.');
  if (!Array.isArray(raw.exercises)) throw new Error('Archivo no válido: faltan los ejercicios.');
  if (!Array.isArray(raw.logs)) throw new Error('Archivo no válido: faltan los registros.');
  const settings = { weeklyGoal: Number.isFinite(raw.settings?.weeklyGoal) ? clamp(Math.round(raw.settings.weeklyGoal), 1, 7) : 3, chartRange: RANGES.includes(raw.settings?.chartRange) ? raw.settings.chartRange : '3M', autoAdvance: raw.settings?.autoAdvance !== false, timerSound: raw.settings?.timerSound !== false };
  settings.cardio = defaultCardioSettings();
  setCardioSettings({ settings }, raw.settings?.cardio);
  const allRoutines = normalizeRoutines(raw.routines);
  const ids = new Set(), exercises = [];
  raw.exercises.forEach((e, i) => { if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !e.id || ids.has(e.id) || typeof e.name !== 'string' || !e.name.trim() || !allRoutines.some(r => r.id === e.routineId)) return; ids.add(e.id); exercises.push({ id: e.id, name: e.name.trim(), routineId: e.routineId, order: Number.isFinite(e.order) ? e.order : i, step: CONFIG.KG_STEPS.includes(e.step) ? e.step : 2.5, repCap: Number.isFinite(e.repCap) ? clamp(Math.round(e.repCap), 1, 100) : 10, archived: e.archived === true, note: typeof e.note === 'string' ? e.note.slice(0, NOTE_MAX) : '', ...(e.timed && typeof e.timed === 'object' ? { timed: cleanTimed(e.timed) } : {}) }); });
  for (const r of allRoutines) if (r.custom) r.exerciseIds = [...new Set(r.exerciseIds)].filter((id) => ids.has(id));
  const isCustom = (id) => allRoutines.some((r) => r.custom && r.id === id);
  for (const r of allRoutines) exercises.filter(e => e.routineId === r.id).sort((a, b) => a.order - b.order).forEach((e, i) => { e.order = i; });
  const logs = new Map();
  for (const l of raw.logs) { if (!l || typeof l !== 'object' || !ids.has(l.exerciseId) || !isISODate(l.date) || !Number.isFinite(l.kg) || l.kg < 0 || l.kg > CONFIG.KG_MAX || !Number.isFinite(l.reps) || Math.round(l.reps) < 1 || Math.round(l.reps) > CONFIG.REPS_MAX) continue; const item = { exerciseId: l.exerciseId, date: l.date, kg: round2(l.kg), reps: Math.round(l.reps), savedAt: Number.isFinite(l.savedAt) ? l.savedAt : 0, ...(isHold(l) ? { seconds: Math.round(l.seconds) } : {}), ...(isCustom(l.routineId) ? { routineId: l.routineId } : {}) }, key = JSON.stringify([l.exerciseId, l.date]), previous = logs.get(key); if (!previous || item.savedAt >= previous.savedAt) logs.set(key, item); }
  return { schema: 1, settings, routines: allRoutines, exercises, logs: [...logs.values()].sort((a, b) => a.date.localeCompare(b.date) || a.exerciseId.localeCompare(b.exerciseId)), cardio: normalizeCardioList(raw.cardio) };
}
/** Carga el estado local. */
export function load() { if (typeof localStorage === 'undefined') return defaultState(); const text = localStorage.getItem(STORAGE_KEY); if (text === null) return defaultState(); try { return normalize(JSON.parse(text)); } catch { try { localStorage.setItem(STORAGE_KEY + ':corrupt:' + Date.now(), text); } catch {} return defaultState(); } }
/** Guarda el estado local. */
export function save(state) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); return true; } catch { return false; } }
/** Genera una copia de seguridad. */
export function serializeBackup(state) { return JSON.stringify({ app: 'gymlog', schema: 1, exportedAt: new Date().toISOString(), data: state }, null, 2); }
/** Interpreta una copia de seguridad. */
export function parseBackup(text) { let obj; try { obj = JSON.parse(text); } catch { throw new Error('El archivo no es una copia válida (JSON incorrecto).'); } return normalize(obj && typeof obj === 'object' && obj.app === 'gymlog' && 'data' in obj ? obj.data : obj); }
/** Solicita persistencia al navegador. */
export async function requestPersistence() { try { if (typeof navigator === 'undefined') return false; if (navigator?.storage?.persisted && await navigator.storage.persisted()) return true; return (await navigator?.storage?.persist?.()) === true; } catch { return false; } }
