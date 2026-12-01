import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/target/**', '**/verification/artifacts/**', '**/test-results/**', '**/dist/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_'],
});
