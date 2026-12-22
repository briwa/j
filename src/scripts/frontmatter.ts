// An entry's file, split for the editor into its title, its date, the rest of its frontmatter
// (kept as written: `tags`…), and its body; and joined back for saving. The editor shows the
// title and the body; the date is written in without being asked, from the entry's id unless
// the file already names one.

export type Parts = { title: string; date: string; rest: string[]; body: string };

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/;

export function split(text: string): Parts {
  const match = text.match(FRONTMATTER);
  if (!match) return { title: '', date: '', rest: [], body: text };
  let title = '';
  let date = '';
  const rest: string[] = [];
  for (const line of match[1].split(/\r?\n/)) {
    const t = line.match(/^(title|date):\s*(.*?)\s*$/);
    if (t?.[1] === 'title') title = unquote(t[2]);
    else if (t?.[1] === 'date') date = unquote(t[2]);
    else if (line.trim()) rest.push(line);
  }
  return { title, date, rest, body: text.slice(match[0].length).replace(/^(\r?\n)+/, '') };
}

export function join({ title, date, rest, body }: Parts): string {
  const lines = [
    // Double-quoted, so any title is valid YAML, colons and all.
    ...(title.trim() ? [`title: ${JSON.stringify(title.trim())}`] : []),
    ...(date ? [`date: ${date}`] : []),
    ...rest,
  ];
  return lines.length ? `---\n${lines.join('\n')}\n---\n\n${body}` : body;
}

/** The date in an entry's id: 2026-12-21-2 → 2026-12-21. */
export const dateOfId = (id: string) => id.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '';

function unquote(value: string): string {
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}
