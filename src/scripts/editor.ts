import { calendar } from './calendar';
import { dateOfId, join, split } from './frontmatter';
import { baseName, prepareImage, shortHash } from './image';
import { api, StoreError, toBase64, type Image } from './store';

const root = document.querySelector<HTMLElement>('[data-editor]')!;
const titleInput = root.querySelector<HTMLInputElement>('input.title')!;
const textarea = root.querySelector('textarea')!;
const statusEl = root.querySelector<HTMLElement>('.status')!;
const dateBtn = root.querySelector<HTMLButtonElement>('button.date')!;
const saveBtn = root.querySelector<HTMLButtonElement>('[data-save]')!;
const deleteBtn = root.querySelector<HTMLButtonElement>('[data-delete]')!;
const imageBtn = root.querySelector<HTMLButtonElement>('[data-image]')!;
const fileInput = root.querySelector<HTMLInputElement>('input[type=file]')!;

const ID = /^\d{4}-\d{2}-\d{2}(-[\w-]+)?$/;

/** The entry's id as saved (its file's name), or, while new, the one proposed. When
 *  another day is picked, the next save moves the entry there. */
let id = root.dataset.id || '';
/** The day picked; empty until one is. */
let picked = '';
let isNew = !id;
let sha: string | null = null;
/** The file as last read or saved, in the shape `text()` writes it: what "unsaved" is measured
 *  against. */
let saved = '';
/** The frontmatter besides the title, as the file has it; `date` empty when it names none. */
let kept = { date: '', rest: [] as string[] };
let saving = false;
let local = false;
/** Images added since the last save, by their URL in the text: they go up with the next save. */
const pending = new Map<string, Image[]>();

const pathOf = (id: string) => `posts/${id}.md`;
/** The entry's own id, its -2, -3… included, unless another day is picked: then that day,
 *  which the save numbers if it's taken. */
const wantedId = () => (!picked || picked === dateOfId(id) ? id : picked);
const draftKey = () => `journal:draft:${isNew ? 'new' : id}`;
/** The whole file: frontmatter (title, date from the id unless the file gave one, the rest as
 *  it was) and the body. */
const text = () =>
  join({
    title: titleInput.value,
    // A date of the file's own stays only while the entry stays where it is.
    date: (wantedId() === id && kept.date) || dateOfId(wantedId()),
    rest: kept.rest,
    body: textarea.value,
  });
const dirty = () => text() !== saved || pending.size > 0 || (!isNew && wantedId() !== id);

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** The date, with the entry's -2, -3… after it, and, as an entry with no title is headed by its
 *  date, the title's placeholder. */
function dateHints() {
  const date = dateOfId(wantedId());
  const at = new Date(`${date}T00:00:00Z`);
  dateBtn.textContent = `${shortDate.format(at)} ${wantedId().slice(date.length)}`.trim();
  titleInput.placeholder = longDate.format(at);
}

let statusTimer: ReturnType<typeof setTimeout>;
/** Says it in the toast. What's under way (it ends in "…") and errors stay until the next
 *  message; the rest goes by itself. A click dismisses any. */
function status(text: string, error = false) {
  clearTimeout(statusTimer);
  statusEl.textContent = text;
  statusEl.classList.toggle('error', error);
  if (text && !error && !text.endsWith('…')) statusTimer = setTimeout(() => status(''), 4000);
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The day's own id, or day-2, -3… when that's taken: the first free one. This entry's own id,
 *  once saved, counts as free. */
async function freeId(day = today()) {
  for (let n = 1; n < 50; n++) {
    const candidate = n === 1 ? day : `${day}-${n}`;
    if ((!isNew && candidate === id) || !(await api.read(pathOf(candidate)))) return candidate;
  }
  return `${day}-${Date.now()}`;
}

// --- Load -------------------------------------------------------------------

async function load() {
  const me = await api.me();
  if (!me) {
    status('Not signed in. Reload to sign in through Cloudflare Access.', true);
    return;
  }
  local = Boolean(me.local);

  if (isNew) {
    // /posts/new?id=… is an entry saved from here that is not built into the site yet.
    const resumed = new URLSearchParams(location.search).get('id');
    if (resumed && ID.test(resumed)) {
      id = resumed;
      isNew = false;
    } else {
      id = await freeId();
    }
  }

  const file = isNew ? null : await api.read(pathOf(id));
  if (!isNew && !file) throw new StoreError(`${pathOf(id)} is not in the repo`, 404);
  sha = file?.sha ?? null;

  const draft = localStorage.getItem(draftKey());
  const fromFile = split(file?.text ?? '');
  // A draft brings back its title, text and frontmatter; the date is the file's, as the date
  // field is.
  show({ ...(draft !== null ? split(draft) : fromFile), date: fromFile.date });
  // As text() would write the file, so opening an entry doesn't count as changing it.
  saved = join({ ...fromFile, date: fromFile.date || dateOfId(id) });

  dateHints();
  dateBtn.disabled = titleInput.disabled = textarea.disabled = false;
  saveBtn.disabled = false;
  deleteBtn.hidden = isNew;
  if (isNew && !titleInput.value) titleInput.focus();
  else {
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }
  status(draft !== null && dirty() ? 'Restored an unsaved draft' : '');
}

function show({ title, date, rest, body }: ReturnType<typeof split>) {
  titleInput.value = title;
  // An entry's own date is kept; one that is just its id's is left to follow the id.
  kept = { date: date && date !== dateOfId(id) ? date : '', rest };
  textarea.value = body;
}

// --- Save / delete ----------------------------------------------------------

async function save() {
  if (saving || textarea.disabled) return;
  let target = wantedId();
  saving = true;
  saveBtn.disabled = true;
  status('Saving…');
  let move: { path: string; sha: string } | undefined;
  try {
    // A date that already has an entry: the next free one that day, -2, -3…
    let renumbered = false;
    if ((isNew || target !== id) && (await api.read(pathOf(target)))) {
      const free = await freeId(dateOfId(target));
      renumbered = free !== target;
      target = free;
    }
    // An entry already saved, under another date: moved, in the same commit as the save.
    move = !isNew && target !== id ? { path: pathOf(id), sha: sha! } : undefined;
    if (isNew) id = target;
    const file = text();
    // Only images still in the text; the rest were taken out again before saving.
    const going = [...pending].filter(([url]) => file.includes(url));
    if (going.length) status(`Saving with ${going.length} image${going.length > 1 ? 's' : ''}…`);
    const wasNew = isNew;
    ({ sha } = await api.save({
      path: pathOf(target),
      text: file,
      sha: move ? null : sha,
      images: going.flatMap(([, files]) => files),
      from: move,
    }));
    localStorage.removeItem(draftKey());
    id = target;
    if (move) kept.date = '';
    saved = file;
    pending.clear();
    isNew = false;
    deleteBtn.hidden = false;
    // Its page here isn't built yet (or, moved, is gone): this address opens it meanwhile.
    if (wasNew || move) history.replaceState(null, '', `/posts/new?id=${id}`);
    if (dirty()) localStorage.setItem(draftKey(), text());
    const where = renumbered ? ` as ${id}: that day was taken` : '';
    status(local ? `Saved${where}` : `Committed${where}`);
  } catch (e) {
    if (e instanceof StoreError && e.status === 409) {
      status(
        isNew
          ? `${target} was taken just now: save again for the next one`
          : move
            ? `Not moved: ${target} was taken just now, or this entry changed elsewhere since it was opened. Save again.`
            : 'Changed elsewhere since it was opened. Your text is kept as a draft: reload to see the other version.',
        true,
      );
    } else if (e instanceof StoreError && e.status === 401) {
      status('Your sign-in ended. Your text is kept as a draft: reload to sign in again, then save.', true);
    } else {
      status(`Not saved: ${(e as Error).message}`, true);
    }
  } finally {
    saving = false;
    dateHints();
    saveBtn.disabled = false;
  }
}

async function remove() {
  if (!sha || !confirm(`Delete ${id}? Its images stay in the repo.`)) return;
  status('Deleting…');
  try {
    await api.remove(pathOf(id), sha);
    localStorage.removeItem(draftKey());
    saved = text();
    pending.clear();
    location.href = '/';
  } catch (e) {
    status(`Not deleted: ${(e as Error).message}`, true);
  }
}

// --- Images -----------------------------------------------------------------

/** Readies an image for public/uploads/YYYY/MM/ and writes its markdown in at the cursor. It
 *  goes up with the next save, in the same commit as the entry. */
async function addImage(file: File) {
  const token = Math.random().toString(36).slice(2, 8);
  const placeholder = `![Preparing ${file.name} ${token}…]()`;
  insert(placeholder);
  try {
    const { full, thumb, ext } = await prepareImage(file);
    const [, y, m] = id.match(/^(\d{4})-(\d{2})/) ?? today().match(/^(\d{4})-(\d{2})/)!;
    const name = `uploads/${y}/${m}/${baseName(file.name)}-${await shortHash(full)}`;
    const url = `/${name}.${ext}`;
    pending.set(url, [
      { path: `public/${name}.${ext}`, data: toBase64(full) },
      ...(thumb ? [{ path: `public/${name}.thumb.${ext}`, data: toBase64(thumb) }] : []),
    ]);
    replace(placeholder, `![](${url})`);
    status(`${pending.size} image${pending.size > 1 ? 's' : ''} added: save to upload`);
  } catch (e) {
    replace(placeholder, '');
    status(`Image not added: ${(e as Error).message}`, true);
  }
}

function insert(text: string) {
  const { selectionStart: s, selectionEnd: e, value } = textarea;
  const before = s > 0 && value[s - 1] !== '\n' ? '\n\n' : '';
  textarea.setRangeText(`${before}${text}\n\n`, s, e, 'end');
  textarea.dispatchEvent(new Event('input'));
}

function replace(placeholder: string, text: string) {
  const at = textarea.value.indexOf(placeholder);
  if (at < 0) return;
  textarea.setRangeText(text, at, at + placeholder.length, 'preserve');
  textarea.dispatchEvent(new Event('input'));
}

const images = (files: FileList | null | undefined) => [...(files ?? [])].filter((f) => f.type.startsWith('image/'));

// --- Wiring -----------------------------------------------------------------

let draftTimer: ReturnType<typeof setTimeout>;
function keepDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    if (text() !== saved) localStorage.setItem(draftKey(), text());
    else localStorage.removeItem(draftKey());
  }, 300);
}
textarea.addEventListener('input', keepDraft);

// Typing at the end, keep the line being written at least a third of the window above its
// bottom: the textarea grows with its text, and the page alone would only scroll once the
// caret reached the very edge.
textarea.addEventListener('input', () => {
  if (textarea.selectionEnd < textarea.value.length - 1) return;
  const pad = parseFloat(getComputedStyle(textarea).paddingBottom) || 0;
  const lastLine = textarea.getBoundingClientRect().bottom - pad;
  const limit = window.innerHeight * (2 / 3);
  if (lastLine > limit) window.scrollBy({ top: lastLine - limit });
});
titleInput.addEventListener('input', keepDraft);
// Enter in the title goes on to the text.
titleInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  textarea.focus();
  textarea.setSelectionRange(0, 0);
});
calendar(root.querySelector('.calendar')!, dateBtn, today, () => dateOfId(wantedId()), (day) => {
  picked = day;
  dateHints();
  keepDraft();
});

textarea.addEventListener('paste', (e) => {
  const files = images(e.clipboardData?.files);
  if (!files.length) return;
  e.preventDefault();
  files.forEach(addImage);
});
textarea.addEventListener('dragover', (e) => {
  e.preventDefault();
  textarea.classList.add('dragging');
});
textarea.addEventListener('dragleave', () => textarea.classList.remove('dragging'));
textarea.addEventListener('drop', (e) => {
  textarea.classList.remove('dragging');
  const files = images(e.dataTransfer?.files);
  if (!files.length) return;
  e.preventDefault();
  files.forEach(addImage);
});
imageBtn.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  images(fileInput.files).forEach(addImage);
  fileInput.value = '';
});

statusEl.addEventListener('click', () => status(''));
saveBtn.addEventListener('click', save);
deleteBtn.addEventListener('click', remove);
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault();
    save();
  }
});
window.addEventListener('beforeunload', (e) => {
  if (dirty()) e.preventDefault();
});

load().catch((e) => status((e as Error).message, true));
