import { defineConfig } from 'astro/config';
import devApi from './dev/api.mjs';

export default defineConfig({
  // Dev only: serves /api/* with the Worker's handler, saving to disk.
  integrations: [devApi()],
});
