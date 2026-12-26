// routine-sheets.js — hojas de las rutinas propias (CONTRATO §15.2).
import { ROUTINE_COLORS, ROUTINE_NAME_MAX, getRoutine, nextRoutineColor, addRoutine, updateRoutine, routineExercises, setRoutineExercises, exerciseLogs } from '../logic.js';
import { formatSet } from '../util.js';
import { haptic } from '../haptics.js';
import { icon } from '../icons.js';
import { h, listGroup, listRow, emptyState, presentSheet, toast } from '../ui.js';

/** Fila de colores; `onChange` recibe el elegido. */
function colorPicker(value, onChange) {
  const buttons = ROUTINE_COLORS.map(({ name, color }) => h('button', {
    class: 'color-option',
    attrs: { type: 'button', role: 'radio', 'aria-label': name, 'aria-checked': String(color === value) },
    style: { color },
    onClick: (event) => {
      for (const button of buttons) button.setAttribute('aria-checked', String(button === event.currentTarget));
      haptic('light');
      onChange(color);
    }
  }));
  return h('div', { class: 'row color-row', attrs: { role: 'radiogroup', 'aria-label': 'Color' } }, buttons);
}

/** Crea una rutina o cambia el nombre y el color de una propia. `onDone` recibe la rutina. */
export function openRoutineSheet(app, { routineId, onDone }) {
  const routine = routineId ? getRoutine(app.state, routineId) : null;
  let color = routine?.color ?? nextRoutineColor(app.state);
  const input = h('input', { class: 'text-field', attrs: { type: 'text', placeholder: 'Ej.: Brazo y hombro', maxlength: ROUTINE_NAME_MAX, autocapitalize: 'sentences', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Nombre de la rutina' } });
  input.value = routine?.name ?? '';
  const content = h('div', { class: 'routine-form' },
    listGroup({ header: 'Nombre', rows: [h('div', { class: 'row' }, input)] }),
    listGroup({ header: 'Color', footer: 'Es el del punto que verás en el calendario.', rows: [colorPicker(color, (next) => { color = next; })] }));
  const sheet = presentSheet({
    title: routine ? 'Nombre y color' : 'Nueva rutina',
    content,
    onConfirm: () => {
      try {
        const values = { name: input.value, color };
        const saved = routine ?? addRoutine(app.state, values);
        if (routine) updateRoutine(app.state, routineId, values);
        app.commit();
        onDone?.(saved);
      } catch (err) {
        toast(err.message, { icon: 'x' });
        return false;
      }
    }
  });
  const updateConfirm = () => sheet.setConfirmEnabled(input.value.trim() !== '');
  updateConfirm();
  input.addEventListener('input', updateConfirm);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') input.blur();
  });
  if (!routine) setTimeout(() => input.focus(), 350);
}

/** Elige, entre todos los ejercicios, los de una rutina propia. */
export function openExercisePicker(app, { routineId, onDone }) {
  const { state } = app;
  const chosen = new Set(routineExercises(state, routineId).map((ex) => ex.id));

  function exerciseRow(ex) {
    const mark = h('span', { class: 'pick-mark' });
    const last = exerciseLogs(state, ex.id).at(-1);
    const row = listRow({
      leading: mark,
      title: ex.name,
      value: last ? formatSet(last.kg, last.reps) : undefined,
      onTap: () => {
        if (!chosen.delete(ex.id)) chosen.add(ex.id);
        haptic('light');
        update();
      }
    });
    const update = () => {
      const on = chosen.has(ex.id);
      row.setAttribute('aria-pressed', String(on));
      mark.replaceChildren(icon(on ? 'check-circle' : 'circle', 24));
    };
    update();
    return row;
  }

  const groups = state.routines.map((routine) => {
    const exercises = state.exercises
      .filter((ex) => ex.routineId === routine.id && !ex.archived)
      .sort((a, b) => a.order - b.order);
    return exercises.length ? listGroup({ header: routine.deleted ? 'Otros ejercicios' : routine.name, rows: exercises.map(exerciseRow) }) : null;
  }).filter(Boolean);
  if (!groups.length) groups.push(emptyState({ title: 'Sin ejercicios', message: 'Crea el primero desde la rutina.' }));

  presentSheet({
    title: 'Elegir ejercicios',
    content: h('div', { class: 'exercise-picker' }, groups),
    onConfirm: () => {
      setRoutineExercises(app.state, routineId, [...chosen]);
      app.commit();
      onDone?.();
    }
  });
}
