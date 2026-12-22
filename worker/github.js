// The repo as the editor's store. A save is one commit holding the entry and its new images,
// made with the Git Data API: blobs, a tree on the branch's head, a commit, the ref moved.
// Both the entry's sha and the ref update are checked, so nothing written elsewhere since the
// entry was opened is overwritten.
//
// `branch` is where saves go; `base` is what it starts from if it doesn't exist yet, and where
// entries are read from until then. Both are main unless set otherwise.

import { blobSha, CONFLICT, HttpError } from './util.js';

export function github({ token, repo, branch, base }) {
  const root = `https://api.github.com/repos/${repo}`;

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(`${root}/${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        // Workers send no User-Agent of their own, and GitHub refuses requests without one.
        'user-agent': 'journal',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (res.status === 404 && method === 'GET') return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      // 409 / 422: a sha that is no longer the file's, or a ref that moved under us.
      if (res.status === 409 || res.status === 422) throw new HttpError(409, CONFLICT);
      throw new HttpError(res.status === 401 ? 401 : 502, data?.message || `GitHub: ${res.status}`);
    }
    return data;
  }

  const refOf = async (name) => (await api(`git/ref/heads/${encodeURIComponent(name)}`))?.object.sha ?? null;

  /** The branch's head, making the branch from `base` first if there is none. */
  async function head() {
    const sha = await refOf(branch);
    if (sha) return sha;
    const from = await refOf(base);
    if (!from) throw new HttpError(502, `No branch ${base} in ${repo}`);
    try {
      await api('git/refs', { method: 'POST', body: { ref: `refs/heads/${branch}`, sha: from } });
    } catch (e) {
      // Made by another save at the same moment: use it.
      if (!(e instanceof HttpError && e.status === 409)) throw e;
      return (await refOf(branch)) ?? from;
    }
    return from;
  }

  const contents = (path, ref) => api(`contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`);

  return {
    async read(path) {
      const file = (await contents(path, branch)) ?? (!(await refOf(branch)) ? await contents(path, base) : null);
      if (!file) return null;
      const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, '')), (c) => c.charCodeAt(0));
      return { text: new TextDecoder().decode(bytes), sha: file.sha };
    },

    async commit({ path, text, sha, images, from, message }) {
      const parent = await head();

      const current = await contents(path, parent);
      if ((current?.sha ?? null) !== (sha ?? null)) throw new HttpError(409, CONFLICT);
      if (from && (await contents(from.path, parent))?.sha !== from.sha) throw new HttpError(409, CONFLICT);

      const tree = [{ path, mode: '100644', type: 'blob', content: text }];
      // A null sha removes the file from the tree.
      if (from) tree.push({ path: from.path, mode: '100644', type: 'blob', sha: null });
      for (const image of images) {
        const blob = await api('git/blobs', { method: 'POST', body: { content: image.data, encoding: 'base64' } });
        tree.push({ path: image.path, mode: '100644', type: 'blob', sha: blob.sha });
      }
      const { tree: baseTree } = await api(`git/commits/${parent}`);
      const newTree = await api('git/trees', { method: 'POST', body: { base_tree: baseTree.sha, tree } });
      const commit = await api('git/commits', { method: 'POST', body: { message, tree: newTree.sha, parents: [parent] } });
      // Not forced: if the branch moved since `parent`, GitHub refuses, and so do we.
      await api(`git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: { sha: commit.sha } });

      return { sha: await blobSha(new TextEncoder().encode(text)), commit: commit.sha };
    },

    async remove(path, sha, message) {
      await head();
      await api(`contents/${path.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'DELETE',
        body: { message, sha, branch },
      });
    },
  };
}
