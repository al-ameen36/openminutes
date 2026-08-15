import { defineConfig } from 'vite';
import viteReact from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import { nitro } from 'nitro/vite';

export default defineConfig({
  server: {
    port: 3000,
    // Flutterwave posts webhooks to the ngrok tunnel during local testing;
    // Vite blocks hosts not on this list (DNS-rebinding guard). The leading
    // dot matches any *.ngrok-free.app subdomain.
    allowedHosts: ['.ngrok-free.app'],
  },
  resolve: {
    tsconfigPaths: true,
  },
  optimizeDeps: {
    include: ['use-sync-external-store/shim/with-selector'],
  },
  plugins: [
    tailwindcss(),
    tanstackStart({
      srcDirectory: 'src',
    }),
    viteReact(),
    nitro(),
  ],
});
