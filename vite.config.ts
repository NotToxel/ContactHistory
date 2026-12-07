import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tauriConfig from './src-tauri/tauri.conf.json';

const devUrl = new URL(tauriConfig.build.devUrl);

export default defineConfig({
  plugins: [svelte()],
  server: { port: Number(devUrl.port), strictPort: true },
  clearScreen: false,
});
