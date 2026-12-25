// cardio.js — pantalla de cardio: cronómetro con anillo (CONTRATO §13).
import { h, navBar, glassButton, pillButton, pressable, compactStepper, toast, prefersReducedMotion } from '../ui.js';
import { icon } from '../icons.js';
import { haptic } from '../haptics.js';
import { CONFIG, cardioType, cardioOn, saveCardio, deleteCardio } from '../logic.js';
import { createRun, elapsedOf, remainingOf, isComplete, pauseRun, resumeRun, loadRun, saveRun, clearRun, formatClock } from '../cardio-timer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_SIZE = 280;
const RING_STROKE = 10;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const TICK_MS = 250;
const MINUTE_MS = 60000;

/** Crea un nodo SVG con sus atributos. */
function svgNode(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, String(value));
  }
  return node;
}

/** Anillo de progreso. `paint` recibe la fracción que queda (0–1). */
function createRing() {
  const circle = (className) => svgNode('circle', {
    class: className,
    cx: RING_SIZE / 2,
    cy: RING_SIZE / 2,
    r: RING_RADIUS,
    fill: 'none',
    'stroke-width': RING_STROKE,
  });
  const svg = svgNode('svg', { class: 'cardio-ring-svg', viewBox: `0 0 ${RING_SIZE} ${RING_SIZE}`, role: 'img' });
  const progress = circle('cardio-progress');
  progress.setAttribute('stroke-dasharray', String(RING_LENGTH));
  svg.append(circle('cardio-track'), progress);

  function paint(fraction, smooth) {
    progress.classList.toggle('is-smooth', smooth);
    progress.style.strokeDashoffset = String(RING_LENGTH * (1 - fraction));
    // Sin nada que mostrar, el extremo redondeado dejaría un punto.
    progress.style.visibility = fraction > 0 ? 'visible' : 'hidden';
  }

  return { svg, paint, label: (text) => svg.setAttribute('aria-label', text) };
}

/** Mantiene la pantalla encendida mientras `wanted()` sea cierto. */
function createScreenLock(wanted) {
  let lock = null;
  let pending = false;

  async function acquire() {
    if (pending || (lock && !lock.released)) return;
    pending = true;
    try {
      const next = await navigator.wakeLock?.request('screen');
      // Mientras llegaba la respuesta puede haber cambiado el estado.
      if (wanted()) lock = next;
      else await next?.release();
    } catch {
      // Sin permiso o sin batería: el cronómetro funciona igual.
    } finally {
      pending = false;
    }
  }

  function release() {
    lock?.release().catch(() => {});
    lock = null;
  }

  return { acquire, release };
}

/** Crea la pantalla de cardio. */
export function createCardioScreen(app, { routineId }) {
  const settings = app.state.settings.cardio;
  let type = settings.type;
  let minutes = settings.minutes;
  let run = null;
  let savedDate = null;
  let status = 'ready';
  let interval = null;
  let destroyed = false;

  const screenLock = createScreenLock(() => status === 'running' && !destroyed);

  // ---- Elementos ----
  const ring = createRing();
  const clock = h('div', { class: 'cardio-clock' });
  const goal = h('div', { class: 'cardio-goal' });
  const check = h('div', { class: 'cardio-check' }, icon('check', 88));
  const savedMinutes = h('div', { class: 'cardio-saved' });
  const center = h('div', { class: 'cardio-center' }, clock, goal, check, savedMinutes);
  const stepper = compactStepper({
    value: minutes,
    step: CONFIG.CARDIO_STEP,
    min: CONFIG.CARDIO_MIN,
    max: CONFIG.CARDIO_MAX,
    format: (value) => `${value} min`,
    ariaName: 'minutos de cardio',
    onChange: (value) => {
      minutes = value;
      render();
    },
  });
  const slot = h('div', { class: 'cardio-slot' }, stepper.el);
  const stage = h('div', { class: 'cardio-stage' }, h('div', { class: 'cardio-ring' }, ring.svg, center), slot);

  const actionButton = (tone, onClick) => pressable(h('button', { class: `cardio-action ${tone}`, attrs: { type: 'button' }, onClick }));
  const grayButton = actionButton('cardio-gray', onGray);
  const orangeButton = actionButton('cardio-orange', onOrange);
  const actions = h('div', { class: 'cardio-actions' }, grayButton, orangeButton);
  const removeButton = pressable(h('button', { class: 'cardio-remove', text: 'Quitar', attrs: { type: 'button' }, onClick: remove }));
  const okButton = pillButton({
    text: 'Listo',
    onTap: () => {
      haptic('light');
      app.nav.pop();
    },
  });
  const finished = h('div', { class: 'cardio-finished' }, removeButton, okButton);
  const dock = h('div', { class: 'cardio-dock' }, actions, finished);

  const bar = navBar({
    left: [glassButton({ icon: 'chevron-left', label: 'Volver', onTap: () => app.nav.pop() })],
    title: cardioType(type).name,
  });
  const el = h('div', { class: 'screen cardio-screen' }, bar, h('div', { class: 'cardio-body' }, stage, dock));

  // ---- Pintado ----
  function targetMs() {
    return (run ? run.minutes : minutes) * MINUTE_MS;
  }

  function remainingMs() {
    return run ? remainingOf(run, Date.now()) : targetMs();
  }

  function paintTime(smooth) {
    if (status === 'done') {
      ring.paint(1, false);
      return;
    }
    const remaining = remainingMs();
    clock.textContent = formatClock(remaining);
    ring.paint(remaining / targetMs(), smooth);
  }

  function ringText() {
    if (status === 'done') return `Cardio completado: ${minutes} minutos`;
    const time = formatClock(remainingMs());
    if (status === 'running') return `En marcha: quedan ${time}`;
    if (status === 'paused') return `En pausa: quedan ${time}`;
    return `Preparado: ${minutes} minutos`;
  }

  /** Actualiza toda la pantalla tras un cambio de estado. */
  function render() {
    const done = status === 'done';
    el.dataset.status = status;
    bar.setTitle(cardioType(type).name);
    goal.textContent = `de ${minutes} min`;
    savedMinutes.textContent = `${minutes} min`;
    clock.hidden = done;
    goal.hidden = done;
    check.hidden = !done;
    savedMinutes.hidden = !done;
    stepper.el.hidden = status !== 'ready';
    actions.hidden = done;
    finished.hidden = !done;
    grayButton.textContent = status === 'ready' ? 'Ya hecho' : 'Terminar';
    orangeButton.textContent = { ready: 'Empezar', running: 'Pausar', paused: 'Seguir', done: '' }[status];
    paintTime(false);
    ring.label(ringText());
  }

  // ---- Estados ----
  function setStatus(next) {
    status = next;
    syncTimer();
    render();
  }

  /** Intervalo y pantalla encendida solo en marcha. */
  function syncTimer() {
    clearInterval(interval);
    interval = null;
    if (status === 'running') {
      interval = setInterval(tick, TICK_MS);
      screenLock.acquire();
    } else {
      screenLock.release();
    }
  }

  function tick() {
    if (status !== 'running') return;
    if (isComplete(run, Date.now())) {
      complete();
      return;
    }
    paintTime(true);
  }

  function animateCheck() {
    if (prefersReducedMotion()) return;
    const easing = getComputedStyle(el).getPropertyValue('--spring-bouncy').trim() || 'ease-out';
    check.animate(
      [{ opacity: 0, transform: 'scale(0.5)' }, { opacity: 1, transform: 'scale(1)' }],
      { duration: 600, easing },
    );
  }

  /** Guarda el registro, cierra la sesión y pasa a «hecho». */
  function saveAndFinish({ date, savedType, savedTime }) {
    const record = saveCardio(app.state, { date, type: savedType, minutes: savedTime });
    run = null;
    clearRun();
    savedDate = record.date;
    type = record.type;
    minutes = record.minutes;
    setStatus('done');
    app.commit();
    animateCheck();
  }

  /** Tiempo cumplido. Al vaciar `run` no puede ejecutarse dos veces. */
  function complete() {
    if (!run) return;
    haptic('success');
    saveAndFinish({ date: run.date, savedType: run.type, savedTime: run.minutes });
  }

  function reset() {
    run = null;
    clearRun();
    savedDate = null;
    stepper.setValue(minutes);
    setStatus('ready');
  }

  // ---- Acciones ----
  function start() {
    run = createRun({ date: app.today(), routineId, type, minutes, now: Date.now() });
    saveRun(run);
    setStatus('running');
  }

  function pause() {
    const now = Date.now();
    if (isComplete(run, now)) {
      complete();
      return;
    }
    run = pauseRun(run, now);
    saveRun(run);
    setStatus('paused');
  }

  function resume() {
    run = resumeRun(run, Date.now());
    saveRun(run);
    setStatus('running');
  }

  function markDone() {
    saveAndFinish({ date: app.today(), savedType: type, savedTime: minutes });
  }

  /** «Terminar» antes de tiempo: guarda lo hecho si llega a un minuto. */
  function stopEarly() {
    const now = Date.now();
    if (isComplete(run, now)) {
      complete();
      return;
    }
    const elapsed = elapsedOf(run, now);
    if (elapsed < MINUTE_MS) {
      reset();
      toast('Menos de 1 minuto: no se ha guardado', { icon: 'x' });
      return;
    }
    saveAndFinish({ date: run.date, savedType: run.type, savedTime: Math.max(1, Math.round(elapsed / MINUTE_MS)) });
  }

  function onGray() {
    haptic('light');
    if (status === 'ready') markDone();
    else if (status !== 'done') stopEarly();
  }

  function onOrange() {
    haptic('medium');
    if (status === 'ready') start();
    else if (status === 'running') pause();
    else if (status === 'paused') resume();
  }

  function remove() {
    haptic('light');
    deleteCardio(app.state, savedDate);
    type = app.state.settings.cardio.type;
    minutes = app.state.settings.cardio.minutes;
    reset();
    app.commit();
  }

  function onVisibility() {
    if (document.visibilityState !== 'visible' || status !== 'running') return;
    tick();
    // tick puede haber completado la sesión.
    if (status === 'running') screenLock.acquire();
  }

  // ---- Estado inicial ----
  function restore() {
    const loaded = loadRun(app.today(), Date.now());
    if (loaded) {
      run = loaded;
      type = run.type;
      minutes = run.minutes;
      // Si ya se cumplió, `tick` la completa al mostrarse la pantalla.
      setStatus(run.startedAt === null && !isComplete(run, Date.now()) ? 'paused' : 'running');
      return;
    }
    const record = cardioOn(app.state, app.today());
    if (record) {
      savedDate = record.date;
      type = record.type;
      minutes = record.minutes;
      setStatus('done');
      return;
    }
    setStatus('ready');
  }

  document.addEventListener('visibilitychange', onVisibility);
  restore();

  return {
    el,
    onShow() {
      tick();
    },
    destroy() {
      destroyed = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      screenLock.release();
      // Salir de la pantalla pausa; cerrar la app no pasa por aquí.
      if (status === 'running' && run) {
        run = pauseRun(run, Date.now());
        saveRun(run);
      }
    },
  };
}
