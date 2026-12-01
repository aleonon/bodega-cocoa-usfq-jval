/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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
