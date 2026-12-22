import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getCollection, type CollectionEntry } from 'astro:content';

export const PAGE_SIZE = 30;

export type Post = {
  id: string;
  entry: CollectionEntry<'posts'>;
  date: Date;
  title?: string;
  /** YYYY-MM */
  month: string;
  excerpt: string;
  /** The first image in the entry, small if a thumbnail was made for it. */
  thumb?: string;
};

// Dates are calendar days, kept at UTC midnight and always formatted in UTC.
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' });
export const longDate = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format;
export const monthLabel = fmt({ month: 'long', year: 'numeric' }).format;
export const weekdayShort = fmt({ weekday: 'short' }).format;

function dateOf(entry: CollectionEntry<'posts'>): Date {
  if (entry.data.date) return entry.data.date;
  const m = entry.id.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) throw new Error(`posts/${entry.id}.md: name it YYYY-MM-DD.md or give it a date in its frontmatter`);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
}

function plain(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*([#>]+|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstImage(md: string): string | undefined {
  return md.match(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/)?.[1] ?? md.match(/<img[^>]+src=["']([^"']+)/)?.[1];
}

// Uploads get a small copy beside them (foo-ab12cd34.thumb.jpg): use it when it is there.
function thumbFor(src: string | undefined): string | undefined {
  if (!src?.startsWith('/uploads/')) return src;
  const small = src.replace(/(\.\w+)$/, '.thumb$1');
  return existsSync(join('public', small)) ? small : src;
}

let cache: Post[] | undefined;

/** Every entry, newest first. */
export async function getPosts(): Promise<Post[]> {
  if (cache && !import.meta.env.DEV) return cache;
  const entries = await getCollection('posts');
  const posts = entries.map((entry) => {
    const date = dateOf(entry);
    const body = entry.body ?? '';
    const text = plain(body);
    return {
      id: entry.id,
      entry,
      date,
      title: entry.data.title,
      month: date.toISOString().slice(0, 7),
      excerpt: text.length > 220 ? `${text.slice(0, 220).replace(/\s+\S*$/, '')}…` : text,
      thumb: thumbFor(firstImage(body)),
    };
  });
  posts.sort((a, b) => b.date.getTime() - a.date.getTime() || b.id.localeCompare(a.id, 'en', { numeric: true }));
  cache = posts;
  return posts;
}

export function monthCounts(posts: Post[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of posts) counts.set(p.month, (counts.get(p.month) ?? 0) + 1);
  return counts;
}

export const pageHref = (n: number) => (n <= 1 ? '/' : `/page/${n}`);
