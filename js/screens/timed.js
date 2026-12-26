// timed.js — cronómetro de los ejercicios por tiempo (CONTRATO §16.3).
import { h, navBar, glassButton, toast, prefersReducedMotion } from '../ui.js';
import { icon } from '../icons.js';
import { haptic } from '../haptics.js';
import { getExercise, getRoutine, saveLog } from '../logic.js';
import { formatSeconds, formatLog } from '../util.js';
import { createRun, elapsedOf, isComplete, pauseRun, resumeRun, formatClock } from '../cardio-timer.js';
import { planMs, phaseAt } from '../interval-timer.js';
import { createRing, createScreenLock, actionButton } from '../timer-ui.js';
import { unlockSound, playCue, restSound } from '../sound.js';

const TICK_MS = 100;
const COUNT_FROM = 3;
const DONE_MS = 1400;
const MAX_MARKS = 12;

/** '30 s por repe · 10 s para colocarte'. */
export function timedSummary({ seconds, rest }) {
  const work = `${formatSeconds(seconds)} por repe`;
  return rest ? `${work} · ${formatSeconds(rest)} para colocarte` : work;
}

/** Una marca por repe, rellena al terminarla. Con muchas no caben y se omiten. */
function createMarks(reps) {
  const marks = reps > 1 && reps <= MAX_MARKS ? Array.from({ length: reps }, () => h('span', { class: 'timed-mark' })) : [];
  const el = h('div', { class: 'timed-marks', attrs: { 'aria-hidden': 'true' } }, marks);
  const paint = ({ phase, completed }) => marks.forEach((mark, index) => {
    mark.classList.toggle('is-done', index < completed);
    mark.classList.toggle('is-current', index === completed && phase === 'work');
  });
  return { el, paint };
}

/**
 * Crea el cronómetro, ya en marcha (llamar dentro de un toque, por el sonido).
 * `onSaved` se llama con el registro guardado, tras enseñar que está hecho; debe cerrar la pantalla.
 */
export function createTimedScreen(app, { exerciseId, routineId, reps, onSaved }) {
  const exercise = getExercise(app.state, exerciseId);
  const { seconds, rest } = exercise.timed;
  const plan = { reps, seconds, rest };
  const date = app.today();
  let run = createRun({ date, routineId, type: exerciseId, minutes: planMs(plan) / 60000, now: Date.now() });
  let status = 'running';
  let interval = null;
  let closeTimer = null;
  let destroyed = false;
  let phaseKey = '';
  let counted = 0;

  const screenLock = createScreenLock(() => status === 'running' && !destroyed);
  const cue = (kind) => {
    if (app.state.settings.timerSound) playCue(kind);
  };

  // ---- Elementos ----
  const ring = createRing();
  const clock = h('div', { class: 'cardio-clock' });
  const label = h('div', { class: 'cardio-goal', attrs: { 'aria-live': 'polite' } });
  const check = h('div', { class: 'cardio-check' }, icon('check', 88));
  const savedText = h('div', { class: 'cardio-saved' });
  const marks = createMarks(reps);
  const center = h('div', { class: 'cardio-center' }, clock, label, check, savedText);
  const stage = h('div', { class: 'cardio-stage' }, h('div', { class: 'cardio-ring' }, ring.svg, center), marks.el);
  const stopButton = actionButton('cardio-gray', stop);
  stopButton.textContent = 'Terminar';
  const mainButton = actionButton('cardio-orange', togglePause);
  const actions = h('div', { class: 'cardio-actions' }, stopButton, mainButton);
  const bar = navBar({
    left: [glassButton({ icon: 'chevron-left', label: 'Volver', onTap: () => app.nav.pop() })],
    title: exercise.name,
  });
  const el = h('div', { class: 'screen cardio-screen timed-screen' }, bar, h('div', { class: 'cardio-body' }, stage, h('div', { class: 'cardio-dock' }, actions)));
  el.style.setProperty('--timer', getRoutine(app.state, routineId).color);

  // ---- Pintado ----
  function paint(now) {
    const current = phaseAt(plan, elapsedOf(run, now));
    const key = `${current.phase}${current.rep}`;
    const changed = key !== phaseKey;
    if (changed) enterPhase(current, key);
    clock.textContent = formatClock(current.remaining);
    ring.paint(current.remaining / current.duration, !changed && status === 'running');
    if (current.phase === 'rest') countDown(current.remaining);
  }

  function enterPhase(current, key) {
    const first = phaseKey === '';
    phaseKey = key;
    counted = 0;
    const working = current.phase === 'work';
    el.dataset.phase = current.phase;
    label.textContent = working ? `Repe ${current.rep} de ${reps}` : 'Colócate';
    ring.label(`${label.textContent}. ${formatSeconds(working ? seconds : rest)}`);
    marks.paint(current);
    if (first && !working) return;
    cue(current.phase);
    haptic('medium');
  }

  /** Últimos segundos para colocarse: un toque corto por segundo. */
  function countDown(remaining) {
    const left = Math.ceil(remaining / 1000);
    if (left > COUNT_FROM || left === counted || left >= rest) return;
    counted = left;
    cue('count');
  }

  function setStatus(next) {
    status = next;
    el.dataset.status = status;
    mainButton.textContent = status === 'paused' ? 'Seguir' : 'Pausar';
    const done = status === 'done';
    for (const node of [clock, label]) node.hidden = done;
    for (const node of [check, savedText]) node.hidden = !done;
    actions.hidden = done;
    clearInterval(interval);
    if (status === 'running') {
      interval = setInterval(tick, TICK_MS);
      screenLock.acquire();
    } else {
      screenLock.release();
    }
  }

  function tick() {
    if (status !== 'running') return;
    const now = Date.now();
    if (isComplete(run, now)) finish(reps);
    else paint(now);
  }

  // ---- Acciones ----
  function togglePause() {
    const now = Date.now();
    // Tras una llamada o un bloqueo, este toque recupera el sonido.
    unlockSound();
    if (status === 'running' && isComplete(run, now)) {
      finish(reps);
      return;
    }
    haptic('medium');
    run = status === 'running' ? pauseRun(run, now) : resumeRun(run, now);
    setStatus(status === 'running' ? 'paused' : 'running');
    paint(now);
  }

  /** «Terminar» antes de tiempo: guarda las repes completas. */
  function stop() {
    const now = Date.now();
    const completed = isComplete(run, now) ? reps : phaseAt(plan, elapsedOf(run, now)).completed;
    if (completed) {
      finish(completed);
      return;
    }
    haptic('light');
    toast('Ninguna repe completa: no se ha guardado', { icon: 'x' });
    app.nav.pop();
  }

  function finish(completed) {
    if (status === 'done') return;
    saveLog(app.state, { exerciseId, date, kg: 0, reps: completed, seconds, routineId });
    app.commit();
    savedText.textContent = formatLog({ kg: 0, reps: completed, seconds });
    marks.paint({ phase: 'done', completed });
    el.dataset.phase = 'work';
    setStatus('done');
    ring.paint(1, false);
    ring.label(`Hecho: ${savedText.textContent}`);
    cue('done');
    haptic('success');
    if (!prefersReducedMotion()) {
      const easing = getComputedStyle(el).getPropertyValue('--spring-bouncy').trim() || 'ease-out';
      check.animate([{ opacity: 0, transform: 'scale(0.5)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 600, easing });
    }
    closeTimer = setTimeout(close, DONE_MS);
  }

  /** Si justo se está volviendo con el dedo, espera a que acabe el gesto. */
  function close() {
    if (app.nav.busy) closeTimer = setTimeout(close, TICK_MS);
    else onSaved();
  }

  function onVisibility() {
    if (document.visibilityState !== 'visible' || status !== 'running') return;
    unlockSound();
    tick();
    if (status === 'running') screenLock.acquire();
  }

  document.addEventListener('visibilitychange', onVisibility);
  unlockSound();
  setStatus('running');
  paint(Date.now());

  return {
    el,
    destroy() {
      destroyed = true;
      clearInterval(interval);
      clearTimeout(closeTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      screenLock.release();
      restSound();
    },
  };
}
