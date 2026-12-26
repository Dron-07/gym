// calendar.js — pantalla del calendario de entrenos (CONTRATO §14.2).
import { h, navBar, glassButton, glassCapsule, listGroup, listRow, scrollEdge, prefersReducedMotion } from '../ui.js';
import { icon } from '../icons.js';
import { haptic } from '../haptics.js';
import { cardioType } from '../logic.js';
import { monthOf, shiftMonth, monthTitle, monthCells, activityByDate, firstMonth, monthSummary, dayDetail } from '../calendar.js';
import { formatSet, formatWeekdayLong, WEEKDAY_INITIALS } from '../util.js';
import { createRecordScreen } from './record.js';

const SLIDE_MS = 350;
const FADE_MS = 150;
const SLIDE_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
const SWIPE_MIN = 50;
const TAP_SLOP = 10;
const EDGE = 24;

/** «1 entreno», «2 entrenos». */
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Texto del resumen del mes. */
function summaryText({ workouts, cardio }) {
  const parts = [];
  if (workouts) parts.push(plural(workouts, 'entreno'));
  if (cardio) parts.push(plural(cardio, 'cardio'));
  return parts.join(' · ') || 'Sin entrenos';
}

/** Punto relleno de una rutina. */
const routineDot = (routine) => h('span', { class: 'calendar-dot', style: { background: routine.color } });

/** Aro hueco del cardio. */
const cardioDot = () => h('span', { class: 'calendar-dot is-cardio' });

/** Crea la pantalla del calendario. */
export function createCalendarScreen(app) {
  let month = monthOf(app.today());
  let selected = app.today();
  let page = null;
  let transition = null;
  let swipe = null;
  let swiped = false;

  // ---- Elementos ----
  const back = glassButton({ icon: 'chevron-left', label: 'Volver', onTap: () => app.nav.pop() });
  const prevButton = glassButton({ icon: 'chevron-left', label: 'Mes anterior', onTap: () => changeMonth(-1) });
  const nextButton = glassButton({ icon: 'chevron-right', label: 'Mes siguiente', onTap: () => changeMonth(1) });
  const title = h('h1', { class: 'calendar-title', attrs: { 'aria-live': 'polite' } });
  const summary = h('p', { class: 'calendar-summary' });
  const initials = h(
    'div',
    { class: 'calendar-initials', attrs: { 'aria-hidden': 'true' } },
    WEEKDAY_INITIALS.map((text) => h('span', { text })),
  );
  const pager = h('div', { class: 'calendar-pager' });
  const legend = h('div', { class: 'calendar-legend' });
  const detail = h('div', { class: 'calendar-detail' });
  const scroll = h(
    'div',
    { class: 'screen-scroll' },
    h('div', { class: 'calendar-head' }, title, summary),
    initials,
    pager,
    legend,
    detail,
  );
  const bar = navBar({ left: [back], right: [glassCapsule([prevButton, nextButton])] });
  const el = h('div', { class: 'screen calendar-screen' }, bar, scroll);
  scrollEdge(scroll, el);

  // ---- Rejilla ----
  /** Texto accesible de un día. */
  function dayLabel(date, activity) {
    const day = formatWeekdayLong(date).split(', ')[1];
    const done = (activity?.routineIds ?? []).map((id) => app.state.routines.find((r) => r.id === id).name);
    if (activity?.cardio) done.push('cardio');
    return `${day}: ${done.join(', ') || 'sin entreno'}`;
  }

  function dayDots(activity) {
    const routines = app.state.routines.filter((r) => activity?.routineIds.includes(r.id));
    return h('span', { class: 'calendar-dots' }, routines.map(routineDot), activity?.cardio ? cardioDot() : null);
  }

  function dayButton(date, activity) {
    const today = app.today();
    const button = h(
      'button',
      {
        class: 'calendar-day',
        attrs: {
          type: 'button',
          'aria-label': dayLabel(date, activity),
          'aria-current': date === today ? 'date' : null,
          disabled: date > today,
        },
        dataset: { date },
        onClick: () => selectDay(date),
      },
      h('span', { class: 'calendar-number', text: String(Number(date.slice(8))) }),
      dayDots(activity),
    );
    button.setAttribute('aria-pressed', String(date === selected));
    return button;
  }

  /** Rejilla completa del mes visible. */
  function buildPage() {
    const cells = monthCells(month);
    const activity = activityByDate(app.state);
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) {
      const days = cells.slice(i, i + 7).map((date) => (date ? dayButton(date, activity.get(date)) : h('span')));
      weeks.push(h('div', { class: 'calendar-week' }, days));
    }
    return h('div', { class: 'calendar-page' }, weeks);
  }

  // ---- Cabecera, leyenda y detalle ----
  function renderHeader() {
    title.textContent = monthTitle(month);
    summary.textContent = summaryText(monthSummary(app.state, month));
    prevButton.disabled = month <= firstMonth(app.state, app.today());
    nextButton.disabled = month >= monthOf(app.today());
  }

  /** Las tres fijas, las propias que salgan ese mes y el cardio. */
  function renderLegend() {
    const seen = new Set();
    for (const [date, { routineIds }] of activityByDate(app.state)) {
      if (monthOf(date) === month) routineIds.forEach((id) => seen.add(id));
    }
    const shown = app.state.routines.filter((routine) => !routine.custom || seen.has(routine.id));
    const item = (dot, text) => h('span', { class: 'calendar-legend-item' }, dot, text);
    legend.replaceChildren(
      ...shown.map((routine) => item(routineDot(routine), routine.short)),
      item(cardioDot(), 'Cardio'),
    );
  }

  function openRecord(exerciseId, date, routineId) {
    haptic('light');
    app.nav.push(createRecordScreen(app, { exerciseId, date, routineId }));
  }

  function routineGroup({ routine, items }, date) {
    const rows = items.map(({ exercise, log }) => listRow({
      title: exercise.name,
      value: formatSet(log.kg, log.reps),
      trailing: 'chevron',
      onTap: () => openRecord(exercise.id, date, routine.id),
    }));
    return listGroup({ header: routine.name, rows });
  }

  function cardioGroup(record) {
    const type = cardioType(record.type);
    const row = listRow({
      leading: h('span', { class: 'leading-icon' }, icon(type.icon, 22)),
      title: type.name,
      value: `${record.minutes} min`,
    });
    return listGroup({ header: 'Cardio', rows: [row] });
  }

  function renderDetail() {
    if (!selected) {
      detail.replaceChildren();
      return;
    }
    const { routines, cardio } = dayDetail(app.state, selected);
    const text = formatWeekdayLong(selected);
    const nodes = [h('h2', { class: 'calendar-date', text: text[0].toUpperCase() + text.slice(1) })];
    nodes.push(...routines.map((group) => routineGroup(group, selected)));
    if (cardio) nodes.push(cardioGroup(cardio));
    if (!routines.length && !cardio) {
      nodes.push(h('p', { class: 'calendar-empty', text: 'Sin entreno este día' }));
    }
    detail.replaceChildren(...nodes);
  }

  function fadeDetail() {
    detail.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS });
  }

  // ---- Elegir día y cambiar de mes ----
  function selectDay(date) {
    haptic('light');
    if (date === selected) return;
    selected = date;
    for (const button of page.querySelectorAll('.calendar-day')) {
      button.setAttribute('aria-pressed', String(button.dataset.date === date));
    }
    renderDetail();
    fadeDetail();
  }

  /** Hoy en el mes actual; en otro, el último día con actividad o ninguno. */
  function defaultDay() {
    const today = app.today();
    if (month === monthOf(today)) return today;
    const dates = [...activityByDate(app.state).keys()].filter((date) => monthOf(date) === month);
    return dates.sort().at(-1) ?? null;
  }

  /** Remata al instante la transición en curso, si la hay. */
  function finishTransition() {
    transition?.();
    transition = null;
  }

  /** Sustituye la rejilla animando hacia `direction` (1 siguiente, -1 anterior). */
  function slideTo(next, direction) {
    const old = page;
    page = next;
    old.classList.add('is-leaving');
    old.inert = true;
    pager.append(next);

    const reduced = prefersReducedMotion();
    const options = { duration: reduced ? FADE_MS : SLIDE_MS, easing: reduced ? 'linear' : SLIDE_EASING };
    const enter = reduced
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ transform: `translateX(${100 * direction}%)` }, { transform: 'translateX(0)' }];
    const leave = reduced
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ transform: 'translateX(0)' }, { transform: `translateX(${-100 * direction}%)` }];
    const incoming = next.animate(enter, options);
    const outgoing = old.animate(leave, { ...options, fill: 'forwards' });

    const finish = () => {
      incoming.cancel();
      outgoing.cancel();
      old.remove();
    };
    transition = finish;
    outgoing.finished
      .then(() => {
        if (transition === finish) finishTransition();
      })
      .catch(() => {});
  }

  function changeMonth(delta) {
    const button = delta < 0 ? prevButton : nextButton;
    if (button.disabled) return;
    finishTransition();
    month = shiftMonth(month, delta);
    selected = defaultDay();
    haptic('light');
    renderHeader();
    renderLegend();
    slideTo(buildPage(), delta);
    renderDetail();
    fadeDetail();
  }

  // ---- Deslizamiento horizontal ----
  pager.addEventListener('pointerdown', (event) => {
    swiped = false;
    swipe = null;
    const left = (el.closest('.app') ?? el).getBoundingClientRect().left;
    // El borde izquierdo es del gesto de volver (nav.js).
    if (!event.isPrimary || event.clientX - left < EDGE) return;
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  pager.addEventListener('pointerup', (event) => {
    if (swipe?.id !== event.pointerId) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    swipe = null;
    swiped = Math.abs(dx) > TAP_SLOP;
    if (Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > Math.abs(dy)) {
      changeMonth(dx < 0 ? 1 : -1);
    }
  });
  pager.addEventListener('pointercancel', () => {
    swipe = null;
  });
  // Un deslizamiento no debe además elegir un día (el teclado, con detail 0, sí).
  pager.addEventListener('click', (event) => {
    if (!swiped || event.detail === 0) return;
    event.stopPropagation();
    event.preventDefault();
  }, true);

  /** Vuelve a leer los datos conservando mes y día. */
  function render() {
    finishTransition();
    const next = buildPage();
    if (page) page.replaceWith(next);
    else pager.append(next);
    page = next;
    renderHeader();
    renderLegend();
    renderDetail();
  }

  render();
  return { el, onShow: render };
}
