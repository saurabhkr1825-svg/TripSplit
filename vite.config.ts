import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normId = id.replace(/\\/g, '/');
          if (!normId.includes('node_modules')) return undefined;
          if (
            normId.includes('node_modules/react/') ||
            normId.includes('node_modules/react-dom/') ||
            normId.includes('node_modules/react-router') ||
            normId.includes('node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (normId.includes('node_modules/leaflet') || normId.includes('node_modules/react-leaflet')) {
            return 'leaflet-vendor';
          }
          if (normId.includes('node_modules/@supabase/')) {
            return 'supabase-vendor';
          }
          if (normId.includes('node_modules/lucide-react')) {
            return 'icons-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
