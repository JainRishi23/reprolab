import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The shop's pages. They are built once into client/dist, and the shop server
// then serves them. One server and one address: that is the single origin the
// agent's browser is allowed to open.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist', emptyOutDir: true },
});
