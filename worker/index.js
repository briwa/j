// Cloudflare entry. Only /api/* reaches it (run_worker_first in wrangler.jsonc); everything
// else is the built site, served from dist/. Cloudflare Access stands in front of all of it.
import { handleApi } from './api.js';

export default {
  fetch(request, env) {
    return handleApi(request, env);
  },
};
