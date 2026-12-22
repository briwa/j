// `astro dev`'s store: the working tree itself. Same rules as worker/github.js — a save names
// the sha the entry was read at (none for a new one) — and nothing is committed: that's yours.

import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CONFLICT, HttpError } from '../worker/util.js';

const sha = (buf) => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

async function readOrNull(file) {
  try {
    return await readFile(file);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export function disk(root) {
  // Paths are checked by worker/api.js before they get here.
  const at = (path) => join(root, path);

  return {
    async read(path) {
      const buf = await readOrNull(at(path));
      return buf && { text: buf.toString('utf8'), sha: sha(buf) };
    },

    async commit({ path, text, sha: expected, images, from }) {
      const current = await readOrNull(at(path));
      if ((current ? sha(current) : null) !== (expected ?? null)) throw new HttpError(409, CONFLICT);
      if (from) {
        const old = await readOrNull(at(from.path));
        if (!old || sha(old) !== from.sha) throw new HttpError(409, CONFLICT);
      }
      for (const image of images) {
        await mkdir(dirname(at(image.path)), { recursive: true });
        await writeFile(at(image.path), Buffer.from(image.data, 'base64'));
      }
      const buf = Buffer.from(text, 'utf8');
      await mkdir(dirname(at(path)), { recursive: true });
      await writeFile(at(path), buf);
      if (from) await rm(at(from.path));
      return { sha: sha(buf) };
    },

    async remove(path, expected) {
      const current = await readOrNull(at(path));
      if (!current) throw new HttpError(404, 'Not found');
      if (sha(current) !== expected) throw new HttpError(409, CONFLICT);
      await rm(at(path));
    },
  };
}
