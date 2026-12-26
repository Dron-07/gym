import { CONFIG, CARDIO_TYPES, cardioType, listRoutines, routineExercises, setCardioSettings, setWeeklyGoal } from '../logic.js';
import { exportBackup, importBackup } from '../backup.js';
import { icon } from '../icons.js';
import { haptic } from '../haptics.js';
import { h, navBar, glassButton, largeTitle, listGroup, listRow, compactStepper, presentSheet, scrollEdge, toast } from '../ui.js';
import { createRoutineEditorScreen } from './routine-editor.js';
import { openRoutineSheet } from './routine-sheets.js';
import { createRecordScreen } from './record.js';
import { createCalendarScreen } from './calendar.js';

const leadingIcon = (name) => h('span', { class: 'leading-icon' }, icon(name, 22));

/** Guarda un cambio en los ajustes de cardio. */
function saveCardioSettings(app, patch) {
  setCardioSettings(app.state, patch);
  app.commit();
}

/** Hoja para elegir el tipo de cardio. */
function openCardioTypeSheet(app, onPick) {
  let sheet = null;
  const pick = (id) => {
    saveCardioSettings(app, { type: id });
    haptic('light');
    sheet.close();
    onPick();
  };
  const rows = CARDIO_TYPES.map((type) => listRow({
    leading: leadingIcon(type.icon),
    title: type.name,
    trailing: type.id === app.state.settings.cardio.type ? 'check' : null,
    onTap: () => pick(type.id)
  }));
  sheet = presentSheet({ title: 'Tipo de cardio', content: listGroup({ rows }) });
}

/** Grupo «Cardio». Se actualiza sin volver a montar la pantalla. */
function cardioGroup(app) {
  const settings = () => app.state.settings.cardio;
  const enabledSwitch = h('input', { class: 'ios-switch', attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Cardio al terminar' } });
  enabledSwitch.checked = settings().enabled;

  const typeName = () => cardioType(settings().type).name;
  const typeRow = listRow({
    title: 'Tipo',
    value: typeName(),
    trailing: 'chevron',
    onTap: () => openCardioTypeSheet(app, updateType)
  });
  const updateType = () => {
    typeRow.querySelector('.row-value').textContent = typeName();
  };

  const duration = compactStepper({
    value: settings().minutes,
    step: CONFIG.CARDIO_STEP,
    min: CONFIG.CARDIO_MIN,
    max: CONFIG.CARDIO_MAX,
    format: (value) => `${value} min`,
    ariaName: 'duración del cardio',
    onChange: (value) => saveCardioSettings(app, { minutes: value })
  });
  const durationRow = listRow({ title: 'Duración', trailing: duration.el });

  const updateVisibility = () => {
    typeRow.hidden = !settings().enabled;
    durationRow.hidden = !settings().enabled;
  };
  enabledSwitch.addEventListener('change', () => {
    saveCardioSettings(app, { enabled: enabledSwitch.checked });
    haptic('light');
    updateVisibility();
  });
  updateVisibility();

  return listGroup({
    header: 'Cardio',
    footer: 'Opcional: aparece al terminar una rutina y tiene su propia racha, aparte de la del gimnasio.',
    rows: [
      listRow({ title: 'Cardio al terminar', trailing: enabledSwitch }),
      typeRow,
      durationRow
    ]
  });
}

/** Crea la pantalla de ajustes. */
export function createSettingsScreen(app) {
  const screen = h('div', { class: 'screen settings-screen has-large-title' });
  const back = glassButton({ icon: 'chevron-left', label: 'Volver', onTap: () => app.nav.pop() });
  const scroll = h('div', { class: 'screen-scroll' });
  screen.append(navBar({ title: 'Ajustes', left: [back] }), scroll);
  scrollEdge(scroll, screen);

  function render() {
    const openRoutine = (routine) => app.nav.push(createRoutineEditorScreen(app, { routineId: routine.id }));
    const routines = listRoutines(app.state).map((routine) => listRow({
      leading: h('span', { class: 'routine-dot', style: { background: routine.color } }),
      title: routine.name,
      value: String(routineExercises(app.state, routine.id).length),
      trailing: 'chevron',
      onTap: () => openRoutine(routine)
    }));
    routines.push(listRow({
      leading: leadingIcon('plus'),
      title: 'Nueva rutina',
      tone: 'tint',
      onTap: () => openRoutineSheet(app, { onDone: openRoutine })
    }));
    const goal = compactStepper({
      value: app.state.settings.weeklyGoal,
      step: 1,
      min: 1,
      max: 7,
      format: (value) => `${value} ${value === 1 ? 'día' : 'días'}`,
      ariaName: 'objetivo semanal',
      onChange: (value) => {
        try {
          setWeeklyGoal(app.state, value);
          app.commit();
        } catch (err) {
          toast(err.message, { icon: 'x' });
        }
      }
    });
    const autoSwitch = h('input', { class: 'ios-switch', attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Pasar al siguiente al guardar' } });
    autoSwitch.checked = app.state.settings.autoAdvance;
    autoSwitch.addEventListener('change', () => {
      app.state.settings.autoAdvance = autoSwitch.checked;
      app.commit();
      haptic('light');
    });
    const soundSwitch = h('input', { class: 'ios-switch', attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Sonido del cronómetro' } });
    soundSwitch.checked = app.state.settings.timerSound;
    soundSwitch.addEventListener('change', () => {
      app.state.settings.timerSound = soundSwitch.checked;
      app.commit();
      haptic('light');
    });
    scroll.replaceChildren(
      largeTitle('Ajustes'),
      listGroup({ header: 'Rutinas', rows: routines }),
      listGroup({
        header: 'Entrenamiento',
        footer: 'Objetivo semanal: días que tienes que entrenar cada semana para mantener la racha. Pasar al siguiente: al guardar un ejercicio, abre el siguiente de la rutina. Sonido: avisa de cuándo colocarte, empezar y parar en los ejercicios por tiempo.',
        rows: [
          listRow({ title: 'Objetivo semanal', trailing: goal.el }),
          listRow({ title: 'Pasar al siguiente al guardar', trailing: autoSwitch }),
          listRow({ title: 'Sonido del cronómetro', trailing: soundSwitch }),
        ]
      }),
      cardioGroup(app),
      listGroup({
        header: 'Registros',
        rows: [
          listRow({
            leading: leadingIcon('calendar'),
            title: 'Calendario',
            trailing: 'chevron',
            onTap: () => app.nav.push(createCalendarScreen(app))
          }),
          listRow({
            leading: leadingIcon('pencil'),
            title: 'Añadir o corregir un registro',
            trailing: 'chevron',
            onTap: () => app.nav.push(createRecordScreen(app, {}))
          })
        ]
      }),
      listGroup({
        header: 'Copia de seguridad',
        footer: 'La copia es un archivo .json con todos tus datos. Guárdala en Archivos o en Google Drive para no perderlos.',
        rows: [
          listRow({ leading: leadingIcon('share'), title: 'Exportar datos', tone: 'tint', onTap: () => exportBackup(app) }),
          listRow({ leading: leadingIcon('import'), title: 'Importar datos', tone: 'tint', onTap: () => importBackup(app) })
        ]
      }),
      h('p', { class: 'settings-version', text: 'Gym · versión 1' })
    );
  }

  render();
  return { el: screen, onShow: render };
}
