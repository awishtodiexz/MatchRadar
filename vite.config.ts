import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/target/**', '**/verification/artifacts/**', '**/test-results/**', '**/dist/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_'],
});
