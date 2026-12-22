// /api: reading and saving entries. The same handler runs on Cloudflare (worker/index.js) and
// in `astro dev` (dev/api.mjs), where `env.store` is the disk and no one needs to sign in.
//
// Deployed, the whole site is behind Cloudflare Access, so every request that reaches the
// Worker is already you. It writes with GITHUB_TOKEN, a fine-grained token for GITHUB_REPO
// alone, which the browser never sees, straight to GITHUB_BRANCH (main).

import { github } from './github.js';
import { HttpError, json } from './util.js';

const POST_PATH = /^posts\/\d{4}-\d{2}-\d{2}(-[\w-]+)?\.md$/;
const IMAGE_PATH = /^public\/uploads\/\d{4}\/\d{2}\/[a-z0-9-]+-[0-9a-f]{8}(\.thumb)?\.(jpe?g|png|gif|webp|avif|heic|heif)$/;

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const post = request.method === 'POST';

  // CSRF: JSON bodies from this origin only, so no other site and no plain form can post here.
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return json({ error: 'Bad origin' }, 403);
    if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Expected JSON' }, 415);
  }

  try {
    if (url.pathname === '/api/me') {
      return json(env.store ? { email: 'local', local: true } : { email: request.headers.get('cf-access-authenticated-user-email') });
    }
    const store = storeFor(env);

    if (url.pathname === '/api/file' && request.method === 'GET') {
      const path = url.searchParams.get('path') ?? '';
      if (!POST_PATH.test(path)) return json({ error: 'Not an entry path' }, 400);
      const file = await store.read(path);
      return file ? json(file) : json({ error: 'Not found' }, 404);
    }

    if (url.pathname === '/api/save' && post) {
      const { path, text, sha = null, images = [], from = null } = await request.json();
      if (!POST_PATH.test(path) || typeof text !== 'string') return json({ error: 'Bad entry' }, 400);
      // A move: the entry's old file, removed in the same commit. The new one must be new.
      if (from && (!POST_PATH.test(from.path) || typeof from.sha !== 'string' || from.path === path || sha !== null)) {
        return json({ error: 'Bad move' }, 400);
      }
      if (!Array.isArray(images) || images.some((i) => !IMAGE_PATH.test(i?.path) || typeof i.data !== 'string')) {
        return json({ error: 'Bad image' }, 400);
      }
      const message = from ? `journal: ${idOf(from.path)} → ${idOf(path)}` : `journal: ${idOf(path)}`;
      return json(await store.commit({ path, text, sha, images, from, message }));
    }

    if (url.pathname === '/api/delete' && post) {
      const { path, sha } = await request.json();
      if (!POST_PATH.test(path) || typeof sha !== 'string') return json({ error: 'Bad entry' }, 400);
      await store.remove(path, sha, `journal: delete ${idOf(path)}`);
      return json({ ok: true });
    }

    return json({ error: 'Not found' }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    throw e;
  }
}

function storeFor(env) {
  if (env.store) return env.store;
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) throw new HttpError(501, 'GITHUB_TOKEN and GITHUB_REPO are not set');
  return github({
    token: env.GITHUB_TOKEN,
    repo: env.GITHUB_REPO,
    branch: env.GITHUB_BRANCH || 'main',
    // Only used if GITHUB_BRANCH doesn't exist yet: it's made from this.
    base: env.GITHUB_BASE_BRANCH || 'main',
  });
}

const idOf = (path) => path.slice('posts/'.length, -'.md'.length);
