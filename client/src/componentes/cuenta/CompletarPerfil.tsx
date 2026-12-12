import { useState, type FormEvent } from 'react';
import { guardarNombreCarrera, MAX_TEXTO_PERFIL } from '../../api/cuenta';
import { Boton } from '../Boton/Boton';
import estilos from './Cuenta.module.css';

type Props = { idUsuario: string; alGuardar: () => Promise<unknown> | void };

/** Primera vez: nombre y carrera (máx. 120). Solo actualiza esas dos columnas. */
export function CompletarPerfil({ idUsuario, alGuardar }: Props) {
  const [nombre, setNombre] = useState('');
  const [carrera, setCarrera] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setGuardando(true);
    try {
      await guardarNombreCarrera(idUsuario, nombre, carrera);
      await alGuardar();
    } catch (e) {
      setError(e instanceof Error && 'paraLaPersona' in e ? e.message : 'No pudimos guardar tus datos. Inténtalo de nuevo.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className={estilos.formulario} onSubmit={enviar} noValidate>
      <h2 className={estilos.titulo}>Completa tus datos</h2>
      <p className={estilos.ayuda}>COCOA los usa para revisar tu cuenta y tus solicitudes.</p>
      <div className={estilos.campo}>
        <label className={estilos.etiqueta} htmlFor="perfil-nombre">Nombre y apellido</label>
        <input id="perfil-nombre" className={estilos.entrada} autoComplete="name" required
          maxLength={MAX_TEXTO_PERFIL} value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </div>
      <div className={estilos.campo}>
        <label className={estilos.etiqueta} htmlFor="perfil-carrera">Carrera o área</label>
        <input id="perfil-carrera" className={estilos.entrada} required
          maxLength={MAX_TEXTO_PERFIL} value={carrera} onChange={(e) => setCarrera(e.target.value)} />
      </div>
      {error && <p className={estilos.errorCampo} role="alert">{error}</p>}
      <div><Boton type="submit" cargando={guardando} textoCargando="Guardando…">Guardar y continuar</Boton></div>
    </form>
  );
}
