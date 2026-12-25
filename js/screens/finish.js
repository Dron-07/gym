import { h, pressable, navBar, glassButton, listGroup, listRow, pillButton, toast, prefersReducedMotion, scrollEdge } from '../ui.js';
import { icon } from '../icons.js';
import { haptic } from '../haptics.js';
import { formatSet } from '../util.js';
import { getRoutine, routineExercises, logOn, cardioOn, cardioType } from '../logic.js';
import { loadRun, remainingOf, formatClock } from '../cardio-timer.js';
import { createCardioScreen } from './cardio.js';

/** Icono y texto del botón de cardio según lo que haya hoy. */
function cardioPillContent(app) {
  const today = app.today();
  const now = Date.now();
  const run = loadRun(today, now);
  if (run) {
    const clock = formatClock(remainingOf(run, now));
    return { iconName: cardioType(run.type).icon, text: `Seguir cardio · ${clock}` };
  }
  const done = cardioOn(app.state, today);
  if (done) {
    return { iconName: 'check', text: `Cardio hecho · ${done.minutes} min` };
  }
  const { type, minutes } = app.state.settings.cardio;
  return { iconName: cardioType(type).icon, text: `Cardio · ${minutes} min` };
}

/** Botón pequeño de cardio. `refresh` lo pone al día. */
function createCardioPill(app, routineId) {
  const open = () => {
    haptic('light');
    app.nav.push(createCardioScreen(app, { routineId }));
  };
  const button = pressable(h('button', { class: 'cardio-pill', attrs: { type: 'button' }, onClick: open }));
  const el = h('div', { class: 'cardio-pill-wrap' }, button);
  const refresh = () => {
    const { enabled } = app.state.settings.cardio;
    el.hidden = !enabled;
    if (!enabled) return;
    const { iconName, text } = cardioPillContent(app);
    button.replaceChildren(icon(iconName, 18), h('span', { text }));
  };
  refresh();
  return { el, refresh };
}

/** Crea el resumen de la rutina. */
export function createFinishScreen(app, { routineId, onPick }) {
  const routine = getRoutine(app.state, routineId);
  const list = routineExercises(app.state, routineId);
  const today = app.today();
  const saved = [];
  const pending = [];
  function pick(index) { haptic('light'); app.nav.pop().then(() => onPick(index)); }
  list.forEach((ex, index) => {
    const log = logOn(app.state, ex.id, today);
    const leading = h('span', { class: log ? 'leading-done' : 'leading-pending' }, icon(log ? 'check-circle' : 'circle', 24));
    const row = listRow({ leading, title: ex.name, value: log ? formatSet(log.kg, log.reps) : undefined, trailing: 'chevron', onTap: () => pick(index) });
    (log ? saved : pending).push(row);
  });
  const done = saved.length;
  const total = list.length;
  const circumference = 2 * Math.PI * 43;
  const offset = circumference * (1 - (total ? done / total : 0));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 96 96');
  function circle(cls) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    node.setAttribute('class', cls);
    node.setAttribute('cx', '48');
    node.setAttribute('cy', '48');
    node.setAttribute('r', '43');
    svg.append(node);
    return node;
  }
  circle('finish-ring-track');
  const progress = circle('finish-ring-progress');
  progress.setAttribute('stroke-dasharray', circumference);
  progress.setAttribute('stroke-dashoffset', offset);
  const el = h('div', { class: 'screen finish-screen' });
  el.style.setProperty('--accent', routine.color);
  const scroll = h('div', { class: 'screen-scroll' });
  scroll.append(h('div', { class: 'finish-hero' }, h('div', { class: 'finish-ring' }, svg, h('div', { class: 'finish-ring-center' }, done === total ? icon('check', 30) : `${done}/${total}`)), h('h1', { class: 'finish-title' }, routine.name), h('p', { class: 'finish-subtitle' }, `${done} de ${total} apuntados hoy`)));
  if (saved.length) scroll.append(listGroup({ header: 'Guardados', rows: saved }));
  if (pending.length) scroll.append(listGroup({ header: 'Pendientes', rows: pending }));
  const cardio = createCardioPill(app, routineId);
  scroll.append(h('div', { class: 'finish-actions' }, cardio.el, pillButton({ text: 'Terminar', onTap: () => { haptic('success'); if (done === total) toast('Rutina completada'); app.nav.popToRoot(); } })));
  el.append(navBar({ left: [glassButton({ icon: 'chevron-left', label: 'Volver', onTap: () => app.nav.pop() })] }), scroll);
  scrollEdge(scroll, el);
  const unsubscribe = app.on('change', cardio.refresh);
  let first = true;
  return { el, destroy: unsubscribe, onShow() { cardio.refresh(); if (first && !prefersReducedMotion()) progress.animate([{ strokeDashoffset: circumference }, { strokeDashoffset: offset }], { duration: 800, easing: getComputedStyle(el).getPropertyValue('--spring-snappy').trim() }); first = false; } };
}
