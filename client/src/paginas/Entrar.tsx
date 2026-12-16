import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { enviarCodigo, esCorreoUsfq, MENSAJE_DOMINIO, verificarCodigo } from '../api/cuenta';
import { Boton } from '../componentes/Boton/Boton';
import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import { CompletarPerfil } from '../componentes/cuenta/CompletarPerfil';
import estilos from '../componentes/cuenta/Cuenta.module.css';
import { EstadoCuenta } from '../componentes/cuenta/EstadoCuenta';
import { useSesion } from '../estado/Sesion';
import { rutaSegura } from '../utils/rutas';
import paginas from './Catalogo.module.css';
import { useTituloDocumento } from './useTituloDocumento';

export const ESPERA_REENVIO_S = 60;

const mensajeDe = (e: unknown, porDefecto: string) =>
  e instanceof Error && 'paraLaPersona' in e ? e.message : porDefecto;

export function Entrar() {
  useTituloDocumento('Entrar');
  const [parametros] = useSearchParams();
  // Sin ?volver= o con uno inseguro, quien entra va al catálogo (CA-1.2).
  const destino = rutaSegura(parametros.get('volver'), '/catalogo');
  const { usuario, perfil, cargando, recargarPerfil } = useSesion();

  const [paso, setPaso] = useState<'correo' | 'codigo'>('correo');
  const [correo, setCorreo] = useState('');
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [espera, setEspera] = useState(0);
  const campoCodigo = useRef<HTMLInputElement>(null);

  // Cuenta regresiva para «Enviar otro código».
  useEffect(() => {
    if (espera <= 0) return;
    const t = window.setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [espera]);

  async function pedirCodigo() {
    setError(null);
    if (!esCorreoUsfq(correo)) {
      setError(MENSAJE_DOMINIO); // aviso antes de llamar a Supabase (CA-1.1)
      return;
    }
    setOcupado(true);
    try {
      await enviarCodigo(correo);
      setPaso('codigo');
      setCodigo('');
      setEspera(ESPERA_REENVIO_S);
      window.setTimeout(() => campoCodigo.current?.focus(), 0);
    } catch (e) {
      setError(mensajeDe(e, 'No pudimos enviar el código. Inténtalo de nuevo.'));
    } finally {
      setOcupado(false);
    }
  }

  async function verificar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setOcupado(true);
    try {
      // Con éxito, Supabase avisa la nueva sesión (onAuthStateChange) y
      // ProveedorSesion carga el perfil; esta pantalla pasa sola al estado de la cuenta.
      await verificarCodigo(correo, codigo);
    } catch (e) {
      setError(mensajeDe(e, 'El código no es correcto o ya venció. Revísalo o pide uno nuevo.'));
      campoCodigo.current?.focus();
    } finally {
      setOcupado(false);
    }
  }

  // --- Ya hay sesión: completar datos o mostrar el estado de la cuenta (CA-1.2) ---
  if (usuario) {
    if (cargando) return <Esqueleto etiqueta="Cargando tu cuenta…" />;
    if (!perfil) {
      return (
        <div className={paginas.pagina}>
          <h1 className={paginas.titulo}>Tu cuenta</h1>
          <MensajeError mensaje="No pudimos cargar tu cuenta. Inténtalo de nuevo." onReintentar={() => void recargarPerfil()} />
        </div>
      );
    }
    // CA-1.6: una cuenta rechazada o deshabilitada ve su motivo ANTES que cualquier formulario.
    if (perfil.estado === 'rechazado' || perfil.estado === 'deshabilitado') {
      return (
        <div className={paginas.pagina}>
          <h1 className={paginas.titulo}>Tu cuenta</h1>
          <EstadoCuenta perfil={perfil} />
        </div>
      );
    }
    if (!perfil.nombre?.trim()) {
      return (
        <div className={paginas.pagina}>
          <h1 className={paginas.titulo}>Bienvenido a COCOA</h1>
          <CompletarPerfil idUsuario={perfil.id} alGuardar={recargarPerfil} />
        </div>
      );
    }
    if (perfil.estado === 'habilitado') return <Navigate to={destino} replace />;
    return (
      <div className={paginas.pagina}>
        <h1 className={paginas.titulo}>Tu cuenta</h1>
        <EstadoCuenta perfil={perfil} alActualizar={recargarPerfil} />
      </div>
    );
  }

  // --- Sin sesión: correo y código ---
  return (
    <div className={paginas.pagina}>
      {/* Foto decorativa (entrar.jpg como fondo CSS): sin contenido ni foco. */}
      <div className={estilos.fotoEntrar} aria-hidden="true" />
      <header className={paginas.cabecera}>
        <h1 className={paginas.titulo}>Entrar o registrarte</h1>
        <p className={paginas.bajada}>Con tu correo USFQ, sin contraseñas.</p>
      </header>

      {paso === 'correo' ? (
        <form className={estilos.formulario} noValidate onSubmit={(e) => { e.preventDefault(); void pedirCodigo(); }}>
          <div className={estilos.campo}>
            <label className={estilos.etiqueta} htmlFor="entrar-correo">Correo USFQ</label>
            <input id="entrar-correo" className={estilos.entrada} type="email" autoComplete="email"
              inputMode="email" placeholder="nombre@estud.usfq.edu.ec" value={correo}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'entrar-error' : 'entrar-ayuda'}
              onChange={(e) => setCorreo(e.target.value)} />
            <p id="entrar-ayuda" className={estilos.ayuda}>Te enviaremos un código de 6 dígitos.</p>
            {error && <p id="entrar-error" className={estilos.errorCampo} role="alert">{error}</p>}
          </div>
          <div><Boton type="submit" cargando={ocupado} textoCargando="Enviando código…">Enviar código</Boton></div>
        </form>
      ) : (
        <form className={estilos.formulario} noValidate onSubmit={verificar}>
          <p>Te enviamos un código a <strong>{correo.trim().toLowerCase()}</strong>. Vence en 10 minutos.</p>
          <div className={estilos.campo}>
            <label className={estilos.etiqueta} htmlFor="entrar-codigo">Código de 6 dígitos</label>
            <input id="entrar-codigo" ref={campoCodigo} className={`${estilos.entrada} ${estilos.codigo}`}
              inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'entrar-error' : undefined}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))} />
            {error && <p id="entrar-error" className={estilos.errorCampo} role="alert">{error}</p>}
          </div>
          <div><Boton type="submit" cargando={ocupado} textoCargando="Verificando…">Verificar y entrar</Boton></div>
          <div className={estilos.secundarias}>
            <button type="button" className={estilos.enlaceBoton} disabled={espera > 0 || ocupado}
              onClick={() => void pedirCodigo()}>
              {espera > 0 ? `Enviar otro código en ${espera} s` : 'Enviar otro código'}
            </button>
            <button type="button" className={estilos.enlaceBoton} disabled={ocupado}
              onClick={() => { setPaso('correo'); setError(null); setCodigo(''); }}>
              Cambiar correo
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
