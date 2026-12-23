// The text field: CodeMirror over the raw markdown, with each image drawn in place of its
// ![](…). Only the drawing differs: the text in it, and so the file, is the markdown as is.
import { history, historyKeymap, standardKeymap } from '@codemirror/commands';
import { EditorState, Transaction, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';

const IMAGE = /!\[[^\]\n]*\]\([ \t]*<?([^)\s>]+)[^)\n]*\)/g;

type Options = {
  /** Where to load an image from, given its URL in the text. */
  srcOf: (url: string) => string;
  onChange: () => void;
  /** Image files pasted or dropped in. */
  onImages: (files: File[]) => void;
};

export const imageFiles = (files: FileList | null | undefined) =>
  [...(files ?? [])].filter((f) => f.type.startsWith('image/'));

class ImageWidget extends WidgetType {
  constructor(
    readonly url: string,
    readonly src: string,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return other.url === this.url && other.src === this.src;
  }
  toDOM(view: EditorView) {
    const box = document.createElement('span');
    box.className = 'image';
    const img = document.createElement('img');
    img.alt = '';
    // Its height is only known now: the editor has to measure its lines again.
    img.onload = () => view.requestMeasure();
    img.onerror = () => {
      box.classList.add('missing');
      box.textContent = `Can't show ${this.url}`;
      view.requestMeasure();
    };
    img.src = this.src;
    box.append(img);
    return box;
  }
  /** Clicks go to the editor, which puts the cursor there and so brings up the markdown. */
  ignoreEvent() {
    return false;
  }
}

/** Images in place of their markdown; with the cursor on one, its markdown is below it, small,
 *  so it can be edited. */
function drawImages(srcOf: Options['srcOf']) {
  const draw = (view: EditorView) => {
    const found: Range<Decoration>[] = [];
    for (const m of view.state.doc.toString().matchAll(IMAGE)) {
      const from = m.index;
      const to = from + m[0].length;
      const widget = new ImageWidget(m[1], srcOf(m[1]));
      const editing = view.hasFocus && view.state.selection.ranges.some((r) => r.from <= to && r.to >= from);
      if (!editing) {
        found.push(Decoration.replace({ widget }).range(from, to));
        continue;
      }
      found.push(Decoration.widget({ widget, side: -1 }).range(from), Decoration.mark({ class: 'source' }).range(from, to));
      // Centred like the image, unless there's other text on the line.
      const line = view.state.doc.lineAt(from);
      if (line.text.trim() === m[0]) found.push(Decoration.line({ class: 'image-line' }).range(line.from));
    }
    return Decoration.set(found, true);
  };
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = draw(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.selectionSet || u.focusChanged) this.decorations = draw(u.view);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

/** The field, empty and locked until `open` gives it its text. */
export function textField(parent: HTMLElement, { srcOf, onChange, onImages }: Options) {
  const base = [
    EditorView.lineWrapping,
    placeholder('Write…'),
    EditorView.contentAttributes.of({
      'aria-label': 'Text',
      spellcheck: 'true',
      autocorrect: 'on',
      autocapitalize: 'sentences',
    }),
  ];
  const extensions = [
    base,
    history(),
    keymap.of([...standardKeymap, ...historyKeymap]),
    drawImages(srcOf),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) onChange();
    }),
    // Clear of the bar at the top; and, at the end of the text, the line being written stays
    // at least a third of the window above its bottom.
    EditorView.scrollMargins.of((view) => {
      const atEnd = view.state.selection.main.head >= view.state.doc.length - 1;
      return { top: 64, bottom: atEnd ? window.innerHeight / 3 : 0 };
    }),
    EditorView.domEventHandlers({
      paste(e) {
        const files = imageFiles(e.clipboardData?.files);
        if (!files.length) return false;
        e.preventDefault();
        onImages(files);
        return true;
      },
      dragover(e) {
        if (!e.dataTransfer?.types.includes('Files')) return false;
        e.preventDefault();
        parent.classList.add('dragging');
        return true;
      },
      dragleave() {
        parent.classList.remove('dragging');
        return false;
      },
      drop(e) {
        parent.classList.remove('dragging');
        const files = imageFiles(e.dataTransfer?.files);
        if (!files.length) return false;
        e.preventDefault();
        onImages(files);
        return true;
      },
    }),
  ];
  const view = new EditorView({ parent, extensions: [base, EditorView.editable.of(false)] });

  return {
    get value() {
      return view.state.doc.toString();
    },
    /** Starts over with this text: nothing to undo, and not a change. */
    open(doc: string) {
      view.setState(EditorState.create({ doc, extensions }));
    },
    focus(at: 'start' | 'end') {
      view.focus();
      view.dispatch({ selection: { anchor: at === 'start' ? 0 : view.state.doc.length }, scrollIntoView: true });
    },
    /** Puts it in at the cursor, as a paragraph of its own. */
    insert(text: string) {
      const { from, to } = view.state.selection.main;
      const before = from > 0 && view.state.sliceDoc(from - 1, from) !== '\n' ? '\n\n' : '';
      const insert = `${before}${text}\n\n`;
      view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true });
    },
    /** Swaps a placeholder for what it stood for. Not a step of its own to undo. */
    replace(placeholder: string, text: string) {
      const from = view.state.doc.toString().indexOf(placeholder);
      if (from < 0) return;
      view.dispatch({
        changes: { from, to: from + placeholder.length, insert: text },
        annotations: Transaction.addToHistory.of(false),
      });
    },
  };
}
