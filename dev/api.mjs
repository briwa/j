// `astro dev`: /api/* through the Worker's own handler, with the disk as its store and no
// sign-in. Saves land in posts/ and public/uploads/ straight away.
// Also /pagefind/*, the search index from the last `npm run build` (dist/pagefind/), which
// only a build makes.

import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { handleApi } from '../worker/api.js';
import { disk } from './disk.mjs';

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };

const body = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });

export default function devApi() {
  return {
    name: 'journal-dev-api',
    hooks: {
      'astro:server:setup': ({ server }) => {
        const env = { store: disk(server.config.root) };
        const index = join(server.config.root, 'dist', 'pagefind');

        server.middlewares.use('/pagefind', async (req, res) => {
          const rel = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^[/\\]+/, '');
          if (rel.startsWith('..')) return (res.statusCode = 400), res.end();
          try {
            const data = await readFile(join(index, rel));
            res.setHeader('content-type', TYPES[extname(rel)] ?? 'application/octet-stream');
            res.setHeader('cache-control', 'no-store');
            res.end(data);
          } catch {
            res.statusCode = 404;
            res.end('No search index: run `npm run build` once.');
          }
        });

        server.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith('/api/')) return next();
          try {
            const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
            const request = new Request(new URL(req.url, `http://${req.headers.host}`), {
              method: req.method,
              headers: req.headers,
              ...(hasBody ? { body: await body(req) } : {}),
            });
            const out = await handleApi(request, env);
            res.statusCode = out.status;
            out.headers.forEach((v, k) => k !== 'set-cookie' && res.setHeader(k, v));
            res.end(Buffer.from(await out.arrayBuffer()));
          } catch (e) {
            res.statusCode = 500;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ error: String(e?.message ?? e) }));
          }
        });
      },
    },
  };
}
