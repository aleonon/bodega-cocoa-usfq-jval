import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';

// Fuentes autoalojadas, solo el subconjunto latino (incluye ñ y tildes) y los
// pesos en uso. font-display: swap: no bloquean el render.
import '@fontsource/archivo-black/latin-400.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
// Acento editorial: sustituye a University Roman, sin licencia web (DESIGN.md §3).
import '@fontsource/instrument-serif/latin-400-italic.css';

// Tokens: se importan UNA sola vez, aquí.
import './styles/tokens.css';
import './styles/base.css';

import { rutas } from './rutas';

const raiz = document.getElementById('raiz');
if (!raiz) throw new Error('No se encontró el elemento #raiz en index.html.');

createRoot(raiz).render(
  <StrictMode>
    <RouterProvider router={createBrowserRouter(rutas)} />
  </StrictMode>,
);
