# Journal

A daily journal, built with Astro, plus CodeMirror for the editor. Static output, so any static host works (e.g. Cloudflare Pages building on every push).

## Using it

This repo is the code only: `posts/` and `public/uploads/` are empty. Keep your entries in a private repo of your own that holds this code plus your content, and pull code changes into it:

```sh
git remote add upstream git@github.com:<owner>/j.git
git pull upstream main
```

Point `GITHUB_REPO` in `wrangler.jsonc` at that private repo, and deploy from it.

## Site name

The name in the header and the browser tab is `j`. To change it, set `SITE_NAME` where the site is built: in `.env` locally (`SITE_NAME="My journal"`), and as a build variable in Workers Builds when deployed.

## Read-only

Set `READONLY=1` where the site is built, the same way as `SITE_NAME`, to leave the editor out: no New, Edit or Sign out, and no edit pages. It only changes what gets built, so deploy such a site without the Worker.

The `demo` branch is `main` plus sample entries, for a public demo on Cloudflare Pages:

- Production branch `demo`, with preview deployments off
- Build command `npm run build`, output directory `dist`
- Environment variable `READONLY=1`, and `SITE_NAME` if you want one

To update it, merge `main` into `demo` and push. Never merge `demo` into `main`: the sample entries would come along.

## Pages

- `/`: entries as a gallery, newest first, one section per month. It loads more as you scroll (`/page/2`, `/page/3`… without JS).
- Search: the magnifier in the header, `⌘K` or `/` opens a floating search over any page. `↑` `↓` pick a result, `↵` opens it, `esc` closes. Full text of every entry, using [Pagefind](https://pagefind.app). `npm run build` writes the index into `dist/pagefind/`. `npm run dev` serves the last build's index, so in dev, entries written since then won't show up until you build again.
- `/archive`: every month, linked to the place in the gallery where it starts.
- `/posts/<id>`: one entry, with next/prev links in the same order as the gallery (next, on the left, is the newer entry; prev, on the right, the older one). Keys: `←` `→` follow them, `e` edits.
- `/random`: goes to a random entry (the dice in the header).
- `/posts/<id>/edit`, `/posts/new`: the editor.

## Entries

`posts/YYYY-MM-DD.md`. A second entry on the same day: `YYYY-MM-DD-2.md`. The date comes from the filename. Frontmatter is optional: `title`, or a `date` that overrides the filename's.

Images live in `public/uploads/YYYY/MM/<name>-<hash>.<ext>`, and each has a `.thumb.<ext>` copy beside it for the gallery. A card shows the entry's first image, or its opening text when there's no image.

## Editor

The text is raw markdown in [CodeMirror](https://codemirror.net), with each image shown in place of its `![](…)`. Click an image to get at its markdown. ⌘S saves. Paste, drop or pick images: they're resized to 2000px with EXIF (location included) removed, written in as `![](/uploads/…)`, and uploaded with the next save. Unsaved text is kept as a draft in localStorage. Images aren't, so reloading before a save drops them.

The page only ever talks to `/api` (`worker/api.js`). Where saves go:

- **`npm run dev`**: to disk, through the same handler with no sign-in (`dev/api.mjs`, `dev/disk.mjs`). You commit and push yourself.
- **Deployed**: to GitHub, as **one commit per save** holding the entry and its new images (Git Data API). That triggers one build.

Both refuse to overwrite a file that changed after you opened it.

## Private, behind Cloudflare Access

The whole site is private. Cloudflare Access sits in front of the `workers.dev` address, so every page and every `/api` call needs your sign-in first. The Worker relies on that alone and checks nothing itself. The Worker writes with `GITHUB_TOKEN`, a fine-grained token for this repo only, which never reaches the browser. Commits are made as the token's owner.

**Keep Access on.** If it's ever turned off for the address, anyone could read the journal and commit through the token. Preview URLs are off, so there are no other addresses to cover.

## Deploy (Cloudflare Workers)

1. **GitHub token:** create a fine-grained token for this repo only, with *Contents: read and write*.
2. **`wrangler.jsonc`:** set `GITHUB_REPO`. Saves commit straight to `GITHUB_BRANCH` (`main`).
3. **Secret:** run `npx wrangler secret put GITHUB_TOKEN`.
4. **Workers Builds:** build command `npm run build`, deploy command `npx wrangler deploy`, production branch `main`.
5. **Access:** in the Worker's *Settings → Domains & Routes*, turn on Cloudflare Access for `workers.dev`, with a policy that allows only you.

## Node

Astro 7.5 needs Node ≥ 22.23.4.
