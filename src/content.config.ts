import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// One file per entry: posts/2026-12-21.md (a second that day: 2026-12-21-2.md).
// The date comes from the filename unless the frontmatter gives one.
const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './posts' }),
  schema: z.object({
    title: z.string().optional(),
    date: z.coerce.date().optional(),
  }),
});

export const collections = { posts };
