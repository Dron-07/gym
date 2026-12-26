// timer-ui.js — piezas comunes de los cronómetros: cardio (CONTRATO §13) y ejercicios por tiempo (§16).
import { h, pressable } from './ui.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_SIZE = 280;
const RING_STROKE = 10;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** Crea un nodo SVG con sus atributos. */
function svgNode(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, String(value));
  }
  return node;
}

/** Anillo de progreso. `paint` recibe la fracción que queda (0–1). */
export function createRing() {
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
export function createScreenLock(wanted) {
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

/** Botón redondo de un cronómetro. `tone`: 'cardio-gray' o 'cardio-orange' (el del color de la pantalla). */
export const actionButton = (tone, onClick) => pressable(h('button', { class: `cardio-action ${tone}`, attrs: { type: 'button' }, onClick }));
