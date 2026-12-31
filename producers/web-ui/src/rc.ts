// Windows resource files (.rc): the dialogs and the menus, with their controls, labels and lines. A resource file is
// written in a single-byte code page or in UTF-16; both are read. Only what the file writes is reported: no include is
// followed, no numeric value of an identifier is needed.
import { decode as decodeBytes, type Encoding } from "@kanopai/producer-database/sql";

export type NativeEncoding = Encoding | "utf-16";

/** decode of the other readers, plus UTF-16 (byte order mark, or a NUL in every other byte of the first ones). */
export function decodeNative(bytes: Uint8Array): { text: string; encoding: NativeEncoding } {
  const head = bytes.subarray(0, 64);
  let odd = 0;
  let even = 0;
  head.forEach((b, i) => {
    if (b === 0) i % 2 === 0 ? even++ : odd++;
  });
  const half = head.length / 4;
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (odd > half && even === 0))
    return { text: new TextDecoder("utf-16le").decode(bytes), encoding: "utf-16" };
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (even > half && odd === 0))
    return { text: new TextDecoder("utf-16be").decode(bytes), encoding: "utf-16" };
  return decodeBytes(bytes);
}

export interface RcControl {
  /** The identifier as written ("" when the statement has none). */
  id: string;
  /** The text without its "&" access key. */
  label: string;
  line: number;
  /** A button the user presses, as opposed to a check box, a radio button or another control. */
  push: boolean;
  /** Declared NOT WS_VISIBLE; the code may still show it. */
  hidden: boolean;
}

export interface RcDialog {
  id: string;
  /** As written; null without a CAPTION statement. */
  caption: string | null;
  line: number;
  lines: number;
  /** The menu named by its MENU statement. */
  menu: string | null;
  controls: RcControl[];
  /** The statement as written, for its hash. */
  source: string;
}

export interface RcMenuItem {
  id: string;
  /** The path of the command in the menu: "Orders > New". */
  label: string;
  line: number;
}

export interface RcMenu {
  id: string;
  line: number;
  lines: number;
  items: RcMenuItem[];
  source: string;
}

export interface RcFile {
  dialogs: RcDialog[];
  menus: RcMenu[];
}

interface Token {
  kind: "word" | "string" | "punct";
  text: string;
  line: number;
  first: boolean;
  start: number;
  end: number;
}

/** Tokens of a resource script; comments and preprocessor lines are dropped, "" inside a string is one quote. */
function tokens(text: string): Token[] {
  const out: Token[] = [];
  let line = 1;
  let first = true;
  let i = 0;
  const push = (kind: Token["kind"], value: string, start: number, end: number, at = line) => {
    out.push({ kind, text: value, line: at, first, start, end });
    first = false;
  };
  while (i < text.length) {
    const c = text[i] as string;
    if (c === "\n") {
      line++;
      first = true;
      i++;
    } else if (/\s|\uFEFF/.test(c)) i++;
    else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      const stop = e < 0 ? text.length : e + 2;
      for (; i < stop; i++) if (text[i] === "\n") line++;
    } else if (c === "#" && first) {
      while (i < text.length && text[i] !== "\n") {
        if (text[i] === "\\" && /^\\\r?\n/.test(text.slice(i, i + 3))) {
          i = text.indexOf("\n", i);
          line++;
        }
        i++;
      }
    } else if (c === '"') {
      let j = i + 1;
      let value = "";
      for (; j < text.length; j++) {
        if (text[j] === '"') {
          if (text[j + 1] !== '"') break;
          value += '"';
          j++;
        } else if (text[j] === "\\" && j + 1 < text.length) {
          const n = text[++j] as string;
          value += n === "n" || n === "r" || n === "t" ? (n === "t" ? "\t" : " ") : n === "\\" ? "\\" : `\\${n}`;
        } else if (text[j] === "\n")
          break; // an unterminated string ends with its line
        else value += text[j];
      }
      push("string", value, i, j + 1);
      i = text[j] === '"' ? j + 1 : j;
    } else {
      const w = /^[A-Za-z0-9_.$+-]+/.exec(text.slice(i, i + 256));
      const value = w ? w[0] : c;
      push(w ? "word" : "punct", value, i, i + value.length);
      i += value.length;
    }
  }
  return out;
}

/** "&Save" -> "Save", "A && B" -> "A & B"; what follows a tab is the accelerator. */
export function cleanLabel(s: string): string {
  return (s.split("\t")[0] as string).replace(/&(&?)/g, "$1").replace(/\s+/g, " ").trim().slice(0, 300);
}

const TEXT_FIRST = new Set([
  "LTEXT",
  "CTEXT",
  "RTEXT",
  "PUSHBUTTON",
  "DEFPUSHBUTTON",
  "PUSHBOX",
  "GROUPBOX",
  "CHECKBOX",
  "AUTOCHECKBOX",
  "STATE3",
  "AUTO3STATE",
  "RADIOBUTTON",
  "AUTORADIOBUTTON",
  "ICON",
  "CONTROL",
]);
const ID_FIRST = new Set(["EDITTEXT", "BEDIT", "HEDIT", "IEDIT", "COMBOBOX", "LISTBOX", "SCROLLBAR"]);
const PUSH = new Set(["PUSHBUTTON", "DEFPUSHBUTTON", "PUSHBOX"]);
const NOT_PUSH_STYLE = /^BS_(?:AUTO)?(?:CHECKBOX|RADIOBUTTON|3STATE)$|^BS_GROUPBOX$/;
/** The two identifiers every dialog may write as a number. */
const NUMBERS: Record<string, string> = { "1": "IDOK", "2": "IDCANCEL" };
const isBegin = (t: Token) => (t.kind === "word" ? t.text === "BEGIN" : t.kind === "punct" && t.text === "{");
const isEnd = (t: Token) => (t.kind === "word" ? t.text === "END" : t.kind === "punct" && t.text === "}");

/** The index of the END that closes the BEGIN at `from`, or the last token. */
function blockEnd(ts: Token[], from: number): number {
  let depth = 0;
  for (let i = from; i < ts.length; i++) {
    if (isBegin(ts[i] as Token)) depth++;
    else if (isEnd(ts[i] as Token) && --depth === 0) return i;
  }
  return ts.length - 1;
}

function control(ts: Token[]): RcControl {
  const type = (ts[0] as Token).text;
  // Arguments separated by commas; a style is a run of words and "|".
  const args: Token[][] = [[]];
  for (const t of ts.slice(1)) {
    if (t.kind === "punct" && t.text === ",") args.push([]);
    else (args[args.length - 1] as Token[]).push(t);
  }
  const textual = TEXT_FIRST.has(type);
  const text = textual ? args[0]?.[0] : undefined;
  const id = args[textual ? 1 : 0]?.[0]?.text ?? "";
  const words = ts.filter((t) => t.kind === "word").map((t) => t.text);
  const hidden = words.some((w, i) => w === "NOT" && words[i + 1] === "WS_VISIBLE");
  const button = type === "CONTROL" && /^button$/i.test(args[2]?.[0]?.text ?? "");
  return {
    id: NUMBERS[id] ?? id,
    label: text?.kind === "string" ? cleanLabel(text.text) : "",
    line: (ts[0] as Token).line,
    push: PUSH.has(type) || (button && !words.some((w) => NOT_PUSH_STYLE.test(w))),
    hidden,
  };
}

function menuItems(ts: Token[], from: number, to: number, path: string[]): RcMenuItem[] {
  const out: RcMenuItem[] = [];
  for (let i = from; i < to; i++) {
    const t = ts[i] as Token;
    if (t.kind !== "word") continue;
    const text = ts[i + 1];
    if (t.text === "POPUP") {
      let b = i + 1;
      while (b < to && !isBegin(ts[b] as Token)) b++;
      const e = blockEnd(ts, b);
      out.push(...menuItems(ts, b + 1, e, [...path, text?.kind === "string" ? cleanLabel(text.text) : ""]));
      i = e;
    } else if (t.text === "MENUITEM" && text?.kind === "string") {
      let id = "";
      for (let k = i + 2; k < to && (ts[k] as Token).line - text.line <= 2; k++) {
        const x = ts[k] as Token;
        if (x.kind === "word") {
          id = /^(?:MENUITEM|POPUP|END)$/.test(x.text) ? "" : x.text;
          break;
        }
      }
      // MENUEX: a MENUITEM may hold a block of its own.
      const label = [...path, cleanLabel(text.text)].filter((x) => x !== "").join(" > ");
      let k = i + 2;
      while (k < to && !(ts[k] as Token).first) k++;
      if (k < to && isBegin(ts[k] as Token)) {
        const e = blockEnd(ts, k);
        out.push(...menuItems(ts, k + 1, e, [...path, cleanLabel(text.text)]));
        i = e;
      } else if (id !== "" && id !== "0") out.push({ id, label, line: t.line });
    }
  }
  return out;
}

export function readRc(text: string): RcFile {
  const ts = tokens(text);
  const file: RcFile = { dialogs: [], menus: [] };
  for (let i = 1; i < ts.length; i++) {
    const t = ts[i] as Token;
    const name = ts[i - 1] as Token;
    // `IDD_ITEM, DIALOG` is an entry of a DESIGNINFO block: the resource itself is `IDD_ITEM DIALOG` on its own line.
    if (t.kind !== "word" || t.first || !name.first || name.kind === "punct") continue;
    const dialog = t.text === "DIALOG" || t.text === "DIALOGEX";
    if (!dialog && t.text !== "MENU" && t.text !== "MENUEX") continue;
    let begin = i + 1;
    while (begin < ts.length && !isBegin(ts[begin] as Token)) begin++;
    if (begin >= ts.length) break;
    const end = blockEnd(ts, begin);
    const last = ts[end] as Token;
    const common = {
      id: name.text,
      line: name.line,
      lines: last.line - name.line + 1,
      source: text.slice(name.start, last.end),
    };
    if (dialog) {
      let caption: string | null = null;
      let menu: string | null = null;
      for (let k = i + 1; k < begin; k++) {
        const x = ts[k] as Token;
        const next = ts[k + 1];
        if (!x.first || x.kind !== "word" || next === undefined) continue;
        if (x.text === "CAPTION" && next.kind === "string") caption = next.text;
        if (x.text === "MENU") menu = next.text;
      }
      const controls: RcControl[] = [];
      for (let k = begin + 1; k < end; ) {
        const x = ts[k] as Token;
        const starts = (y: Token) => y.first && y.kind === "word" && (TEXT_FIRST.has(y.text) || ID_FIRST.has(y.text));
        if (!starts(x)) {
          k++;
          continue;
        }
        let e = k + 1;
        while (e < end && !starts(ts[e] as Token)) e++;
        controls.push(control(ts.slice(k, e)));
        k = e;
      }
      file.dialogs.push({ ...common, caption, menu, controls });
    } else file.menus.push({ ...common, items: menuItems(ts, begin + 1, end, []) });
    i = end;
  }
  return file;
}
