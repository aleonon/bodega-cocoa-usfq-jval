import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import { CompletarPerfil } from '../componentes/cuenta/CompletarPerfil';
import estilos from '../componentes/cuenta/Cuenta.module.css';
import { EstadoCuenta } from '../componentes/cuenta/EstadoCuenta';
import { useSesion } from '../estado/Sesion';
import paginas from './Catalogo.module.css';
import { useTituloDocumento } from './useTituloDocumento';

const TIPOS = { estudiante: 'Estudiante', docente_personal: 'Docente o personal', administrador: 'Administrador' };

/** Datos y estado de la propia cuenta. Ruta protegida (RequiereSesion). */
export function MiCuenta() {
  useTituloDocumento('Mi cuenta');
  const { perfil, cargando, recargarPerfil } = useSesion();
  if (cargando) return <Esqueleto etiqueta="Cargando tu cuenta…" />;
  if (!perfil) {
    return <MensajeError mensaje="No pudimos cargar tu cuenta. Inténtalo de nuevo." onReintentar={() => void recargarPerfil()} />;
  }
  return (
    <div className={paginas.pagina}>
      <h1 className={paginas.titulo}>Mi cuenta</h1>
      {/* CA-1.6: con cuenta rechazada o deshabilitada, el motivo va primero */}
      {(perfil.estado === 'rechazado' || perfil.estado === 'deshabilitado') && (
        <EstadoCuenta perfil={perfil} />
      )}
      {perfil.nombre?.trim() ? (
        <dl className={estilos.datos}>
          <dt>Nombre</dt><dd>{perfil.nombre}</dd>
          <dt>Correo</dt><dd>{perfil.correo}</dd>
          <dt>Carrera o área</dt><dd>{perfil.carrera || '—'}</dd>
          <dt>Tipo de cuenta</dt><dd>{TIPOS[perfil.tipo]}</dd>
        </dl>
      ) : perfil.estado !== 'rechazado' && perfil.estado !== 'deshabilitado' ? (
        <CompletarPerfil idUsuario={perfil.id} alGuardar={recargarPerfil} />
      ) : null}
      {perfil.estado !== 'rechazado' && perfil.estado !== 'deshabilitado' && (
        <EstadoCuenta perfil={perfil} alActualizar={recargarPerfil} />
      )}
    </div>
  );
}
