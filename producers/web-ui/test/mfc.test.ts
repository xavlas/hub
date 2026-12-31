// The Windows screens (web_ui@1.5.0) on a toy C++ repository written here: two applications that both declare IDD_ITEM,
// one resource file in UTF-16, a menu dispatched by a command range, and the shapes that must stay gaps.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MemoryTechnicalIndex, type TechFile } from "@kanopai/producer-data-access/hub";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configFromEnv } from "../src/config.ts";
import { caseBlocks, readCpp } from "../src/cpp.ts";
import { isPlaceholder } from "../src/mfc.ts";
import { parseToDelta, readsMfc } from "../src/pipeline.ts";
import { cleanLabel, decodeNative, readRc } from "../src/rc.ts";
import { checkDelta, toolPrincipal } from "./kernel.ts";

const ORDERS_RC = `#include "resource.h"
IDD_ITEM DIALOGEX 0, 0, 200, 100
STYLE DS_MODALFRAME | WS_CAPTION
CAPTION "Order item"
BEGIN
    DEFPUSHBUTTON   "&Save",IDC_BTN_SAVE,10,10,50,14
    PUSHBUTTON      "&Delete",IDC_BTN_DELETE,10,30,50,14,NOT WS_VISIBLE
    PUSHBUTTON      "&Print",IDC_BTN_PRINT,10,50,50,14
    PUSHBUTTON      "Lost",IDC_BTN_LOST,10,70,50,14
    PUSHBUTTON      "OK",IDOK,70,10,50,14
    PUSHBUTTON      "Cancel",IDCANCEL,70,30,50,14
END

IDD_LIST DIALOG 0, 0, 200, 100
CAPTION "Z"
BEGIN
    PUSHBUTTON      "Open ""item""",IDC_BTN_OPEN,10,10,50,14
END

IDD_ORPHAN DIALOG 0, 0, 200, 100
CAPTION "Nobody's"
BEGIN
    LTEXT           "Text",IDC_STATIC,10,10,50,14
END

IDR_MAIN MENU
BEGIN
    POPUP "&Orders"
    BEGIN
        MENUITEM "&Items...",                   IDM_ITEMS
        MENUITEM "&About",                      IDM_ABOUT
    END
END
`;

const FILES: Record<string, string | Buffer> = {
  "orders/orders.rc": ORDERS_RC,
  "orders/resource.h":
    "#define IDD_ITEM 101\n#define IDC_BTN_PRINT 1003\n#define IDC_BTN_PRINT_OLD 1003\n#define IDM_ITEMS 2001\n#define IDM_ABOUT 2002\n",
  "orders/ItemDlg.h": `class AFX_EXT_CLASS CItemDlg : public CDialog
{
public:
	CItemDlg(CWnd* pParent = NULL);
	enum { IDD = IDD_ITEM };
protected:
	virtual void OnOK();
	afx_msg void OnSave();
	DECLARE_MESSAGE_MAP()
};
`,
  "orders/ItemDlg.cpp": `#include "ItemDlg.h"
CItemDlg::CItemDlg(CWnd* pParent) : CDialog(CItemDlg::IDD, pParent) {}
BEGIN_MESSAGE_MAP(CItemDlg, CDialog)
	ON_BN_CLICKED(IDC_BTN_SAVE, &CItemDlg::OnSave)
	ON_BN_CLICKED(IDC_BTN_DELETE, OnDelete)
	ON_BN_CLICKED(IDC_BTN_PRINT_OLD, OnPrint)
	// ON_BN_CLICKED(IDC_BTN_LOST, OnLost)
END_MESSAGE_MAP()
void CItemDlg::OnSave() { UpdateData(TRUE); }
void CItemDlg::OnPrint() {}
void CItemDlg::OnOK() { CDialog::OnOK(); }
`,
  "orders/ListDlg.h": `class CListDlg : public CDialog
{
	enum { IDD = IDD_LIST };
	CString m_title;
};
`,
  "orders/ListDlg.cpp": `#include "ListDlg.h"
#include "ItemDlg.h"
BEGIN_MESSAGE_MAP(CListDlg, CDialog)
	ON_BN_CLICKED(IDC_BTN_OPEN, OnOpen)
END_MESSAGE_MAP()
BOOL CListDlg::OnInitDialog()
{
	CDialog::OnInitDialog();
	SetWindowText("Search the items");
	m_edit.SetWindowText("not a title");
	return TRUE;
}
void CListDlg::OnOpen()
{
	CItemDlg dlg;
	if (dlg.DoModal() == IDOK) return;
}
`,
  "orders/Globals.h": "extern CListDlg g_list;\n",
  "orders/MainFrm.cpp": `#include "Globals.h"
BEGIN_MESSAGE_MAP(CMainFrame, CFrameWnd)
	ON_COMMAND_RANGE(IDM_ITEMS, IDM_ABOUT, OnMenu)
END_MESSAGE_MAP()
void CMainFrame::OnMenu(UINT nCmdID)
{
	switch (nCmdID)
	{
	case IDM_ITEMS:
		g_list.DoModal();
		break;
	case IDM_ABOUT:
		m_unknown.DoModal();
		break;
	}
}
`,
  "billing/billing.rc": Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from(
      `IDD_ITEM DIALOGEX 0, 0, 200, 100\r\nCAPTION "Ligne facturée"\r\nBEGIN\r\n    PUSHBUTTON "&Créer",IDC_BTN_CREATE,1,1,50,14\r\nEND\r\n`,
      "utf16le",
    ),
  ]),
  "billing/BillItemDlg.h": "class CBillItemDlg : public CDialog\n{\n	enum { IDD = IDD_ITEM };\n};\n",
  "billing/BillItemDlg.cpp": `#include "BillItemDlg.h"
BEGIN_MESSAGE_MAP(CBillItemDlg, CDialog)
	ON_BN_CLICKED(IDC_BTN_CREATE, OnCreateItem)
END_MESSAGE_MAP()
void CBillItemDlg::OnCreateItem() {}
`,
  "legacy/legacy.rc": 'IDD_OLD DIALOG 0, 0, 10, 10\nCAPTION "Old"\nBEGIN\nEND\n',
  "legacy/web/old.jsp": '<html><title>Old</title><a href="/x.do">x</a></html>\n',
};

let root: string;

/** The methods the technical graph would hold: every one the sources define. */
function technical(): MemoryTechnicalIndex {
  const out: Record<string, Omit<TechFile, "key">> = {};
  for (const [path, text] of Object.entries(FILES)) {
    if (!path.endsWith(".cpp")) continue;
    const symbols = [...String(text).matchAll(/^(?:\w+ )?(C\w+)::(\w+)\(.*$/gm)].map((m) => {
      const line = String(text).slice(0, m.index).split("\n").length;
      return {
        key: `method:${path}#${m[1]}::${m[2]}`,
        type: "method",
        name: m[2] as string,
        qualifiedName: `${m[1]}::${m[2]}`,
        startLine: line,
        endLine: line,
      };
    });
    out[path] = { symbols, truncated: false };
  }
  return new MemoryTechnicalIndex("technical/toy", out);
}

let runs = 0;
async function parse(env: Record<string, string> = {}, ontology = "web_ui@1.5.0") {
  const c = configFromEnv({ APP: "toy", CODEBASE: root, EXCLUDE_DIRS: "legacy", ON_BEHALF_OF: "operator", ...env });
  const r = await parseToDelta({
    ...c,
    deltaFile: join(root, "..", `toy-${runs++}.ndjson`),
    technical: technical(),
    ontology,
    now: new Date("2026-12-22T12:00:00Z"),
  });
  const items = readFileSync(r.deltaFile, "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((l) => JSON.parse(l) as DeltaItem);
  return {
    r,
    items,
    nodes: items.filter((i): i is UpsertNodeItem => i.op === "upsert_node"),
    links: items.filter((i): i is UpsertLinkItem => i.op === "upsert_link"),
  };
}
const key = (r: unknown) => (r as { key: string }).key;
const LIST = "template:orders/orders.rc#IDD_LIST";
const ITEM = "template:orders/orders.rc#IDD_ITEM";
const BILL = "template:billing/billing.rc#IDD_ITEM";
const SAVE = "entry_point:ANY:/orders/ItemDlg.cpp#CItemDlg/IDC_BTN_SAVE/BN_CLICKED";
const OPEN = "entry_point:ANY:/orders/ListDlg.cpp#CListDlg/IDC_BTN_OPEN/BN_CLICKED";

const attributesOfImplementer = (p: { links: UpsertLinkItem[] }, entry: string) =>
  p.links.find((l) => l.type === "code_implements" && key(l.target) === entry)?.attributes ?? {};

beforeAll(() => {
  root = join(mkdtempSync(join(tmpdir(), "web-ui-mfc-")), "toy");
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
});
afterAll(() => rmSync(dirname(root), { recursive: true, force: true }));

describe("the readers", () => {
  it("reads dialogs, controls and menus of a resource file", () => {
    const rc = readRc(ORDERS_RC);
    expect(rc.dialogs.map((d) => [d.id, d.caption, d.line])).toEqual([
      ["IDD_ITEM", "Order item", 2],
      ["IDD_LIST", "Z", 14],
      ["IDD_ORPHAN", "Nobody's", 20],
    ]);
    expect(rc.dialogs[0]?.controls.filter((c) => c.hidden).map((c) => c.id)).toEqual(["IDC_BTN_DELETE"]);
    expect(rc.menus[0]?.items.map((i) => [i.id, i.label])).toEqual([
      ["IDM_ITEMS", "Orders > Items..."],
      ["IDM_ABOUT", "Orders > About"],
    ]);
  });

  it("decodes UTF-16, cleans labels, and knows a caption that names nothing", () => {
    expect(decodeNative(FILES["billing/billing.rc"] as Buffer)).toMatchObject({ encoding: "utf-16" });
    expect(cleanLabel("&Save")).toBe("Save");
    expect(isPlaceholder("Z", [])).toBe(true);
    expect(isPlaceholder("Dialog", ["Dialog"])).toBe(true);
    expect(isPlaceholder("Order item", ["Dialog"])).toBe(false);
  });

  it("reads a class declared with an export macro, and no commented map entry", () => {
    expect(readCpp("ItemDlg.h", String(FILES["orders/ItemDlg.h"])).classes[0]).toMatchObject({
      name: "CItemDlg",
      base: "CDialog",
      idd: "IDD_ITEM",
    });
    const f = readCpp("ItemDlg.cpp", String(FILES["orders/ItemDlg.cpp"]));
    expect(f.maps.flatMap((m) => m.entries.map((e) => e.id))).toEqual([
      "IDC_BTN_SAVE",
      "IDC_BTN_DELETE",
      "IDC_BTN_PRINT_OLD",
    ]);
  });
});

describe("the graph", () => {
  let p: Awaited<ReturnType<typeof parse>>;
  const targets = (type: string, from: string) =>
    p.links.filter((l) => l.type === type && key(l.source) === from).map((l) => key(l.target));
  const implementers = (entry: string) =>
    p.links.filter((l) => l.type === "code_implements" && key(l.target) === entry).map((l) => key(l.source));
  const attributes = (k: string) => p.nodes.find((n) => n.key === k)?.attributes;
  beforeAll(async () => {
    p = await parse();
  });

  it("goes from the dialog to the button to the method", () => {
    expect(attributes(ITEM)).toMatchObject({ engine: "mfc", title: "Order item", line: 2, classes: ["CItemDlg"] });
    expect(targets("submits_to", ITEM)).toContain(SAVE);
    expect(p.links.find((l) => l.type === "submits_to" && key(l.target) === SAVE)?.attributes).toMatchObject({
      controls: ["IDC_BTN_SAVE"],
      labels: ["Save"],
    });
    expect(implementers(SAVE)).toEqual(["method:orders/ItemDlg.cpp#CItemDlg::OnSave"]);
  });

  it("resolves one identifier declared by two libraries to the class's own", () => {
    expect(attributes(BILL)).toMatchObject({ title: "Ligne facturée", encoding: "utf-16", classes: ["CBillItemDlg"] });
    expect(targets("submits_to", BILL)).toEqual([
      "entry_point:ANY:/billing/BillItemDlg.cpp#CBillItemDlg/IDC_BTN_CREATE/BN_CLICKED",
    ]);
  });

  it("flags a caption that names nothing and takes the title the class sets on itself only", () => {
    expect(attributes(LIST)).toMatchObject({
      caption: "Z",
      caption_placeholder: true,
      code_titles: ["Search the items"],
    });
    expect(attributes(LIST)?.title).not.toBe("Z");
  });

  it("marks hidden controls, and matches two names of one number", () => {
    expect(attributes(ITEM)?.hidden_controls).toEqual(["IDC_BTN_DELETE"]);
    expect(targets("submits_to", ITEM)).toContain(
      "entry_point:ANY:/orders/ItemDlg.cpp#CItemDlg/IDC_BTN_PRINT_OLD/BN_CLICKED",
    );
  });

  it("links the overrides MFC calls, and leaves to MFC the buttons it answers", () => {
    expect(implementers("entry_point:ANY:/orders/ItemDlg.cpp#CItemDlg/IDOK/BN_CLICKED")).toEqual([
      "method:orders/ItemDlg.cpp#CItemDlg::OnOK",
    ]);
    expect(p.r.stats.mfc?.dialogs).toBe(4);
    expect(p.links.some((l) => JSON.stringify(l).includes("IDCANCEL"))).toBe(false);
  });

  it("keeps the name of what is missing: a handler, a button without an entry, a dialog without a class", () => {
    const gaps = p.items.filter((i) => "gap" in i && i.gap !== undefined).map((i) => JSON.stringify(i));
    for (const name of ["OnDelete", "IDC_BTN_LOST", "IDD_ORPHAN", "m_unknown"])
      expect(
        gaps.some((g) => g.includes(name)),
        name,
      ).toBe(true);
  });

  it("navigates from a handler to the dialog it opens, one command of a range at a time", () => {
    expect(targets("navigates", OPEN)).toEqual([ITEM]);
    const items = p.links.filter((l) => l.type === "navigates" && key(l.source).includes("CMainFrame/IDM_ITEMS"));
    expect(items.map((l) => key(l.target))).toEqual([LIST]);
    expect(targets("submits_to", "template:orders/orders.rc#IDR_MAIN").sort()).toEqual([
      "entry_point:ANY:/orders/MainFrm.cpp#CMainFrame/IDM_ABOUT/COMMAND",
      "entry_point:ANY:/orders/MainFrm.cpp#CMainFrame/IDM_ITEMS/COMMAND",
    ]);
  });

  it("says which lines of a shared handler run for the other commands", () => {
    const of = (id: string) =>
      p.links.find((l) => l.type === "code_implements" && key(l.target).includes(`CMainFrame/${id}/COMMAND`))
        ?.attributes?.other_command_lines;
    expect(of("IDM_ITEMS")).toEqual(["8-8", "12-15"]);
    expect(of("IDM_ABOUT")).toEqual(["8-11"]);
    expect(attributesOfImplementer(p, SAVE)).not.toHaveProperty("other_command_lines");
  });

  it("follows a case that falls through, and a break under a condition does not end it", () => {
    const f = readCpp(
      "a.cpp",
      `void A::M(int n)
{
	switch (n)
	{
	case ONE:
		One();
	case TWO:
		if (x) break;
	case THREE:
	{
		Three();
		break;
	}
	default:
		Other();
	}
	Always();
}
`,
    );
    const m = f.methods[0] as (typeof f.methods)[number];
    expect(caseBlocks(f, m).map((b) => [b.ids.join(), b.others])).toEqual([
      ["ONE", ["4-4", "14-16"]],
      ["TWO", ["4-6", "14-16"]],
      ["THREE", ["4-8", "14-16"]],
      ["", ["4-13"]],
    ]);
  });

  it("writes a delta the kernel accepts", () => {
    const v = checkDelta(
      p.r.header,
      p.items,
      toolPrincipal("web-ui", "web_ui/toy", ["application:toy", "repository:toy"]),
      (ref) => ({ ontology: "technical", type: ref.key.slice(0, ref.key.indexOf(":")) }),
    );
    expect(v).toEqual({ errors: [], endpointErrors: [], missing: [] });
  });
});

describe("the switch", () => {
  const reads = (env: Record<string, string>) => readsMfc(configFromEnv({ APP: "toy", CODEBASE: root, ...env }));

  it("is on when a resource file that is not excluded declares a dialog, and MFC_SCREENS decides otherwise", () => {
    expect(reads({})).toBe(true);
    expect(reads({ EXCLUDE_DIRS: "orders,billing,legacy" })).toBe(false);
    expect(reads({ EXCLUDE_DIRS: "orders,billing,legacy", MFC_SCREENS: "1" })).toBe(true);
    expect(reads({ MFC_SCREENS: "0" })).toBe(false);
  });

  it("writes no Windows screen when it is off or when the graph is older, and reads no excluded folder", async () => {
    expect((await parse({ MFC_SCREENS: "0" })).nodes).toEqual([]);
    const old = await parse({}, "web_ui@1.4.0");
    expect(old.nodes).toEqual([]);
    expect(old.r.stats.ignored.windows_screens_need_1_5_0).toBeGreaterThan(0);
    expect(JSON.stringify((await parse()).items)).not.toContain("legacy/");
    const all = await parse({ EXCLUDE_DIRS: "node_modules" });
    expect(all.nodes.map((n) => n.key)).toEqual(
      expect.arrayContaining(["template:legacy/web/old.jsp", "template:legacy/legacy.rc#IDD_OLD"]),
    );
  });
});
