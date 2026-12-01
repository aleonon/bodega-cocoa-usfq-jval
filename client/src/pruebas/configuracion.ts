// Zona horaria del proceso a propósito distinta de Ecuador (UTC+14): así las
// pruebas de fechas demuestran que se usa America/Guayaquil y no la del equipo.
process.env.TZ = 'Pacific/Kiritimati';

import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// jsdom no implementa matchMedia. Las pruebas eligen el ancho con fijarEscritorio().
let escritorio = true;
export function fijarEscritorio(valor: boolean) { escritorio = valor; }
window.matchMedia = (consulta: string) => ({
  matches: consulta.includes('min-width') ? escritorio : !escritorio,
  media: consulta,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
});

afterEach(() => {
  cleanup();
  escritorio = true;
});
