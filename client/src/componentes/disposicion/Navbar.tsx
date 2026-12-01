import { useId, useRef, useState, type KeyboardEvent } from 'react';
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

export function Navbar() {
  const [abierto, setAbierto] = useState(false);
  const botonRef = useRef<HTMLButtonElement>(null);
  const idLista = useId();

  // Escape cierra el menú móvil y devuelve el foco al botón.
  function alPulsarTecla(evento: KeyboardEvent) {
    if (evento.key === 'Escape' && abierto) {
      setAbierto(false);
      botonRef.current?.focus();
    }
  }

  return (
    <header className={estilos.cabecera}>
      <Contenedor>
        <nav aria-label="Principal" className={`glass-surface ${estilos.barra}`} onKeyDown={alPulsarTecla}>
          <Link to="/" className={estilos.marca}>
            Bodega COCOA<span className={estilos.punto} aria-hidden="true">.</span>
          </Link>
          <button
            ref={botonRef}
            type="button"
            className={estilos.botonMenu}
            aria-expanded={abierto}
            aria-controls={idLista}
            onClick={() => setAbierto((v) => !v)}
          >
            {abierto ? 'Cerrar menú' : 'Menú'}
          </button>
          <ul id={idLista} className={estilos.lista} data-abierto={abierto}>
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
