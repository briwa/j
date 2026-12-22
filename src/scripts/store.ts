// The editor's one way to the files: /api, the Worker (worker/api.js) deployed, or the same
// handler over the disk in `astro dev`. No token is ever visible here: the Worker holds it,
// and Cloudflare Access's sign-in rides along as its own cookie.

export class StoreError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export type Image = { path: string; data: string };

async function call<T>(path: string, body?: unknown): Promise<T | null> {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (res.status === 404 && !body) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new StoreError(data?.error || `Request failed (${res.status})`, res.status);
  return data;
}

export const api = {
  /** Who is signed in; null when no one is. `local`: dev, saving to disk. */
  async me() {
    try {
      return await call<{ email: string; local?: boolean }>('/api/me');
    } catch (e) {
      if (e instanceof StoreError && e.status === 401) return null;
      throw e;
    }
  },
  read: (path: string) => call<{ text: string; sha: string }>(`/api/file?path=${encodeURIComponent(path)}`),
  /** `from`: the entry's file until now, when this save moves it to `path`. */
  save: (body: { path: string; text: string; sha: string | null; images: Image[]; from?: { path: string; sha: string } }) =>
    call<{ sha: string; commit?: string }>('/api/save', body) as Promise<{ sha: string; commit?: string }>,
  remove: (path: string, sha: string) => call('/api/delete', { path, sha }),
};

export function toBase64(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
