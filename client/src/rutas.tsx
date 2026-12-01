import type { RouteObject } from 'react-router-dom';
import { Disposicion } from './componentes/disposicion/Disposicion';
import { NoEncontrada } from './paginas/NoEncontrada';
import { PaginaProvisional } from './paginas/PaginaProvisional';
import { PantallaError } from './paginas/PantallaError';

// Pantallas provisionales: se reemplazan una por una en los siguientes prompts.
export const PANTALLAS = [
  { ruta: '/', titulo: 'Bodega COCOA', descripcion: 'Reserva equipos audiovisuales de COCOA. Menos fricción. Más creación.' },
  { ruta: '/catalogo', titulo: 'Catálogo' },
  { ruta: '/catalogo/:slug', titulo: 'Ficha del equipo' },
  { ruta: '/kits/:slug', titulo: 'Ficha del kit' },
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
      { path: '*', element: <NoEncontrada /> },
    ],
  },
];
