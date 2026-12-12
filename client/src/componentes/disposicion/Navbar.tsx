import { useId, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAviso } from '../../estado/avisos';
import { equipos, textoContador, useCarrito } from '../../estado/Carrito';
import { useSesion } from '../../estado/Sesion';
import { Contenedor } from './Contenedor';
import estilos from './Navbar.module.css';

const ENLACES = [
  { a: '/catalogo', texto: 'Catálogo' },
  { a: '/mis-solicitudes', texto: 'Mis solicitudes' },
  { a: '/carrito', texto: 'Carrito' },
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

/** Ícono decorativo del enlace «Carrito»: el nombre accesible lo da el texto. */
function IconoCarrito() {
  return (
    <svg className={estilos.icono} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2" />
      <circle cx="9.5" cy="19" r="1.3" />
      <circle cx="17" cy="19" r="1.3" />
    </svg>
  );
}

export function Navbar() {
  const { usuario, perfil, esAdmin, salir } = useSesion();
  const navegar = useNavigate();
  const aviso = useAviso();
  const [abierto, setAbierto] = useState(false);
  const esEscritorio = useEsEscritorio();
  const botonRef = useRef<HTMLButtonElement>(null);
  const idLista = useId();
  const menuAbierto = abierto && !esEscritorio;
  // CA-7.1: equipos en el carrito, solo con cuenta habilitada (el contador ya es 0 si no).
  const { contador } = useCarrito();
  const numero = textoContador(contador);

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
            aria-label={numero && !menuAbierto ? `Menú, ${equipos(contador)} en el carrito` : undefined}
            onClick={() => setAbierto((v) => !v)}
          >
            Menú
            {numero && !menuAbierto && <span className={estilos.contador} aria-hidden="true">{numero}</span>}
          </button>
          {/* En móvil, con el menú cerrado, `hidden` saca los enlaces del orden de tabulación. */}
          <ul id={idLista} className={estilos.lista} data-abierto={menuAbierto} hidden={!esEscritorio && !menuAbierto}>
            {ENLACES.map((e) => (
              <li key={e.a}>
                <NavLink to={e.a} className={estilos.enlace} onClick={() => setAbierto(false)}
                  aria-label={e.a === '/carrito' && numero ? `Carrito, ${equipos(contador)}` : undefined}>
                  {e.a === '/carrito' && <IconoCarrito />}
                  {e.texto}
                  {e.a === '/carrito' && numero && <span className={estilos.contador} aria-hidden="true">{numero}</span>}
                </NavLink>
              </li>
            ))}
            {esAdmin && (
              <li>
                <NavLink to="/admin" className={estilos.enlace} onClick={() => setAbierto(false)}>Administración</NavLink>
              </li>
            )}
            {usuario ? (
              <>
                <li>
                  <NavLink to="/mi-cuenta" className={estilos.enlace} onClick={() => setAbierto(false)}
                    aria-label={`${perfil?.nombre || usuario.correo}, mi cuenta`}>
                    <span className={estilos.nombre}>{perfil?.nombre || usuario.correo}</span>
                  </NavLink>
                </li>
                <li>
                  <button type="button" className={estilos.enlace}
                    onClick={async () => {
                      setAbierto(false);
                      try {
                        const completo = await salir();
                        if (!completo) aviso({ texto: 'Cerramos tu sesión en este equipo. Si usas otros, ciérrala también allí.' });
                        navegar('/');
                      } catch (e) {
                        aviso({ texto: e instanceof Error && 'paraLaPersona' in e ? e.message : 'No pudimos cerrar tu sesión. Inténtalo de nuevo.' });
                      }
                    }}>
                    Salir
                  </button>
                </li>
              </>
            ) : (
              <li>
                <NavLink to="/entrar" className={estilos.enlace} onClick={() => setAbierto(false)}>Entrar</NavLink>
              </li>
            )}
          </ul>
        </nav>
      </Contenedor>
    </header>
  );
}
