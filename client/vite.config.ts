/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        // Librerías en chunks propios: el paquete principal baja de 500 kB (sin el
        // aviso de Vite) y, como sus nombres llevan hash, el navegador puede
        // reutilizarlos entre despliegues mientras la librería no cambie.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/pruebas/configuracion.ts'],
    // Las pruebas NUNCA usan el proyecto real: estos valores falsos pisan client/.env.local.
    env: {
      VITE_SUPABASE_URL: 'https://pruebas.invalid',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_pruebas',
    },
  },
});
