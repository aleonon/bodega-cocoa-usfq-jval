// Único punto de creación del cliente de Supabase. Solo client/src/api/*.ts lo usa.
// Lee ÚNICAMENTE la URL del proyecto y la clave pública (anon / publishable).
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const clavePublica = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

const faltan = [
  !url && 'VITE_SUPABASE_URL',
  !clavePublica && 'VITE_SUPABASE_ANON_KEY',
].filter(Boolean);

if (faltan.length > 0) {
  throw new Error(
    `Falta configurar ${faltan.join(' y ')}. Crea client/.env.local a partir de ` +
      'client/.env.example con la URL del proyecto y la clave pública de Supabase.',
  );
}

if (esClaveSecreta(clavePublica!)) {
  throw new Error(
    'VITE_SUPABASE_ANON_KEY tiene una clave secreta (service_role). ' +
      'En el navegador solo va la clave pública: cámbiala en client/.env.local.',
  );
}

export const supabase = createClient(url!, clavePublica!);

// Detecta claves secretas: el formato nuevo (sb_secret_…) o un JWT con rol service_role.
function esClaveSecreta(clave: string): boolean {
  if (clave.startsWith('sb_secret_')) return true;
  const carga = clave.split('.')[1];
  if (!carga) return false;
  try {
    const json = JSON.parse(atob(carga.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string };
    return json.role === 'service_role';
  } catch {
    return false;
  }
}
