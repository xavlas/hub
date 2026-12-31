// The Windows screens of an MFC application (web_ui@1.5.0): one template per dialog of the resource files, one entry
// point per message map entry, linked to the handler method of the technical graph, and the dialogs a handler opens.
// The chain read here: .rc dialog -> the class whose IDD names it -> its message map -> the method. Nothing is run:
// a control hidden or a title set by the code is reported as the code writes it. Several candidates are all kept, as
// hypotheses; what is not found keeps its name in a gap.
import { extname } from "node:path";
import type { TechnicalIndex, TechSymbol } from "@kanopai/producer-data-access/hub";
import { sha256 } from "@kanopai/producer-database/sql";
import type { GapReason } from "@kanopai/server/contract";
import {
  type CaseBlock,
  type CppClass,
  type CppFile,
  type CppMethod,
  caseBlocks,
  literalOf,
  localTypes,
  type MapEntry,
  type MessageMap,
  readCpp,
  splitArguments,
} from "./cpp.ts";
import { decodeNative, type NativeEncoding, type RcControl, type RcDialog, type RcMenu, readRc } from "./rc.ts";
import type { End, EntryNode, Finding, TemplateNode } from "./scan.ts";

export const DEFAULT_PLACEHOLDER_CAPTIONS = "Dialog,Dialogue,Dialog1,Caption,Title,Titre,Untitled,Sans titre";

const CPP = new Set([".cpp", ".cxx", ".cc", ".c++", ".h", ".hpp", ".hxx", ".hh", ".inl"]);
const isRc = (f: string) => extname(f).toLowerCase() === ".rc";

/** Whether a resource file of the repository declares a dialog or a menu: what turns the reading on by itself. */
export function hasWindowsScreens(files: readonly string[], bytes: (path: string) => Uint8Array): boolean {
  return files.some((f) => {
    if (!isRc(f)) return false;
    const rc = readRc(decodeNative(bytes(f)).text);
    return rc.dialogs.length + rc.menus.length > 0;
  });
}

export interface MfcStats {
  rc_files: number;
  dialogs: number;
  dialogs_with_class: number;
  dialogs_without_class: number;
  menus: number;
  /** Captions that name the screen, placeholders, dialogs without a CAPTION. */
  captions: number;
  placeholder_captions: number;
  without_caption: number;
  /** Titles set by code: literals and constants kept, expressions counted. */
  code_titles: number;
  code_titles_not_read: number;
  /** Screens that keep no name at all: the identifier is shown. */
  without_title: number;
  message_maps: number;
  map_entries: number;
  entry_points: number;
  /** Entry points whose method the technical graph holds, whose method is not in it, whose method nothing defines. */
  handlers: number;
  handlers_not_in_graph: number;
  handlers_not_found: number;
  handlers_of_mfc: number;
  push_buttons: number;
  buttons_linked: number;
  buttons_of_mfc: number;
  buttons_hidden_without_entry: number;
  buttons_without_entry: number;
  menu_commands: number;
  menu_commands_linked: number;
  menu_commands_of_mfc: number;
  menu_commands_without_entry: number;
  /** Calls that open a dialog (DoModal, Create): linked, of a common dialog of Windows, declared as gaps. */
  openings: number;
  openings_linked: number;
  openings_common: number;
  openings_gaps: number;
  /** Classes whose IDD names a dialog no resource file declares. */
  dialog_ids_not_found: number;
}

export interface MfcInput {
  files: readonly string[];
  bytes: (path: string) => Uint8Array;
  technical: TechnicalIndex;
  placeholderCaptions: readonly string[];
}

export interface MfcFindings {
  templates: TemplateNode[];
  entries: EntryNode[];
  findings: Finding[];
  stats: MfcStats;
  /** path:sha256 of the files read, for the snapshot. */
  hashes: string[];
  /** Classes that name a dialog no resource file of their library declares: "CItemDlg (IDD_ITEM)". */
  missingDialogs: string[];
}

/** Overrides that MFC calls without a message map entry in the class: the message or the button they answer. */
const VIRTUAL: Record<string, { id: string; event: string }> = {
  OnInitDialog: { id: "", event: "WM_INITDIALOG" },
  OnOK: { id: "IDOK", event: "BN_CLICKED" },
  OnCancel: { id: "IDCANCEL", event: "BN_CLICKED" },
  OnCommand: { id: "", event: "WM_COMMAND" },
};
/** Buttons and commands that MFC answers when the application does not. */
const MFC_BUTTONS = new Set(["IDOK", "IDCANCEL", "IDCLOSE", "IDHELP", "ID_HELP", "ID_APPLY_NOW"]);
const MFC_COMMANDS =
  /^(?:ID_(?:FILE|EDIT|WINDOW|HELP|CONTEXT_HELP|DEFAULT_HELP|NEXT_PANE|PREV_PANE|OLE)(?:_\w+)?|ID_APP_EXIT|ID_VIEW_(?:TOOLBAR|STATUS_BAR|REBAR))$/;
/** Handlers of the MFC base classes that an application names in its own maps. */
const MFC_HANDLERS =
  /^On(?:AppExit|File(?:New|Open|Close|Save|SaveAs|Print|PrintDirect|PrintPreview|PrintSetup|SendMail)|Help|HelpIndex|HelpFinder|HelpUsing|ContextHelp|OK|Cancel|CmdMsg)$/;
const COMMON_DIALOG =
  /^C(?:File|Print|PrintEx|Color|Font|FolderPicker|FindReplace|PageSetup|Ole\w*|MFC\w*)Dialog(?:Ex)?$|^CPropertySheet(?:Ex)?$/;
const MFC_DIALOG = /^C(?:Dialog|DialogEx|Wnd|FormView|PropertyPage|PropertySheet|DHtmlDialog)$/;
/** ON_WM_* macros whose method is not the macro's name written in words. */
const WM_METHODS: Record<string, string> = { WM_CTLCOLOR_REFLECT: "ctlcolor" };

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** How many leading directories two directories share. */
function shared(a: string, b: string): number {
  const x = a.split("/");
  const y = b.split("/");
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n] && x[n] !== "") n++;
  return n;
}

/** Two directories of one library: one holds the other, or they are side by side in it (src and res). */
function sameLibrary(a: string, b: string): boolean {
  if (a === b || a === "" || b === "" || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)) return true;
  const n = shared(a, b);
  return n > 0 && n >= Math.min(a.split("/").length, b.split("/").length) - 1;
}

/** The items of the nearest directory: the same one, else those with the longest shared path. */
export function nearest<T>(items: readonly T[], dir: string, dirOfItem: (t: T) => string): T[] {
  if (items.length <= 1) return [...items];
  const same = items.filter((t) => dirOfItem(t) === dir);
  if (same.length > 0) return same;
  const best = Math.max(...items.map((t) => shared(dirOfItem(t), dir)));
  return items.filter((t) => shared(dirOfItem(t), dir) === best);
}

/** A caption that names nothing: no letter, one character, or a word of the configured list. */
export function isPlaceholder(caption: string, placeholders: readonly string[]): boolean {
  const c = caption.replace(/&/g, "").trim();
  if ([...c].length <= 1 || !/\p{L}/u.test(c)) return true;
  return placeholders.some((p) => p.toLowerCase() === c.toLowerCase());
}

interface Class {
  name: string;
  file: string;
  line: number;
  base: string | null;
  idd: string | null;
  members: Map<string, string>;
  methods: CppMethod[];
  entries: Entry[];
  /** The dialog identifiers of the class itself. */
  ids: string[];
}

interface Entry {
  key: string;
  owner: Class;
  map: MapEntry;
  file: string;
  /** The methods that answer it, when the sources define them. */
  methods: CppMethod[];
  /** Set for one command of a switch: only its block is this entry's. */
  block: CaseBlock | null;
  /** The entry the command is dispatched from. */
  dispatchedBy: Entry | null;
  handler: string;
  basis: string;
  /** Labels of the controls and menu commands that send it. */
  labels: Set<string>;
  shown: boolean;
  hidden: boolean;
}

interface Screen {
  key: string;
  rc: string;
  dialog: RcDialog;
  others: RcDialog[];
  controls: RcControl[];
  classes: { class: Class; guess: boolean }[];
  node: TemplateNode;
  codeTitles: string[];
}

class MfcReader {
  readonly input: MfcInput;
  readonly stats: MfcStats;
  readonly findings: Finding[] = [];
  readonly hashes: string[] = [];
  private readonly sources = new Map<string, CppFile>();
  private readonly classes = new Map<string, Class[]>();
  private readonly screens = new Map<string, Screen>();
  private readonly screensOfId = new Map<string, Screen[]>();
  private readonly menus: { rc: string; menu: RcMenu; node: TemplateNode; key: string }[] = [];
  private readonly entries = new Map<string, Entry>();
  private readonly constants = new Map<string, { file: string; value: string }[]>();
  private readonly globals = new Map<string, { file: string; type: string }[]>();
  /** The numeric values given to the resource identifiers, by name. */
  private readonly numbers = new Map<string, { file: string; value: number }[]>();
  /** Classes whose dialog is not found, with the identifier they name. */
  readonly missingDialogs: string[] = [];
  /** Every identifier of a control or of a menu command. */
  private readonly resourceIds = new Set<string>();

  constructor(input: MfcInput) {
    this.input = input;
    this.stats = {
      rc_files: 0,
      dialogs: 0,
      dialogs_with_class: 0,
      dialogs_without_class: 0,
      menus: 0,
      captions: 0,
      placeholder_captions: 0,
      without_caption: 0,
      code_titles: 0,
      code_titles_not_read: 0,
      without_title: 0,
      message_maps: 0,
      map_entries: 0,
      entry_points: 0,
      handlers: 0,
      handlers_not_in_graph: 0,
      handlers_not_found: 0,
      handlers_of_mfc: 0,
      push_buttons: 0,
      buttons_linked: 0,
      buttons_of_mfc: 0,
      buttons_hidden_without_entry: 0,
      buttons_without_entry: 0,
      menu_commands: 0,
      menu_commands_linked: 0,
      menu_commands_of_mfc: 0,
      menu_commands_without_entry: 0,
      openings: 0,
      openings_linked: 0,
      openings_common: 0,
      openings_gaps: 0,
      dialog_ids_not_found: 0,
    };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Reading

  readResources(): void {
    for (const path of this.input.files) {
      if (!isRc(path)) continue;
      const bytes = this.input.bytes(path);
      const { text, encoding } = decodeNative(bytes);
      this.hashes.push(`${path}:${sha256(bytes)}`);
      this.stats.rc_files++;
      const eol: TemplateNode["lineEndings"] = !text.includes("\r\n")
        ? "lf"
        : /(?<!\r)\n/.test(text)
          ? "mixed"
          : "crlf";
      const rc = readRc(text);
      for (const d of rc.dialogs) {
        const key = `${path}#${d.id}`;
        const old = this.screens.get(key);
        for (const c of d.controls) this.resourceIds.add(c.id);
        if (old) {
          // The same dialog in another language of the same file: one screen, its controls together.
          old.others.push(d);
          old.controls.push(...d.controls);
          continue;
        }
        const node = this.node(path, encoding, eol, d, "screen");
        const screen: Screen = {
          key,
          rc: path,
          dialog: d,
          others: [],
          controls: [...d.controls],
          classes: [],
          node,
          codeTitles: [],
        };
        this.screens.set(key, screen);
        this.screensOfId.set(d.id, [...(this.screensOfId.get(d.id) ?? []), screen]);
      }
      for (const menu of rc.menus) {
        for (const i of menu.items) this.resourceIds.add(i.id);
        // A menu and a dialog may share an identifier: they are two resources.
        const name = this.screens.has(`${path}#${menu.id}`) ? `${menu.id}/menu` : menu.id;
        const key = `${path}#${name}`;
        const known = this.menus.find((m) => m.key === key);
        if (known) {
          known.menu.items.push(...menu.items);
          continue;
        }
        const node = this.node(path, encoding, eol, menu, "menu");
        node.widget = { kind: "menu", name };
        this.menus.push({ rc: path, menu: { ...menu, items: [...menu.items] }, node, key });
      }
    }
    this.stats.dialogs = this.screens.size;
    this.stats.menus = this.menus.length;
  }

  private node(
    path: string,
    encoding: NativeEncoding,
    lineEndings: TemplateNode["lineEndings"],
    r: { id: string; line: number; lines: number; source: string },
    kind: "screen" | "menu",
  ): TemplateNode {
    return {
      path,
      engine: "mfc",
      role: kind === "screen" ? "page" : "fragment",
      title: null,
      encoding,
      lineEndings,
      contentHash: sha256(r.source),
      lines: r.lines,
      forms: 0,
      scriptlets: 0,
      problems: [],
      widget: { kind, name: r.id },
      native: { line: r.line, caption: null, placeholder: false, codeTitles: [], classes: [], hiddenControls: [] },
    };
  }

  readSources(): void {
    for (const path of this.input.files) {
      if (!CPP.has(extname(path).toLowerCase())) continue;
      const bytes = this.input.bytes(path);
      this.hashes.push(`${path}:${sha256(bytes)}`);
      const f = readCpp(path, decodeNative(bytes).text);
      this.sources.set(path, f);
      for (const c of f.constants)
        this.constants.set(c.name, [...(this.constants.get(c.name) ?? []), { file: path, value: c.value }]);
      for (const g of f.globals)
        this.globals.set(g.name, [...(this.globals.get(g.name) ?? []), { file: path, type: g.type }]);
      for (const n of f.numbers)
        this.numbers.set(n.name, [...(this.numbers.get(n.name) ?? []), { file: path, value: n.value }]);
      for (const c of f.classes) this.addClass(c);
    }
    for (const f of this.sources.values()) {
      for (const m of f.maps) if (!this.classes.has(m.owner)) this.addClass(this.undeclared(m));
      for (const m of f.methods) for (const c of this.classOf(m.owner, f.path).found) c.methods.push(m);
    }
  }

  private undeclared(m: MessageMap): CppClass {
    return { name: m.owner, file: m.file, line: 1, base: m.base, idd: null, members: new Map() };
  }

  private addClass(c: CppClass): void {
    const list = this.classes.get(c.name) ?? [];
    const same = list.find((x) => x.file === c.file);
    if (same) {
      // Two declarations of one class in one file: the branches of an #if.
      same.base ??= c.base;
      same.idd ??= c.idd;
      for (const [k, v] of c.members) if (!same.members.has(k)) same.members.set(k, v);
      return;
    }
    list.push({ ...c, methods: [], entries: [], ids: [] });
    this.classes.set(c.name, list);
  }

  /** The class a name stands for in a file: the file's own, one it includes, the nearest; several stay several. */
  private classOf(name: string, from: string): { found: Class[]; guess: boolean } {
    const all = this.classes.get(name) ?? [];
    if (all.length <= 1) return { found: all, guess: false };
    const own = all.filter((c) => c.file === from);
    if (own.length > 0) return { found: own, guess: false };
    const includes = this.sources.get(from)?.includes;
    const included = all.filter((c) => includes?.has(baseName(c.file).toLowerCase()));
    const found = nearest(included.length > 0 ? included : all, dirOf(from), (c) => dirOf(c.file));
    return { found, guess: found.length > 1 };
  }

  private baseOf(c: Class): Class | null {
    if (c.base === null || c.base === c.name) return null;
    const b = this.classOf(c.base, c.file).found;
    return b.length === 1 ? (b[0] as Class) : null;
  }

  /** The class, then its bases of the repository. */
  private lineage(c: Class): Class[] {
    const out = [c];
    for (let b = this.baseOf(c); b !== null && !out.includes(b) && out.length < 10; b = this.baseOf(b)) out.push(b);
    return out;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Dialog -> class

  /** The value of an identifier in the library of a directory; null when it has none, or two. */
  private numberOf(id: string, dir: string): number | null {
    if (/^\d+$/.test(id)) return Number(id);
    const near = nearest(
      (this.numbers.get(id) ?? []).filter((n) => sameLibrary(dirOf(n.file), dir)),
      dir,
      (n) => dirOf(n.file),
    );
    const values = new Set(near.map((n) => n.value));
    return values.size === 1 ? (near[0] as { value: number }).value : null;
  }

  /** Windows compares numbers: two names of one value in one library are one identifier. */
  private sameId(a: string, dirA: string, b: string, dirB: string): boolean {
    if (a === b) return true;
    if (!sameLibrary(dirA, dirB)) return false;
    const n = this.numberOf(a, dirA);
    return n !== null && n !== 0 && n === this.numberOf(b, dirB);
  }

  /**
   * The dialogs an identifier names, seen from the directory of a class: those of its own library, by name then by
   * value, else the only one of the repository. Several libraries that are not the class's say nothing.
   */
  private dialogs(id: string, from: string): { found: Screen[]; guess: boolean } {
    const dir = dirOf(from);
    const named = this.screensOfId.get(id) ?? [];
    let own = named.filter((s) => sameLibrary(dirOf(s.rc), dir));
    if (own.length === 0)
      own = [...this.screens.values()].filter((s) => this.sameId(id, dir, s.dialog.id, dirOf(s.rc)));
    // The only dialog of that name, in a library that is not the class's: likely, not certain.
    if (own.length === 0) return { found: named.length === 1 ? named : [], guess: named.length === 1 };
    const found = nearest(own, dir, (s) => dirOf(s.rc));
    return { found, guess: found.length > 1 };
  }

  private *allClasses(): Generator<Class> {
    for (const list of this.classes.values()) yield* list;
  }

  /** The dialogs of a class, its own or those of the base it derives from. */
  private screensOf(c: Class): { screen: Screen; guess: boolean }[] {
    for (const k of this.lineage(c)) {
      if (k.ids.length === 0) continue;
      return k.ids.flatMap((id) => {
        const d = this.dialogs(id, k.file);
        return d.found.map((screen) => ({ screen, guess: d.guess }));
      });
    }
    return [];
  }

  linkClasses(): void {
    for (const c of this.allClasses()) {
      // What the constructor gives its base wins over IDD, which it usually names.
      const constructors = c.methods.filter((m) => m.name === c.name);
      const written = constructors.flatMap((m) => m.initialisers);
      const literal = written.filter((i) => this.screensOfId.has(i));
      const byIdd = c.idd !== null && (literal.length === 0 || written.some((i) => /(?:^|::)IDD$/.test(i)));
      c.ids = [...new Set([...literal, ...(byIdd ? [c.idd as string] : [])])];
      if (c.ids.length > 0 && !c.ids.some((id) => this.dialogs(id, c.file).found.length > 0)) {
        this.stats.dialog_ids_not_found++;
        this.missingDialogs.push(`${c.name} (${c.ids.join(", ")})`);
        c.ids = [];
      }
    }
    for (const c of this.allClasses())
      for (const { screen, guess } of this.screensOf(c)) screen.classes.push({ class: c, guess });
  }

  // -------------------------------------------------------------------------------------------------------------
  // Message maps

  private entry(e: Omit<Entry, "key" | "labels" | "shown" | "hidden">): Entry {
    const id = e.map.id === "" ? "" : `/${e.map.id}`;
    const url = `/${e.file}#${e.owner.name}${id}/${e.map.event}`.replace(/\s/g, "%20");
    const key = `entry_point:ANY:${url}`;
    const old = this.entries.get(key);
    if (old) return old;
    const entry: Entry = { ...e, key, labels: new Set(), shown: false, hidden: false };
    this.entries.set(key, entry);
    e.owner.entries.push(entry);
    return entry;
  }

  /** The definitions of a method in a class or the bases it inherits it from; in the file of the map first. */
  private definitions(c: Class, name: string, file: string): CppMethod[] {
    for (const k of this.lineage(c)) {
      const all = k.methods.filter((m) => m.name === name);
      if (all.length === 0) continue;
      const here = all.filter((m) => m.file === file);
      const kept = here.length > 0 ? here : nearest(all, dirOf(file), (m) => dirOf(m.file));
      // Overloads of one file are one name: the first; two files are two candidates.
      return [...new Map([...kept].reverse().map((m) => [m.file, m])).values()].reverse();
    }
    return [];
  }

  private windowsMethod(c: Class, event: string): string | null {
    const wanted = WM_METHODS[event] ?? `on${event.slice(3).replace(/_/g, "").toLowerCase()}`;
    for (const k of this.lineage(c)) {
      const m = k.methods.find((x) => x.name.toLowerCase() === wanted);
      if (m) return m.name;
    }
    return null;
  }

  readMaps(): void {
    for (const f of this.sources.values()) {
      for (const map of f.maps) {
        this.stats.message_maps++;
        for (const owner of this.classOf(map.owner, f.path).found.slice(0, 1)) {
          owner.base ??= map.base;
          for (const e of map.entries) {
            this.stats.map_entries++;
            const colon = e.handler.lastIndexOf("::");
            const qualifier = colon < 0 ? "" : e.handler.slice(0, colon);
            const name = e.macro.startsWith("ON_WM_")
              ? this.windowsMethod(owner, e.event)
              : e.handler.slice(colon < 0 ? 0 : colon + 2);
            const named =
              qualifier !== "" && qualifier !== owner.name ? this.classOf(qualifier, f.path).found[0] : owner;
            const methods = name === null || !named ? [] : this.definitions(named, name, f.path);
            const by = methods[0]?.owner ?? (qualifier || owner.name);
            this.entry({
              owner,
              map: e,
              file: f.path,
              methods,
              block: null,
              dispatchedBy: null,
              handler: name === null ? `${owner.name}::${e.macro}` : `${by}::${name}`,
              basis: `message map of ${owner.name}: ${e.macro}`,
            });
          }
        }
      }
    }
    // The overrides MFC calls by itself, for the classes that are a screen.
    for (const c of this.allClasses()) {
      if (this.screensOf(c).length === 0) continue;
      for (const [name, v] of Object.entries(VIRTUAL)) {
        const m = c.methods.find((x) => x.name === name);
        if (!m) continue;
        if (v.id !== "" && c.entries.some((e) => e.map.id === v.id && e.map.event !== "UPDATE_COMMAND_UI")) continue;
        this.entry({
          owner: c,
          map: { macro: name, event: v.event, id: v.id, range: false, handler: name, line: m.line },
          file: m.file,
          methods: [m],
          block: null,
          dispatchedBy: null,
          handler: `${c.name}::${name}`,
          basis: `override of the virtual method ${name}`,
        });
      }
    }
    // One handler for many commands: each case of its switch is a command of its own.
    for (const e of [...this.entries.values()]) {
      if (!e.map.range && e.map.event !== "WM_COMMAND") continue;
      if (e.map.event === "UPDATE_COMMAND_UI") continue;
      for (const m of e.methods) {
        const f = this.sources.get(m.file) as CppFile;
        for (const b of caseBlocks(f, m)) {
          for (const id of b.ids) {
            if (!this.resourceIds.has(id)) continue;
            const command = this.entry({
              owner: e.owner,
              map: { macro: "case", event: "COMMAND", id, range: false, handler: m.name, line: b.line },
              file: m.file,
              methods: [m],
              block: b,
              dispatchedBy: e,
              handler: e.handler,
              basis: `case ${id} of ${e.handler}: the method answers several commands`,
            });
            // A second switch of the method that also names the command: its other cases are not this command's either.
            if (command.block && command.block !== b)
              command.block = { ...command.block, others: [...command.block.others, ...b.others] };
          }
        }
      }
    }
    this.stats.entry_points = this.entries.size;
  }

  private entryEnd(e: Entry): End {
    return { graph: "own", key: e.key, type: "entry_point" };
  }

  private screenEnd(key: string): End {
    return { graph: "own", key: `template:${key}`, type: "template" };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Screen -> entry point

  private send(
    source: End,
    e: Entry,
    at: { path: string; line: number },
    o: { control?: RcControl | { id: string; label: string }; guess: boolean; why?: string },
  ): void {
    const hidden = o.control !== undefined && "hidden" in o.control && o.control.hidden;
    if (o.control) {
      if (o.control.label !== "") e.labels.add(o.control.label);
      if (hidden) e.hidden = true;
      else e.shown = true;
    }
    this.findings.push({
      type: "submits_to",
      source,
      target: this.entryEnd(e),
      ...at,
      guess: o.guess,
      ...(o.why ? { why: o.why } : {}),
      native: {
        event: e.map.event,
        ...(o.control ? { control: o.control.id, label: o.control.label, hidden } : {}),
      },
    });
  }

  linkControls(): void {
    for (const s of this.screens.values()) {
      const source = this.screenEnd(s.key);
      const byId = new Map<string, RcControl[]>();
      for (const c of s.controls) byId.set(c.id, [...(byId.get(c.id) ?? []), c]);
      const answered = new Set<string>();
      for (const { class: c, guess } of s.classes) {
        const seen = new Set<string>();
        const elsewhere = this.screensOf(c).filter((x) => x.screen !== s);
        this.lineage(c).forEach((k, depth) => {
          for (const e of k.entries) {
            const id = `${e.map.id}/${e.map.event}`;
            if (seen.has(id)) continue;
            const named = byId.get(e.map.id);
            const controls =
              named ??
              (e.map.id === "" || e.map.range
                ? []
                : s.controls.filter((x) => this.sameId(e.map.id, dirOf(e.file), x.id, dirOf(s.rc))));
            // What a base answers counts for the controls this dialog holds; its window messages stay with the base.
            if (depth > 0 && controls.length === 0) continue;
            seen.add(id);
            for (const control of controls) {
              answered.add(control.id);
              this.send(
                source,
                e,
                { path: s.rc, line: control.line },
                {
                  control,
                  guess,
                  ...(guess
                    ? { why: "the dialog identifier is declared in several resource files, or in another library" }
                    : {}),
                },
              );
            }
            if (controls.length > 0) continue;
            const menu = this.menus.some((m) => m.menu.items.some((i) => i.id === e.map.id));
            if (menu || elsewhere.some((x) => x.screen.controls.some((y) => y.id === e.map.id))) continue;
            // IDOK and IDCANCEL come from the keyboard too; a window message comes from no control.
            const free = e.map.id === "" || e.map.range || e.map.id === "IDOK" || e.map.id === "IDCANCEL";
            this.send(
              source,
              e,
              { path: s.rc, line: s.dialog.line },
              {
                guess: guess || !free,
                ...(free ? {} : { why: `the dialog's resource declares no control ${e.map.id}` }),
              },
            );
          }
        });
      }
      const pushes = new Map(s.controls.filter((c) => c.push).map((c) => [c.id, c]));
      for (const c of pushes.values()) {
        if (/^(?:|-1|0|65535|IDC_STATIC)$/.test(c.id)) continue;
        this.stats.push_buttons++;
        if (answered.has(c.id)) this.stats.buttons_linked++;
        else if (MFC_BUTTONS.has(c.id)) this.stats.buttons_of_mfc++;
        else if (c.hidden) this.stats.buttons_hidden_without_entry++;
        else if (s.classes.length > 0) {
          this.stats.buttons_without_entry++;
          const owner = (s.classes[0] as { class: Class }).class.name;
          this.unanswered(source, s.rc, c, `${owner}::${c.id}`, `no message map of ${owner} or its bases answers it`);
        }
      }
    }
  }

  private unanswered(
    source: End,
    path: string,
    c: { id: string; label: string; line: number },
    name: string,
    hint: string,
  ) {
    this.findings.push({
      type: "submits_to",
      source,
      target: {
        graph: "gap",
        expected: "method",
        name,
        reason: "unresolved_target",
        hint: `"${c.label}" (${c.id}): ${hint}`,
        searched: ["the message maps of the repository"],
      },
      path,
      line: c.line,
      guess: false,
      native: { event: "", control: c.id, label: c.label, hidden: false },
    });
  }

  linkMenus(): void {
    const commandsOf = [...this.entries.values()].filter(
      (e) => e.map.id !== "" && !e.map.range && /^(?:COMMAND|BN_CLICKED|UPDATE_COMMAND_UI)$/.test(e.map.event),
    );
    const byId = new Map<string, Entry[]>();
    for (const e of commandsOf) byId.set(e.map.id, [...(byId.get(e.map.id) ?? []), e]);
    for (const m of this.menus) {
      const source = this.screenEnd(m.key);
      for (const i of m.menu.items) {
        this.stats.menu_commands++;
        const dir = dirOf(m.rc);
        const inLibrary = (list: Entry[]) => list.filter((e) => sameLibrary(dirOf(e.file), dir));
        let all = inLibrary(byId.get(i.id) ?? []);
        if (all.length === 0)
          all = inLibrary(commandsOf).filter((e) => this.sameId(i.id, dir, e.map.id, dirOf(e.file)));
        const far = all.length === 0 && (byId.get(i.id) ?? []).length === 1;
        if (far) all = byId.get(i.id) as Entry[];
        const commands = nearest(
          all.filter((e) => e.map.event !== "UPDATE_COMMAND_UI"),
          dir,
          (e) => dirOf(e.file),
        );
        const owners = new Set(commands.map((e) => e.owner));
        const guess = far || owners.size > 1;
        const updates = all.filter((e) => e.map.event === "UPDATE_COMMAND_UI" && owners.has(e.owner));
        for (const e of [...commands, ...updates])
          this.send(
            source,
            e,
            { path: m.rc, line: i.line },
            {
              control: i,
              guess,
              ...(guess
                ? { why: far ? "answered by a class of another library" : "several classes answer this command" }
                : {}),
            },
          );
        if (commands.length > 0) this.stats.menu_commands_linked++;
        else if (MFC_COMMANDS.test(i.id)) this.stats.menu_commands_of_mfc++;
        else {
          this.stats.menu_commands_without_entry++;
          this.unanswered(source, m.rc, i, `${m.rc}#${i.id}`, "no ON_COMMAND and no case of a command range names it");
        }
      }
    }
    // The menus a dialog shows: its MENU statement, or LoadMenu in its class.
    for (const s of this.screens.values()) {
      const shown: { id: string; path: string; line: number }[] = [];
      for (const d of [s.dialog, ...s.others]) if (d.menu) shown.push({ id: d.menu, path: s.rc, line: d.line });
      for (const { class: c } of s.classes)
        for (const m of c.methods) {
          const f = this.sources.get(m.file) as CppFile;
          for (const x of f.code
            .slice(m.start, m.end)
            .matchAll(/\bLoadMenu[AW]?\s*\(\s*(?:MAKEINTRESOURCE[AW]?\s*\(\s*)?(\w+)/g))
            shown.push({ id: x[1] as string, path: m.file, line: f.lineAt(m.start + x.index) });
        }
      for (const x of shown) {
        const found = nearest(
          this.menus.filter((m) => m.menu.id === x.id),
          dirOf(s.rc),
          (m) => dirOf(m.rc),
        );
        for (const m of found)
          this.findings.push({
            type: "includes",
            source: this.screenEnd(s.key),
            target: this.screenEnd(m.key),
            path: x.path,
            line: x.line,
            guess: found.length > 1,
            mechanism: "mfc_menu",
            written: x.id,
          });
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Entry point -> method

  /** The technical node of a method, or null. */
  private async technical(m: CppMethod): Promise<TechSymbol | null> {
    const suffix = `${m.owner}::${m.name}`;
    const t = await this.input.technical.symbols(m.file);
    if (t === null) return null;
    const all = t.symbols.filter(
      (s) => s.type === "method" && (s.qualifiedName === suffix || s.qualifiedName.endsWith(`::${suffix}`)),
    );
    const here = all.find((s) => s.startLine <= m.line && m.line <= s.endLine);
    if (here || all.length > 0) return here ?? (all.sort((a, b) => a.startLine - b.startLine)[0] as TechSymbol);
    return t.truncated ? this.input.technical.node(`method:${m.file}#${suffix}`) : null;
  }

  async linkHandlers(): Promise<void> {
    for (const e of this.entries.values()) {
      const base = { type: "code_implements" as const, target: this.entryEnd(e), basis: e.basis };
      if (e.dispatchedBy)
        this.findings.push({
          type: "dispatches",
          source: this.entryEnd(e.dispatchedBy),
          target: this.entryEnd(e),
          path: e.file,
          line: e.map.line,
          guess: false,
        });
      let found = false;
      const guess = e.methods.length > 1;
      for (const m of e.methods) {
        const s = await this.technical(m);
        if (s === null) continue;
        found = true;
        this.findings.push({
          ...base,
          source: { graph: "technical", key: s.key, type: s.type },
          path: m.file,
          line: m.line,
          guess,
          ...(e.block && e.block.others.length > 0 ? { otherLines: e.block.others } : {}),
          ...(guess ? { why: "several files define this method" } : {}),
        });
      }
      if (found) {
        this.stats.handlers++;
        continue;
      }
      const m = e.methods[0];
      const [owner = "", name = ""] = e.handler.split("::");
      const mfc = m === undefined && (MFC_HANDLERS.test(name) || !this.classes.has(owner));
      let reason: GapReason = "unresolved_target";
      let hint = `no method ${e.handler} is defined in the sources read (${e.map.macro} at ${e.file}:${e.map.line})`;
      if (m) {
        this.stats.handlers_not_in_graph++;
        hint = `defined at ${m.file}:${m.line}, but the technical graph holds no method node for it`;
      } else if (mfc) {
        this.stats.handlers_of_mfc++;
        reason = "external_dependency";
        hint = `a handler of the MFC library, or of a class outside the repository (${e.map.macro})`;
      } else this.stats.handlers_not_found++;
      this.findings.push({
        ...base,
        source: {
          graph: "gap",
          expected: "method",
          name: e.handler,
          reason,
          hint,
          searched: ["the C++ sources of the repository", this.input.technical.graph],
        },
        path: e.file,
        line: e.map.line,
        guess: false,
      });
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Titles

  private constant(name: string, from: string): string | null {
    const all = this.constants.get(name) ?? [];
    const one = (list: { value: string }[]) => {
      const values = new Set(list.map((c) => c.value));
      return values.size === 1 ? ([...values][0] as string) : null;
    };
    const includes = this.sources.get(from)?.includes;
    return (
      one(all.filter((c) => c.file === from)) ??
      one(all) ??
      one(all.filter((c) => includes?.has(baseName(c.file).toLowerCase()))) ??
      one(nearest(all, dirOf(from), (c) => dirOf(c.file)))
    );
  }

  titles(): void {
    for (const s of this.screens.values()) {
      const written = new Set<string>();
      for (const { class: c } of s.classes) {
        for (const m of c.methods) {
          const f = this.sources.get(m.file) as CppFile;
          for (const x of f.bare
            .slice(m.start, m.end)
            .matchAll(/(?<![\w:]|(?:\.|->)\s*)(?:this\s*->\s*|CWnd\s*::\s*)?SetWindowText[AW]?\s*\(/g)) {
            const open = m.start + x.index + x[0].length;
            let depth = 1;
            let close = open;
            for (; close < m.end && depth > 0; close++) {
              if (f.bare[close] === "(") depth++;
              else if (f.bare[close] === ")") depth--;
            }
            const args = splitArguments(f.code.slice(open, close - 1));
            const arg = (args[0] ?? "").replace(/^(?:_T|TEXT|CString)\s*\(\s*(\w+)\s*\)$/, "$1");
            const value = literalOf(arg) ?? (/^[A-Za-z_]\w*$/.test(arg) ? this.constant(arg, m.file) : null);
            if (args.length !== 1 || value === null) this.stats.code_titles_not_read++;
            else if (cleanTitle(value) !== "") written.add(cleanTitle(value));
          }
        }
      }
      s.codeTitles = [...written];
      this.stats.code_titles += written.size;
      const native = s.node.native as NonNullable<TemplateNode["native"]>;
      const captions = [s.dialog, ...s.others].map((d) => d.caption).filter((c) => c !== null);
      const caption = captions[0] ?? null;
      const placeholder = caption !== null && isPlaceholder(caption, this.input.placeholderCaptions);
      if (caption === null) this.stats.without_caption++;
      else if (placeholder) this.stats.placeholder_captions++;
      else {
        this.stats.captions++;
        s.node.title = cleanTitle(caption);
      }
      for (const other of captions.slice(1)) {
        const t = cleanTitle(other);
        if (!isPlaceholder(other, this.input.placeholderCaptions) && t !== s.node.title && !s.codeTitles.includes(t))
          s.codeTitles.push(t);
      }
      native.caption = caption;
      native.placeholder = placeholder;
      native.codeTitles = s.codeTitles.filter((t) => t !== s.node.title);
      if (s.node.title === null && native.codeTitles.length === 0) this.stats.without_title++;
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Handler -> dialog it opens

  /** The type of a member or of a global of the file. */
  private memberType(name: string, c: Class | undefined, f: CppFile): string | null {
    if (c) for (const k of this.lineage(c)) if (k.members.has(name)) return k.members.get(name) as string;
    const g = new RegExp(`^(?:static\\s+|extern\\s+)?([A-Za-z_]\\w*)\\s*[*&]?\\s*\\b${name}\\s*[;=(]`, "m").exec(
      f.bare,
    );
    if (g) return g[1] as string;
    // extern CAboutDlg g_about; in a header the file includes, directly or not: that of its library.
    const near = nearest(
      (this.globals.get(name) ?? []).filter((x) => sameLibrary(dirOf(x.file), dirOf(f.path))),
      dirOf(f.path),
      (x) => dirOf(x.file),
    );
    return new Set(near.map((x) => x.type)).size === 1 ? (near[0] as { type: string }).type : null;
  }

  async linkOpenings(): Promise<void> {
    const byMethod = new Map<CppMethod, Entry[]>();
    for (const e of this.entries.values())
      if (e.map.event !== "UPDATE_COMMAND_UI")
        for (const m of e.methods) byMethod.set(m, [...(byMethod.get(m) ?? []), e]);
    const done = new Set<string>();
    for (const c of this.allClasses()) {
      for (const m of c.methods) {
        // A method found under two classes of one name is read once.
        const id = `${m.file}:${m.start}`;
        if (done.has(id)) continue;
        done.add(id);
        await this.openingsOf(c, m, byMethod.get(m) ?? []);
      }
    }
  }

  private async openingsOf(c: Class, m: CppMethod, entries: Entry[]): Promise<void> {
    const f = this.sources.get(m.file) as CppFile;
    const body = f.bare.slice(m.start, m.end);
    const previous = new Map<string, number>();
    for (const x of body.matchAll(/(?:\.|->)\s*(DoModal|Create)\s*\(\s*(\w*)/g)) {
      const at = m.start + x.index;
      const modal = x[1] === "DoModal";
      const named = this.screensOfId.has(x[2] as string) ? (x[2] as string) : null;
      if (!modal && named === null) continue;
      const before = f.bare.slice(Math.max(m.start, at - 200), at);
      const r = /(\.|->)?\s*\b([A-Za-z_]\w*)\s*(\[[^\]]*\]|\([^()]*\))?\s*\)?\s*$/.exec(before);
      const receiver = r?.[2] ?? "";
      if (receiver === "this") continue;
      this.stats.openings++;
      const nested = r?.[1] !== undefined && !/\bthis\s*->\s*\w+\s*(?:\[[^\]]*\])?\s*$/.test(before);
      let types: string[] = [];
      if (r?.[3]?.startsWith("(")) types = this.classes.has(receiver) || /^C[A-Z]/.test(receiver) ? [receiver] : [];
      else if (receiver !== "" && !nested) {
        types = localTypes(f, m, receiver, at, previous.get(receiver) ?? 0);
        if (types.length === 0) types = [this.memberType(receiver, c, f)].filter((t) => t !== null);
      }
      previous.set(receiver, at);

      const line = f.lineAt(at);
      const mechanism = modal ? "do_modal" : "create";
      const targets: { end: End; guess: boolean; written: string }[] = [];
      if (named !== null) {
        const d = this.dialogs(named, m.file);
        for (const s of d.found) targets.push({ end: this.screenEnd(s.key), guess: d.guess, written: named });
      } else if (types.length > 0 && types.every((t) => COMMON_DIALOG.test(t) && !this.classes.has(t))) {
        this.stats.openings_common++;
        continue;
      } else {
        for (const t of types) {
          const k = this.classOf(t, m.file);
          const screens = k.found.flatMap((x) => this.screensOf(x));
          for (const { screen, guess } of screens)
            targets.push({ end: this.screenEnd(screen.key), guess: guess || k.guess, written: t });
          if (screens.length === 0) targets.push(this.unknownDialog(t, `${m.owner}::${m.name}`));
        }
      }
      if (targets.length === 0)
        targets.push({
          end: {
            graph: "gap",
            expected: "other",
            name: `${m.owner}::${m.name} ${receiver || "?"}.${x[1]}`,
            reason: "unresolved_target",
            hint: "a dialog is opened through an expression whose class is not written here",
            searched: ["the method, the members of its class and the globals of its file"],
          },
          guess: false,
          written: `${receiver}.${x[1]}`,
        });
      if (targets.some((t) => t.end.graph !== "gap")) this.stats.openings_linked++;
      else this.stats.openings_gaps++;

      for (const source of await this.openers(m, entries, at))
        for (const t of targets)
          this.findings.push({
            type: "navigates",
            source,
            target: t.end,
            path: m.file,
            line,
            guess: t.guess,
            ...(t.guess ? { why: "several classes or dialogs have this name" } : {}),
            mechanism,
            written: t.written,
          });
    }
  }

  private unknownDialog(type: string, where: string): { end: End; guess: boolean; written: string } {
    const outside = !this.classes.has(type);
    return {
      end: {
        graph: "gap",
        expected: "template",
        name: type,
        reason: outside && !MFC_DIALOG.test(type) ? "external_dependency" : "unresolved_target",
        hint: outside
          ? `opened by ${where}: the class is not in the sources read`
          : `opened by ${where}: no dialog of a resource file is known for this class`,
        searched: ["the resource files and the C++ sources of the repository"],
      },
      guess: false,
      written: type,
    };
  }

  /** What opens the dialog: the command of the case, else the entry points of the method, else the method itself. */
  private async openers(m: CppMethod, entries: Entry[], at: number): Promise<End[]> {
    const inCase = entries.filter((e) => e.block && e.block.start <= at && at < e.block.end);
    if (inCase.length > 0) return inCase.map((e) => this.entryEnd(e));
    const whole = entries.filter((e) => e.block === null);
    if (whole.length > 0) return whole.map((e) => this.entryEnd(e));
    const s = await this.technical(m);
    if (s) return [{ graph: "technical", key: s.key, type: s.type }];
    const file = await this.input.technical.file(m.file);
    return file ? [{ graph: "technical", key: file.key, type: "file" }] : [];
  }

  // -------------------------------------------------------------------------------------------------------------
  // Result

  async classLinks(): Promise<void> {
    for (const s of this.screens.values()) {
      const native = s.node.native as NonNullable<TemplateNode["native"]>;
      native.hiddenControls = [...new Set(s.controls.filter((c) => c.hidden).map((c) => c.id))].sort();
      native.classes = [...new Set(s.classes.map((x) => x.class.name))].sort();
      if (s.classes.length === 0) {
        this.stats.dialogs_without_class++;
        s.node.gap = {
          reason: "unresolved_target",
          detail: `no class of the sources read names the dialog ${s.dialog.id} (${s.rc}:${s.dialog.line})`,
        };
        continue;
      }
      this.stats.dialogs_with_class++;
      for (const { class: c, guess } of s.classes) {
        // The class node is optional: the attribute classes keeps the name when the technical graph lacks it.
        const t = await this.input.technical.symbols(c.file);
        const node = t?.symbols.find((x) => (x.type === "class" || x.type === "struct") && x.name === c.name);
        if (node?.type !== "class") continue;
        this.findings.push({
          type: "calls_code",
          source: this.screenEnd(s.key),
          target: { graph: "technical", key: node.key, type: node.type },
          path: c.file,
          line: c.line,
          guess,
          ...(guess
            ? { why: "the dialog identifier is declared in several resource files, or in another library" }
            : {}),
          mechanism: "dialog_class",
          written: c.name,
        });
      }
    }
  }

  result(): MfcFindings {
    const entries: EntryNode[] = [...this.entries.values()].map((e) => {
      const name = [...e.labels].slice(0, 3).join(" / ") || e.map.id || e.map.event;
      return {
        key: e.key,
        label: `${name} (${e.handler})`.slice(0, 300),
        kind: "windows_command",
        url: e.key.slice("entry_point:ANY:".length),
        httpMethod: "ANY",
        handler: e.handler,
        declaredIn: e.file,
        line: e.map.line,
        native: {
          event: e.map.event,
          ...(e.map.id ? { control: e.map.id } : {}),
          ...(e.labels.size > 0 ? { labels: [...e.labels] } : {}),
          hidden: e.hidden && !e.shown,
        },
      };
    });
    return {
      templates: [...[...this.screens.values()].map((s) => s.node), ...this.menus.map((m) => m.node)],
      entries,
      findings: this.findings,
      stats: this.stats,
      hashes: this.hashes,
      missingDialogs: this.missingDialogs,
    };
  }
}

const cleanTitle = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 300);

export async function mfcFindings(input: MfcInput): Promise<MfcFindings> {
  const r = new MfcReader(input);
  r.readResources();
  r.readSources();
  r.linkClasses();
  r.readMaps();
  r.linkControls();
  r.linkMenus();
  r.titles();
  await r.linkHandlers();
  await r.linkOpenings();
  await r.classLinks();
  return r.result();
}
