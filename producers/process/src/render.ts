// One standalone HTML page per process: the BPMN XML and the JSON sidecar embedded as JSON script blocks, a drawing of
// the diagram made in the page from the BPMN DI of the XML (inline SVG, no library), and a side panel that shows, on
// click on an element, its status, level, evidence and links to the other graphs. No server, no build step and no
// network: the page loads nothing, so it opens on a closed workstation. The diagram tools (Camunda Modeler, bpmn.io)
// read the .bpmn file written beside it. The page builds every text node with textContent, so client text in the
// sidecar or the XML is never parsed as HTML.
import type { Sidecar } from "./sidecar.ts";

/** JSON safe inside a <script> element: "<" never appears, so neither "</script" nor "<!--" can close it. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const STYLE = `
:root {
  --bg: #fbfbfa; --panel: #ffffff; --text: #1d1d1b; --muted: #66645e; --line: #dedcd5; --accent: #2f5d8a;
  --hypothesis: #fdf3d8; --asserted: #dcecf9; --confirmed: #dcf2df; --gap: #f1f1ef; --contradiction: #fbe0d6;
  --refuted: #f7d4d4; --to_confirm: #ece2f7;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #1b1b1a; --panel: #242422; --text: #ecebe7; --muted: #a3a19a; --line: #3a3936; --accent: #8db8e2;
  }
}
:root[data-theme="dark"] { --bg: #1b1b1a; --panel: #242422; --text: #ecebe7; --muted: #a3a19a; --line: #3a3936; --accent: #8db8e2; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text);
  font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
header { padding: 10px 16px; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: baseline; }
header h1 { font-size: 17px; margin: 0; }
header .meta { color: var(--muted); font-size: 12px; }
.legend { display: flex; gap: 6px; flex-wrap: wrap; margin-left: auto; }
.chip { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 12px; color: #1d1d1b; border: 1px solid #0002; }
main { display: flex; height: calc(100% - 52px); }
#canvas { flex: 1; min-width: 0; background: #fff; overflow: auto; position: relative; }
#canvas svg { display: block; }
.zoom { position: sticky; top: 8px; left: 8px; z-index: 1; display: inline-flex; gap: 4px; margin: 8px; }
.zoom button { font: inherit; padding: 2px 9px; border: 1px solid #0003; border-radius: 6px; background: #fff; color: #1d1d1b; cursor: pointer; }
svg .shape { cursor: pointer; }
svg .body { fill: #fff; stroke: #333; stroke-width: 1.5; }
svg .end .body { stroke-width: 3.5; }
svg .pool, svg .lane { fill: none; stroke: #8a877f; stroke-width: 1; }
svg .lane-label, svg .label { font: 12px system-ui, -apple-system, "Segoe UI", sans-serif; fill: #1d1d1b; }
svg .marker { font: bold 18px system-ui, sans-serif; fill: #333; }
svg .flow { fill: none; stroke: #333; stroke-width: 1.5; }
svg .message { fill: none; stroke: #333; stroke-width: 1.2; stroke-dasharray: 6 4; }
svg .association { fill: none; stroke: #666; stroke-width: 1.2; stroke-dasharray: 2 3; }
svg .selected .body { stroke: var(--accent); stroke-width: 3; }
aside { width: 400px; max-width: 100%; overflow: auto; border-left: 1px solid var(--line); background: var(--panel); padding: 12px 16px; }
aside h2 { font-size: 16px; margin: 0 0 4px; }
aside h3 { font-size: 13px; margin: 16px 0 6px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
aside .key { font-family: ui-monospace, Menlo, monospace; font-size: 12px; word-break: break-all; color: var(--muted); }
aside ul { list-style: none; margin: 0; padding: 0; }
aside li { border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; margin: 0 0 6px; }
aside .small { font-size: 12px; color: var(--muted); }
aside .contra { border-color: #c0573a; }
aside .overruled { opacity: .6; text-decoration: line-through; }
.error { color: #b3261e; padding: 16px; }
@media (max-width: 760px) {
  main { flex-direction: column; height: auto; }
  #canvas { height: 60vh; flex: none; }
  aside { width: 100%; border-left: 0; border-top: 1px solid var(--line); }
}
`;

const STATUSES = ["hypothesis", "asserted", "to_confirm", "contradiction", "refuted", "gap"];

const statusCss = STATUSES.map(
  (s) => `svg .kp-${s} .body { fill: var(--${s}); }\n.chip.kp-chip-${s} { background: var(--${s}); }`,
).join("\n");

// Plain ES5-style script, no template literals and no backslash escapes: it sits inside a TypeScript template string.
const SCRIPT = `
(function () {
  var xml = JSON.parse(document.getElementById("kanopai-bpmn").textContent);
  var sidecar = JSON.parse(document.getElementById("kanopai-sidecar").textContent);
  var panel = document.getElementById("panel");
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function chip(status) { return el("span", "chip kp-chip-" + status, status); }
  function evidenceItem(ev) {
    var li = el("li", (ev.polarity === "contradicts" ? "contra" : "") + (ev.overruled ? " overruled" : ""));
    var head = el("div");
    head.appendChild(el("strong", null, ev.family));
    if (ev.declared_family !== ev.family) head.appendChild(el("span", "small", " (declared " + ev.declared_family + ")"));
    head.appendChild(el("span", "small", " " + ev.polarity + (ev.overruled ? ", overruled" : "")));
    li.appendChild(head);
    if (ev.citation) li.appendChild(el("div", "key", ev.citation));
    li.appendChild(el("div", "key", ev.target));
    if (ev.note) li.appendChild(el("div", "small", ev.note));
    li.appendChild(el("div", "small", ev.principal + ", " + ev.at));
    return li;
  }
  var LAYERS = [["functional", "Functional"], ["technical", "Technical (code)"], ["data_access", "Data access"],
    ["database", "Database"], ["process", "Process"], ["gap", "Gaps (unresolved)"], ["other", "Other"]];
  function show(id) {
    var e = sidecar.elements[id];
    panel.textContent = "";
    if (!e) { panel.appendChild(el("p", "small", "No KanopAI element behind " + id + ".")); return; }
    panel.appendChild(el("h2", null, e.title));
    var line = el("div");
    line.appendChild(chip(e.status));
    line.appendChild(el("span", "small", " level " + e.confidence + (e.level_basis ? " (basis " + e.level_basis + ")" : "") +
      ", " + e.type + (e.kind ? " " + e.kind : "")));
    panel.appendChild(line);
    panel.appendChild(el("div", "key", e.natural_key));
    if (e.gap) panel.appendChild(el("p", "small", "Declared gap: " + e.gap.reason + (e.gap.detail ? " (" + e.gap.detail + ")" : "")));
    if (e.attributes && e.attributes.description) panel.appendChild(el("p", null, e.attributes.description));
    if (e.next_step) panel.appendChild(el("p", "small", "Next step: " + e.next_step));
    panel.appendChild(el("h3", null, "Evidence (" + e.evidence.length + ")"));
    var ul = el("ul");
    e.evidence.forEach(function (ev) { ul.appendChild(evidenceItem(ev)); });
    panel.appendChild(ul);
    LAYERS.forEach(function (pair) {
      var links = e.links.filter(function (l) { return l.layer === pair[0]; });
      if (links.length === 0) return;
      panel.appendChild(el("h3", null, pair[1] + " (" + links.length + ")"));
      var list = el("ul");
      links.forEach(function (l) {
        var li = el("li");
        var head = el("div");
        head.appendChild(el("strong", null, l.node.label));
        head.appendChild(el("span", "small", " " + l.node.type + (l.node.retired ? ", retired" : "")));
        li.appendChild(head);
        li.appendChild(el("div", "key", l.node.graph_id + "::" + l.node.natural_key));
        var st = el("div", "small");
        st.appendChild(chip(l.status));
        st.appendChild(document.createTextNode(" " + l.link_type + " (" + l.direction + "), level " + l.confidence +
          (l.attributes.access ? ", " + l.attributes.access : "") + (l.gap ? ", gap " + l.gap.reason : "")));
        li.appendChild(st);
        if (l.attributes.basis) li.appendChild(el("div", "small", l.attributes.basis));
        l.evidence.forEach(function (ev) {
          var d = el("div", "small", ev.family + " " + ev.polarity + ": " + (ev.citation || ev.target));
          li.appendChild(d);
        });
        list.appendChild(li);
      });
      panel.appendChild(list);
    });
  }
  // The drawing: every BPMNShape and BPMNEdge of the DI, by the BPMN element it stands for.
  var SVG = "http://www.w3.org/2000/svg";
  var BPMN = "http://www.omg.org/spec/BPMN/20100524/MODEL";
  var BPMNDI = "http://www.omg.org/spec/BPMN/20100524/DI";
  var DC = "http://www.omg.org/spec/DD/20100524/DC";
  var DI = "http://www.omg.org/spec/DD/20100524/DI";
  var canvas = document.getElementById("canvas");
  function s(tag, attrs, parent) {
    var e = document.createElementNS(SVG, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, String(attrs[k])); });
    if (parent) parent.appendChild(e);
    return e;
  }
  function label(parent, text, cx, top, width, cls) {
    if (!text) return;
    var per = Math.max(6, Math.floor(width / 7));
    var lines = [];
    var line = "";
    String(text).split(/ +/).forEach(function (w) {
      if (line && (line + " " + w).length > per) { lines.push(line); line = w; } else { line = line ? line + " " + w : w; }
    });
    if (line) lines.push(line);
    var t = s("text", { "class": cls || "label", "text-anchor": "middle", x: cx, y: top }, parent);
    lines.slice(0, 4).forEach(function (l, i) {
      var span = s("tspan", { x: cx, dy: i === 0 ? 0 : 14 }, t);
      span.textContent = l;
    });
  }
  var selected = null;
  var shapesById = {};
  function select(id) {
    if (selected) selected.classList.remove("selected");
    selected = shapesById[id] || null;
    if (selected) selected.classList.add("selected");
    show(id);
  }
  window.KanopaiProcess = { sidecar: sidecar, xml: xml, show: show, select: select };
  var doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    canvas.appendChild(el("p", "error", "The BPMN of this page could not be read. The panel still works: KanopaiProcess.show(id)."));
    show(sidecar.process.bpmn_id);
    return;
  }
  var semantic = {};
  var all = doc.getElementsByTagNameNS(BPMN, "*");
  for (var i = 0; i < all.length; i++) if (all[i].getAttribute("id")) semantic[all[i].getAttribute("id")] = all[i];
  function box(shape) {
    var b = shape.getElementsByTagNameNS(DC, "Bounds")[0];
    return { x: +b.getAttribute("x"), y: +b.getAttribute("y"), w: +b.getAttribute("width"), h: +b.getAttribute("height") };
  }
  var shapes = doc.getElementsByTagNameNS(BPMNDI, "BPMNShape");
  var edges = doc.getElementsByTagNameNS(BPMNDI, "BPMNEdge");
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (i = 0; i < shapes.length; i++) {
    var b0 = box(shapes[i]);
    minX = Math.min(minX, b0.x); minY = Math.min(minY, b0.y);
    maxX = Math.max(maxX, b0.x + b0.w); maxY = Math.max(maxY, b0.y + b0.h);
  }
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 400; maxY = 200; }
  var width = maxX - minX + 40, height = maxY - minY + 60;
  var svg = s("svg", { xmlns: SVG, viewBox: (minX - 20) + " " + (minY - 20) + " " + width + " " + height,
    width: width, height: height, role: "img" });
  var defs = s("defs", {}, svg);
  var arrow = s("marker", { id: "kp-arrow", viewBox: "0 0 10 10", refX: 10, refY: 5, markerWidth: 8, markerHeight: 8, orient: "auto-start-reverse" }, defs);
  s("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: "#333" }, arrow);
  var open = s("marker", { id: "kp-open", viewBox: "0 0 10 10", refX: 10, refY: 5, markerWidth: 8, markerHeight: 8, orient: "auto" }, defs);
  s("path", { d: "M 0 0 L 10 5 L 0 10", fill: "none", stroke: "#333" }, open);
  var back = s("g", {}, svg), lines = s("g", {}, svg), front = s("g", {}, svg);
  function statusOf(id) { var e = sidecar.elements[id]; return e ? e.status : null; }
  for (i = 0; i < shapes.length; i++) {
    var id = shapes[i].getAttribute("bpmnElement");
    var node = semantic[id];
    if (!node) continue;
    var kind = node.localName, b = box(shapes[i]), name = node.getAttribute("name") || "";
    if (kind === "participant" || kind === "lane") {
      s("rect", { "class": kind === "participant" ? "pool" : "lane", x: b.x, y: b.y, width: b.w, height: b.h }, back);
      var t = s("text", { "class": "lane-label", "text-anchor": "middle",
        transform: "translate(" + (b.x + 15) + "," + (b.y + b.h / 2) + ") rotate(-90)" }, back);
      t.textContent = name;
      if (kind === "participant") s("line", { "class": "pool", x1: b.x + 30, y1: b.y, x2: b.x + 30, y2: b.y + b.h }, back);
      continue;
    }
    var g = s("g", { "class": "shape" + (statusOf(id) ? " kp-" + statusOf(id) : ""), "data-id": id }, front);
    shapesById[id] = g;
    var cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    if (/Task$|^task$/.test(kind)) {
      s("rect", { "class": "body", x: b.x, y: b.y, width: b.w, height: b.h, rx: 10 }, g);
      label(g, name, cx, cy - 4, b.w - 8);
    } else if (/Event$/.test(kind)) {
      if (kind === "endEvent") g.classList.add("end");
      s("circle", { "class": "body", cx: cx, cy: cy, r: b.w / 2 }, g);
      if (/^intermediate/.test(kind)) s("circle", { "class": "body", cx: cx, cy: cy, r: b.w / 2 - 4 }, g);
      label(g, name, cx, b.y + b.h + 16, 110);
    } else if (/Gateway$/.test(kind)) {
      s("polygon", { "class": "body", points: cx + "," + b.y + " " + (b.x + b.w) + "," + cy + " " + cx + "," + (b.y + b.h) + " " + b.x + "," + cy }, g);
      var mark = s("text", { "class": "marker", "text-anchor": "middle", x: cx, y: cy + 6 }, g);
      mark.textContent = kind === "parallelGateway" ? "+" : "×";
      label(g, name, cx, b.y - 8, 130);
    } else {
      s("path", { "class": "body", d: "M" + b.x + "," + b.y + " h" + (b.w - 10) + " l10,10 v" + (b.h - 10) + " h-" + b.w + " z" }, g);
      label(g, name, cx, b.y + b.h + 14, 110);
    }
    g.addEventListener("click", (function (target) { return function () { select(target); }; })(id));
  }
  for (i = 0; i < edges.length; i++) {
    var eid = edges[i].getAttribute("bpmnElement");
    var flow = semantic[eid];
    var ps = edges[i].getElementsByTagNameNS(DI, "waypoint");
    var pts = [];
    for (var k = 0; k < ps.length; k++) pts.push(ps[k].getAttribute("x") + "," + ps[k].getAttribute("y"));
    var fk = flow ? flow.localName : "";
    var cls = fk === "messageFlow" ? "message" : fk === "sequenceFlow" ? "flow" : "association";
    var line = s("polyline", { "class": cls, points: pts.join(" "), "marker-end": cls === "association" ? "url(#kp-open)" : "url(#kp-arrow)" }, lines);
    if (flow && flow.getAttribute("name") && ps.length > 1) {
      var mid = Math.floor((ps.length - 1) / 2);
      var mx = (+ps[mid].getAttribute("x") + +ps[mid + 1].getAttribute("x")) / 2;
      var my = (+ps[mid].getAttribute("y") + +ps[mid + 1].getAttribute("y")) / 2;
      label(lines, flow.getAttribute("name"), mx, my - 6, 140);
    }
    if (sidecar.elements[eid]) {
      line.setAttribute("data-id", eid);
      line.addEventListener("click", (function (target) { return function () { select(target); }; })(eid));
    }
  }
  var zoom = el("div", "zoom");
  var scale = 1;
  function apply() { svg.setAttribute("width", String(width * scale)); svg.setAttribute("height", String(height * scale)); }
  [["−", function () { scale = Math.max(0.2, scale / 1.25); }],
   ["fit", function () { scale = Math.min(1, (canvas.clientWidth - 16) / width) || 1; }],
   ["+", function () { scale = Math.min(4, scale * 1.25); }]].forEach(function (pair) {
    var btn = el("button", null, pair[0]);
    btn.type = "button";
    btn.addEventListener("click", function () { pair[1](); apply(); });
    zoom.appendChild(btn);
  });
  canvas.appendChild(zoom);
  canvas.appendChild(svg);
  if (canvas.clientWidth > 0 && canvas.clientWidth < width) { scale = Math.max(0.2, (canvas.clientWidth - 16) / width); apply(); }
  select(sidecar.process.bpmn_id);
})();
`;

export function renderHtml(xml: string, sidecar: Sidecar): string {
  const title = escapeHtml(sidecar.process.title);
  const legend = STATUSES.map((s) => `<span class="chip kp-chip-${s}">${s}</span>`).join("");
  const c = sidecar.counts;
  const meta = escapeHtml(
    `${sidecar.graph_id} v${sidecar.graph_version} · ${sidecar.process.natural_key} · ${c.lanes ?? 0} lanes, ` +
      `${c.tasks ?? 0} tasks, ${c.gateways ?? 0} gateways, ${c.events ?? 0} events · generated ${sidecar.generated_at}`,
  );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${STYLE}
${statusCss}
</style>
</head>
<body>
<header><h1>${title}</h1><span class="meta">${meta}</span><span class="legend">${legend}</span></header>
<main><div id="canvas"></div><aside id="panel"><p class="small">Click a task, an event or a gateway.</p></aside></main>
<script type="application/json" id="kanopai-bpmn">${scriptJson(xml)}</script>
<script type="application/json" id="kanopai-sidecar">${scriptJson(sidecar)}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
