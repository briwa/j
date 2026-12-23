// A month to pick a day from, in a popover: the browser closes it on Esc or a click elsewhere.
// Days are YYYY-MM-DD throughout, and calendar days at UTC midnight when reckoned with.

const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' });
const monthName = fmt({ month: 'long', year: 'numeric' });
const dayName = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** Wires the popover `el`, opened by `button`: `current` is the day chosen, `pick` gets a new one. */
export function calendar(el: HTMLElement, button: HTMLElement, today: () => string, current: () => string, pick: (day: string) => void) {
  const label = el.querySelector<HTMLElement>('.label')!;
  const grid = el.querySelector<HTMLElement>('.days')!;
  /** The first of the month shown. */
  let first = '';

  function show(day: string) {
    first = `${day.slice(0, 7)}-01`;
    const start = new Date(`${first}T00:00:00Z`);
    label.textContent = monthName.format(start);
    grid.replaceChildren();
    for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = plus(d, 1)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = String(+d.slice(8));
      b.dataset.day = d;
      b.ariaLabel = dayName.format(new Date(`${d}T00:00:00Z`));
      if (d === today()) b.ariaCurrent = 'date';
      if (d === current()) b.ariaPressed = 'true';
      grid.append(b);
    }
    // Weeks start on Monday.
    (grid.firstElementChild as HTMLElement).style.gridColumnStart = String(((start.getUTCDay() + 6) % 7) + 1);
  }
  const focus = (day: string) => grid.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus({ preventScroll: true });

  el.addEventListener('beforetoggle', (e) => {
    if ((e as ToggleEvent).newState !== 'open') return;
    const { left, bottom } = button.getBoundingClientRect();
    el.style.left = `${left}px`;
    el.style.top = `${bottom + 6}px`;
    show(current());
  });
  el.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') focus(current());
  });
  // It is placed once, on opening: scrolled away from its button, it closes.
  window.addEventListener('scroll', () => el.matches(':popover-open') && el.hidePopover(), { passive: true });

  el.querySelector('.prev')!.addEventListener('click', () => show(plus(first, -1)));
  el.querySelector('.next')!.addEventListener('click', () => show(plus(first, 31)));
  grid.addEventListener('click', (e) => {
    const day = (e.target as HTMLElement).closest('button')?.dataset.day;
    if (!day) return;
    pick(day);
    el.hidePopover();
  });
  grid.addEventListener('keydown', (e) => {
    const from = (e.target as HTMLElement).dataset.day;
    if (!from || !STEPS[e.key]) return;
    e.preventDefault();
    const to = plus(from, STEPS[e.key]);
    if (to.slice(0, 7) !== first.slice(0, 7)) show(to);
    focus(to);
  });
}
