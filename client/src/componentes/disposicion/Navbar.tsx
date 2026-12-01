import { useId, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Contenedor } from './Contenedor';
import estilos from './Navbar.module.css';

const ENLACES = [
  { a: '/catalogo', texto: 'Catálogo' },
  { a: '/mis-solicitudes', texto: 'Mis solicitudes' },
  { a: '/carrito', texto: 'Carrito' },
  { a: '/mi-cuenta', texto: 'Mi cuenta' },
  { a: '/entrar', texto: 'Entrar' },
];

// Mismo punto de quiebre que Navbar.module.css (--breakpoint-nav).
const CONSULTA_ESCRITORIO = '(min-width: 64em)';

function suscribir(avisar: () => void) {
  const consulta = window.matchMedia(CONSULTA_ESCRITORIO);
  consulta.addEventListener('change', avisar);
  return () => consulta.removeEventListener('change', avisar);
}

/** true en pantallas anchas, donde la navegación se muestra completa. */
function useEsEscritorio() {
  return useSyncExternalStore(suscribir, () => window.matchMedia(CONSULTA_ESCRITORIO).matches, () => true);
}

export function Navbar() {
  const [abierto, setAbierto] = useState(false);
  const esEscritorio = useEsEscritorio();
  const botonRef = useRef<HTMLButtonElement>(null);
  const idLista = useId();
  const menuAbierto = abierto && !esEscritorio;

  // Escape cierra el menú móvil y devuelve el foco al botón.
  function alPulsarTecla(evento: KeyboardEvent) {
    if (evento.key === 'Escape' && menuAbierto) {
      setAbierto(false);
      botonRef.current?.focus();
    }
  }

  // Si el foco sale de la navegación (Tab o clic fuera), el menú se cierra.
  function alPerderFoco(evento: FocusEvent<HTMLElement>) {
    if (menuAbierto && !evento.currentTarget.contains(evento.relatedTarget as Node | null)) {
      setAbierto(false);
    }
  }

  return (
    <header className={estilos.cabecera}>
      <Contenedor>
        <nav aria-label="Principal" className={`glass-surface ${estilos.barra}`}
          onKeyDown={alPulsarTecla} onBlur={alPerderFoco}>
          <Link to="/" className={estilos.marca}>
            Bodega COCOA<span className={estilos.punto} aria-hidden="true">.</span>
          </Link>
          <button
            ref={botonRef}
            type="button"
            className={estilos.botonMenu}
            aria-expanded={menuAbierto}
            aria-controls={idLista}
            onClick={() => setAbierto((v) => !v)}
          >
            Menú
          </button>
          {/* En móvil, con el menú cerrado, `hidden` saca los enlaces del orden de tabulación. */}
          <ul id={idLista} className={estilos.lista} data-abierto={menuAbierto} hidden={!esEscritorio && !menuAbierto}>
            {ENLACES.map((e) => (
              <li key={e.a}>
                <NavLink to={e.a} className={estilos.enlace} onClick={() => setAbierto(false)}>
                  {e.texto}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </Contenedor>
    </header>
  );
}
