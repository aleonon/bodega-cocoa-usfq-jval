import type { RouteObject } from 'react-router-dom';
import { Disposicion } from './componentes/disposicion/Disposicion';
import { NoEncontrada } from './paginas/NoEncontrada';
import { PaginaProvisional } from './paginas/PaginaProvisional';
import { PantallaError } from './paginas/PantallaError';
import { RequiereSesion, SoloAdmin } from './componentes/disposicion/Guardas';

// Pantallas provisionales: se reemplazan una por una en los siguientes prompts.
// El catálogo y sus fichas ya son pantallas reales (abajo).
export const PANTALLAS = [
  { ruta: '/', titulo: 'Bodega COCOA', descripcion: 'Reserva equipos audiovisuales de COCOA. Menos fricción. Más creación.' },
] as const;

// Pantallas que piden sesión (E3): carrito y solicitudes propias, con carga diferida.
export const PANTALLAS_CON_SESION = [
  { ruta: '/carrito', titulo: 'Carrito', cargar: async () => (await import('./paginas/Carrito')).Carrito },
  { ruta: '/mis-solicitudes', titulo: 'Mis solicitudes', cargar: async () => (await import('./paginas/MisSolicitudes')).MisSolicitudes },
] as const;

export const rutas: RouteObject[] = [
  {
    element: <Disposicion />,
    // Cualquier error de render o de carga muestra una pantalla en español.
    errorElement: <PantallaError />,
    children: [
      ...PANTALLAS.map((p) => ({
        path: p.ruta,
        element: <PaginaProvisional titulo={p.titulo} descripcion={'descripcion' in p ? p.descripcion : undefined} />,
      })),
      // Carga diferida: estas pantallas usan Supabase. Si falta la configuración,
      // el error cae en PantallaError (en español) en vez de dejar la app en blanco.
      { path: '/catalogo', lazy: async () => ({ Component: (await import('./paginas/Catalogo')).Catalogo }) },
      { path: '/catalogo/:slug', lazy: async () => ({ Component: (await import('./paginas/FichaProducto')).FichaProducto }) },
      { path: '/kits/:slug', lazy: async () => ({ Component: (await import('./paginas/FichaKit')).FichaKit }) },
      ...PANTALLAS_CON_SESION.map((p) => ({
        path: p.ruta,
        lazy: async () => {
          const Pagina = await p.cargar();
          return { Component: () => <RequiereSesion><Pagina /></RequiereSesion> };
        },
      })),
      {
        path: '/admin',
        lazy: async () => {
          const { PaginaAdmin } = await import('./paginas/admin/PaginaAdmin');
          return { Component: () => <SoloAdmin><PaginaAdmin /></SoloAdmin> };
        },
      },
      { path: '/entrar', lazy: async () => ({ Component: (await import('./paginas/Entrar')).Entrar }) },
      {
        path: '/mi-cuenta',
        lazy: async () => {
          const { MiCuenta } = await import('./paginas/MiCuenta');
          return { Component: () => <RequiereSesion><MiCuenta /></RequiereSesion> };
        },
      },
      { path: '*', element: <NoEncontrada /> },
    ],
  },
];
