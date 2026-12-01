import type { RouteObject } from 'react-router-dom';
import { Disposicion } from './componentes/disposicion/Disposicion';
import { NoEncontrada } from './paginas/NoEncontrada';
import { PaginaProvisional } from './paginas/PaginaProvisional';
import { PantallaError } from './paginas/PantallaError';

// Pantallas provisionales: se reemplazan una por una en los siguientes prompts.
// El catálogo y sus fichas ya son pantallas reales (abajo).
export const PANTALLAS = [
  { ruta: '/', titulo: 'Bodega COCOA', descripcion: 'Reserva equipos audiovisuales de COCOA. Menos fricción. Más creación.' },
  { ruta: '/entrar', titulo: 'Entrar' },
  { ruta: '/mi-cuenta', titulo: 'Mi cuenta' },
  { ruta: '/carrito', titulo: 'Carrito' },
  { ruta: '/mis-solicitudes', titulo: 'Mis solicitudes' },
  { ruta: '/admin', titulo: 'Panel de administración' },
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
      { path: '*', element: <NoEncontrada /> },
    ],
  },
];
