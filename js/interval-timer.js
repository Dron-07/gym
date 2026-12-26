// interval-timer.js — fases de un ejercicio por tiempo (CONTRATO §16.2). No usa el DOM.
// Cada repe son dos fases: colocarse (`rest`) y aguantar (`work`). El tiempo transcurrido lo lleva
// cardio-timer.js; aquí solo se traduce a «qué toca ahora».

const SECOND_MS = 1000;

/** Duración completa en milisegundos. `plan`: { reps, seconds, rest }. */
export function planMs({ reps, seconds, rest }) {
  return reps * (rest + seconds) * SECOND_MS;
}

/**
 * Fase en la que se está. `rep` empieza en 1; `completed` son las repes terminadas;
 * `remaining` y `duration` son los milisegundos de la fase.
 */
export function phaseAt(plan, elapsedMs) {
  const restMs = plan.rest * SECOND_MS;
  const workMs = plan.seconds * SECOND_MS;
  const completed = Math.floor(elapsedMs / (restMs + workMs));
  if (completed >= plan.reps) {
    return { phase: 'done', rep: plan.reps, completed: plan.reps, remaining: 0, duration: workMs };
  }
  const inside = elapsedMs - completed * (restMs + workMs);
  const isRest = inside < restMs;
  return {
    phase: isRest ? 'rest' : 'work',
    rep: completed + 1,
    completed,
    remaining: isRest ? restMs - inside : restMs + workMs - inside,
    duration: isRest ? restMs : workMs,
  };
}
