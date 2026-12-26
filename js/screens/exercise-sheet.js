import { CONFIG, getExercise, getRoutine, addExercise, updateExercise, setArchived, deleteExercise, routineExercises, setRoutineExercises, cleanTimed, hasWeights, exerciseLogs } from '../logic.js';
import { formatNumber, formatSeconds } from '../util.js';
import { h, listGroup, listRow, segmented, compactStepper, presentSheet, alertDialog, toast } from '../ui.js';

/** Abre el formulario de un ejercicio. */
export function openExerciseSheet(app, { exerciseId, routineId, onDone }) {
  const isNew = !exerciseId;
  // En una rutina propia el ejercicio puede ser de otra: aquí no se mueve ni se archiva.
  const inCustom = !!getRoutine(app.state, routineId)?.custom;
  const initial = isNew ? { name: '', routineId, step: 2.5, repCap: CONFIG.REP_CAP_DEFAULT } : getExercise(app.state, exerciseId);
  let selRoutine = initial.routineId;
  let selStep = initial.step;
  let cap = initial.repCap;
  const input = h('input', { class: 'text-field', attrs: { type: 'text', placeholder: 'Ej.: Press banca', maxlength: 40, autocapitalize: 'sentences', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Nombre del ejercicio' } });
  input.value = initial.name;
  const routineControl = segmented({ options: app.state.routines.filter(r => !r.custom).map(r => ({ value: r.id, label: r.short })), value: selRoutine, ariaLabel: 'Rutina', onChange: v => { selRoutine = v; } });
  const stepControl = segmented({ options: CONFIG.KG_STEPS.map(v => ({ value: v, label: formatNumber(v) })), value: selStep, ariaLabel: 'Paso de peso', onChange: v => { selStep = v; } });
  const capControl = compactStepper({ value: cap, step: 1, min: 1, max: 100, format: v => String(v), ariaName: 'repeticiones del aviso', onChange: v => { cap = v; } });

  // Con peso o por tiempo. Si ya hay pesos apuntados no se puede cambiar y no se ofrece.
  let isTimed = !!initial.timed;
  const timed = cleanTimed(initial.timed);
  const canChangeKind = isNew || !hasWeights(app.state, exerciseId);
  const kindControl = segmented({ options: [{ value: false, label: 'Con peso' }, { value: true, label: 'Por tiempo' }], value: isTimed, ariaLabel: 'Tipo de ejercicio', onChange: v => { isTimed = v; updateKind(); } });
  const timedStepper = (key, options) => compactStepper({ value: timed[key], onChange: v => { timed[key] = v; }, ...options }).el;
  const seconds = timedStepper('seconds', { step: CONFIG.HOLD_STEP, min: CONFIG.HOLD_MIN, max: CONFIG.HOLD_MAX, format: formatSeconds, ariaName: 'duración de cada repe' });
  const rest = timedStepper('rest', { step: 1, min: 0, max: CONFIG.REST_MAX, format: formatSeconds, ariaName: 'tiempo para colocarte' });
  const firstReps = timedStepper('reps', { step: 1, min: 1, max: CONFIG.REPS_MAX, format: v => String(v), ariaName: 'repeticiones para empezar' });
  // Con historial mandan las últimas repes que hiciste.
  const hasLogs = !isNew && exerciseLogs(app.state, exerciseId).length > 0;
  const weightGroups = [
    listGroup({ header: 'Paso de peso', footer: 'Lo que suma o resta cada toque de + y − en el peso.', rows: [h('div', { class: 'row row-control' }, stepControl.el)] }),
    listGroup({ header: 'Aviso de subir peso', footer: 'Al llegar a estas repeticiones te sugeriremos subir un paso de peso.', rows: [listRow({ title: 'Repeticiones', trailing: capControl.el })] })
  ];
  const timedGroup = listGroup({
    header: 'Cronómetro',
    footer: `Para colocarte: el tiempo antes de cada repe, también de la primera.${hasLogs ? '' : ' Las repeticiones son las del primer día; luego la app recuerda las últimas.'}`,
    rows: [
      listRow({ title: 'Cada repe', trailing: seconds }),
      listRow({ title: 'Para colocarte', trailing: rest }),
      !hasLogs && listRow({ title: 'Repeticiones', trailing: firstReps })
    ]
  });
  function updateKind() {
    for (const group of weightGroups) group.hidden = isTimed;
    timedGroup.hidden = !isTimed;
  }
  updateKind();

  async function onArchiveToggle() {
    const archived = getExercise(app.state, exerciseId)?.archived;
    if (!archived) {
      const i = await alertDialog({ title: '¿Archivar este ejercicio?', message: 'Dejará de salir en la rutina. Su historial se conserva y puedes recuperarlo cuando quieras.', actions: [{ text: 'Cancelar', style: 'cancel' }, { text: 'Archivar', style: 'destructive' }] });
      if (i !== 1) return;
    }
    try {
      setArchived(app.state, exerciseId, !archived);
      app.commit();
      await sheet.close();
      onDone?.();
      toast(archived ? 'Ejercicio recuperado' : 'Ejercicio archivado');
    } catch (err) {
      toast(err.message, { icon: 'x' });
    }
  }
  /** Quita el ejercicio solo de esta rutina propia. */
  async function onRemove() {
    const rest = routineExercises(app.state, routineId).map((ex) => ex.id).filter((id) => id !== exerciseId);
    setRoutineExercises(app.state, routineId, rest);
    app.commit();
    await sheet.close();
    onDone?.();
    toast('Quitado de la rutina');
  }
  /** Botones del final: en una rutina propia, los ejercicios de las fijas solo se quitan. */
  function dangerRows() {
    const remove = listRow({ title: 'Eliminar ejercicio', tone: 'destructive', onTap: onDelete });
    if (!inCustom) return [listRow({ title: initial.archived ? 'Desarchivar ejercicio' : 'Archivar ejercicio', tone: initial.archived ? 'tint' : 'destructive', onTap: onArchiveToggle }), remove];
    const own = getRoutine(app.state, initial.routineId)?.custom;
    return [listRow({ title: 'Quitar de esta rutina', tone: 'destructive', onTap: onRemove }), own && remove];
  }
  async function onDelete() {
    const count = app.state.logs.filter((l) => l.exerciseId === exerciseId).length;
    const history = count === 0 ? 'No tiene registros.' : count === 1 ? 'Se borrará también su registro.' : `Se borrarán también sus ${count} registros.`;
    const i = await alertDialog({ title: '¿Eliminar este ejercicio?', message: `${history} No se puede deshacer. ${inCustom ? 'Si solo quieres sacarlo de aquí, usa «Quitar de esta rutina».' : 'Si solo quieres quitarlo de la rutina, archívalo.'}`, actions: [{ text: 'Cancelar', style: 'cancel' }, { text: 'Eliminar', style: 'destructive' }] });
    if (i !== 1) return;
    try {
      deleteExercise(app.state, exerciseId);
      app.commit();
      await sheet.close();
      onDone?.();
      toast('Ejercicio eliminado');
    } catch (err) {
      toast(err.message, { icon: 'x' });
    }
  }
  const content = h('div', { class: 'exercise-form' },
    listGroup({ header: 'Nombre', rows: [h('div', { class: 'row' }, input)] }),
    !inCustom && listGroup({ header: 'Rutina', rows: [h('div', { class: 'row row-control' }, routineControl.el)] }),
    canChangeKind && listGroup({ header: 'Tipo', rows: [h('div', { class: 'row row-control' }, kindControl.el)] }),
    weightGroups,
    timedGroup,
    !isNew && listGroup({ rows: dangerRows() }));
  const sheet = presentSheet({ title: isNew ? 'Nuevo ejercicio' : 'Editar ejercicio', confirmText: 'Guardar', content, onConfirm: () => {
    const name = input.value.trim();
    if (!name) {
      input.focus();
      return false;
    }
    try {
      const values = { name, step: selStep, repCap: cap, timed: isTimed ? timed : null };
      if (isNew || !inCustom) values.routineId = selRoutine;
      if (isNew) addExercise(app.state, values);
      else updateExercise(app.state, exerciseId, values);
      app.commit();
      toast(isNew ? 'Ejercicio añadido' : 'Cambios guardados');
      onDone?.();
    } catch (err) {
      toast(err.message, { icon: 'x' });
      return false;
    }
  } });
  sheet.setConfirmEnabled(input.value.trim() !== '');
  input.addEventListener('input', () => sheet.setConfirmEnabled(input.value.trim() !== ''));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') input.blur();
  });
  if (isNew) setTimeout(() => input.focus(), 350);
}
