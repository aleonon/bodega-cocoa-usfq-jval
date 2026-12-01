// Puente entre los botones «Agregar a mi solicitud» y la API del carrito.
// Fase actual: solo llama a agregarAlCarrito() y muestra su mensaje.
// F3 le agrega la lógica de sesión (cuenta habilitada, etc.).
import { useCallback, useState } from 'react';
import { agregarAlCarrito, type ItemCarrito } from '../api/carrito';

export function useAgregarAlCarrito() {
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [exito, setExito] = useState(false);

  const agregar = useCallback(async (item: ItemCarrito) => {
    setCargando(true);
    setMensaje(null);
    try {
      const resultado = await agregarAlCarrito(item);
      setExito(resultado.ok);
      setMensaje(resultado.ok ? 'Agregado a tu solicitud.' : resultado.mensaje);
    } catch {
      setExito(false);
      setMensaje('No pudimos agregarlo. Inténtalo de nuevo.');
    } finally {
      setCargando(false);
    }
  }, []);

  return { agregar, cargando, mensaje, exito };
}
