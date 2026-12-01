// Puente entre los botones «Agregar a mi solicitud» y la API del carrito.
// Fase actual: solo llama a agregarAlCarrito() y muestra su mensaje.
// F3 le agrega la lógica de sesión (cuenta habilitada, etc.).
import { useCallback, useState } from 'react';
import { agregarAlCarrito, type ItemCarrito } from '../api/carrito';
import { useAnunciar } from './anunciador';

export function useAgregarAlCarrito() {
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [exito, setExito] = useState(false);
  const anunciar = useAnunciar();

  const agregar = useCallback(async (item: ItemCarrito) => {
    setCargando(true);
    setMensaje(null);
    try {
      const resultado = await agregarAlCarrito(item);
      const texto = resultado.ok ? 'Agregado a tu solicitud.' : resultado.mensaje;
      setExito(resultado.ok);
      setMensaje(texto);
      anunciar(texto);
    } catch {
      const texto = 'No pudimos agregarlo. Inténtalo de nuevo.';
      setExito(false);
      setMensaje(texto);
      anunciar(texto);
    } finally {
      setCargando(false);
    }
  }, [anunciar]);

  return { agregar, cargando, mensaje, exito };
}
