// calendar.js — datos del calendario de entrenos (CONTRATO §14.1). Sin DOM.
// Un mes es una cadena 'AAAA-MM'. Las semanas empiezan en lunes.
import { getExercise, logRoutineId, cardioOn } from './logic.js';
import { fromISO, pad2 } from './util.js';

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** Mes de una fecha ISO. */
export const monthOf = (iso) => iso.slice(0, 7);

/** Año y número de mes (1–12). */
function monthParts(month) {
  return month.split('-').map(Number);
}

/** Desplaza un mes `n` meses (negativo hacia atrás). */
export function shiftMonth(month, n) {
  const [year, number] = monthParts(month);
  const total = year * 12 + (number - 1) + n;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
}

/** '2026-12' -> 'Diciembre 2026'. */
export function monthTitle(month) {
  const [year, number] = monthParts(month);
  return `${MONTH_NAMES[number - 1]} ${year}`;
}

/** Fechas del mes en una rejilla de semanas completas; `null` en los huecos. */
export function monthCells(month) {
  const [year, number] = monthParts(month);
  const offset = (fromISO(`${month}-01`).getDay() + 6) % 7;
  const length = new Date(year, number, 0, 12).getDate();
  const cells = Array(offset).fill(null);
  for (let day = 1; day <= length; day++) {
    cells.push(`${month}-${pad2(day)}`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

/** Actividad por fecha: rutinas entrenadas y si hubo cardio. */
export function activityByDate(state) {
  const found = new Map();
  const entry = (date) => {
    if (!found.has(date)) found.set(date, { routines: new Set(), cardio: false });
    return found.get(date);
  };
  for (const log of state.logs) {
    const routineId = logRoutineId(state, log);
    if (routineId) entry(log.date).routines.add(routineId);
  }
  for (const record of state.cardio) {
    entry(record.date).cardio = true;
  }
  const result = new Map();
  for (const [date, { routines, cardio }] of found) {
    const routineIds = state.routines.map((r) => r.id).filter((id) => routines.has(id));
    result.set(date, { routineIds, cardio });
  }
  return result;
}

/** Mes del dato más antiguo; el de hoy si no hay nada. */
export function firstMonth(state, today) {
  const dates = [...state.logs, ...state.cardio].map((item) => item.date).sort();
  return monthOf(dates[0] ?? today);
}

/** Días entrenados y días con cardio de un mes. */
export function monthSummary(state, month) {
  let workouts = 0;
  let cardio = 0;
  for (const [date, activity] of activityByDate(state)) {
    if (monthOf(date) !== month) continue;
    if (activity.routineIds.length) workouts++;
    if (activity.cardio) cardio++;
  }
  return { workouts, cardio };
}

/** Ejercicios hechos en una rutina; en las propias, en el orden que les dio el usuario. */
function routineItems(state, routine, items) {
  const own = items.filter((item) => logRoutineId(state, item.log) === routine.id);
  if (!routine.custom) return own;
  const position = ({ exercise }) => {
    const index = routine.exerciseIds.indexOf(exercise.id);
    return index < 0 ? Infinity : index;
  };
  return own.sort((a, b) => (position(a) === position(b) ? 0 : position(a) - position(b)));
}

/** Lo hecho un día: ejercicios agrupados por rutina y el cardio. */
export function dayDetail(state, date) {
  const items = state.logs
    .filter((log) => log.date === date)
    .map((log) => ({ exercise: getExercise(state, log.exerciseId), log }))
    .filter((item) => item.exercise)
    .sort((a, b) => a.exercise.order - b.exercise.order || a.exercise.name.localeCompare(b.exercise.name, 'es'));
  const routines = state.routines
    .map((routine) => ({ routine, items: routineItems(state, routine, items) }))
    .filter((group) => group.items.length);
  return { routines, cardio: cardioOn(state, date) };
}
