import { useState } from 'react';
import estilos from './Catalogo.module.css';

type Props = {
  url: string | null;
  /** Nombre del equipo o kit: el texto alternativo es «Fotografía de <nombre>». */
  nombre: string;
  /** true solo para la imagen principal visible al cargar (sin carga diferida). */
  prioritaria?: boolean;
  /** Dentro de un enlace que ya nombra el equipo: alt vacío para no repetirlo. */
  decorativa?: boolean;
};

/**
 * Foto con espacio reservado. Si no hay foto, o el archivo no carga (por ejemplo,
 * falta en el bucket), muestra el marcador «Fotografía pendiente».
 */
export function Imagen({ url, nombre, prioritaria = false, decorativa = false }: Props) {
  const [fallida, setFallida] = useState<string | null>(null);
  const mostrar = url && fallida !== url;
  return (
    <div className={estilos.marco}>
      {mostrar ? (
        <img
          className={estilos.foto}
          src={url}
          alt={decorativa ? '' : `Fotografía de ${nombre}`}
          width={400}
          height={300}
          loading={prioritaria ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFallida(url)}
        />
      ) : (
        <p className={estilos.pendiente} role={decorativa ? undefined : 'img'}
          aria-label={decorativa ? undefined : `Fotografía pendiente de ${nombre}`}>
          Fotografía pendiente
        </p>
      )}
    </div>
  );
}
