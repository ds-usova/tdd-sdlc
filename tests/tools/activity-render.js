// Runs the activity page's own script over one data file, under a minimal DOM, and prints what it rendered as
// an indented text outline: every element's tag and class, its text, and its tooltip. Layout (left, width) is
// left out, so the outline changes only when what a person reads changes.
//
//   node tests/tools/activity-render.js <activity-template.html> <data.json>
"use strict";
const fs = require("fs");

const [templatePath, dataPath] = process.argv.slice(2);
const template = fs.readFileSync(templatePath, "utf8");
const data = fs.readFileSync(dataPath, "utf8");
const script = template.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/)[1];
const ids = [...template.replace(/<script[\s\S]*?<\/script>/g, "").matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

class El {
  constructor(tag) {
    this.tag = tag;
    this.kids = [];
    this.attrs = {};
    this.dataset = {};
    this.hidden = false;
    this.className = "";
    this.raw = "";
    const style = {};
    style.setProperty = () => {};
    this.style = style;
    this.classList = {
      add: (name) => { this.className = `${this.className} ${name}`.trim(); },
      toggle: (name, on) => {
        const has = this.className.split(" ").includes(name);
        const want = on === undefined ? !has : on;
        const rest = this.className.split(" ").filter((c) => c && c !== name);
        this.className = (want ? [...rest, name] : rest).join(" ");
      },
      contains: (name) => this.className.split(" ").includes(name),
    };
  }
  append(...nodes) { for (const n of nodes) this.kids.push(typeof n === "string" ? n : n); }
  prepend(...nodes) { this.kids.unshift(...nodes); }
  replaceChildren(...nodes) { this.kids = []; this.append(...nodes); }
  get childNodes() { return this.kids; }
  get children() { return this.kids.filter((k) => typeof k !== "string"); }
  get firstChild() { return this.kids[0] || null; }
  get lastChild() { return this.kids[this.kids.length - 1] || null; }
  insertAdjacentHTML() {}
  remove() {}
  addEventListener() {}
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; }
  removeAttribute(name) { delete this.attrs[name]; }
  focus() {}
  scrollIntoView() {}
  closest() { return null; }
  contains() { return false; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  get offsetWidth() { return 0; }
  set innerHTML(value) { this.kids = []; this.raw = value; }
  get innerHTML() { return this.raw; }
  set textContent(value) { this.kids = [String(value)]; }
  get textContent() {
    return this.kids.map((k) => (typeof k === "string" ? k : k.textContent)).join("");
  }
}

const byId = new Map();
const document = {
  documentElement: new El("html"),
  title: "",
  getElementById(id) {
    if (!byId.has(id)) {
      const node = new El("section");
      node.id = id;
      if (id === "activity-data") node.textContent = Buffer.from(data, "utf8").toString("base64");
      byId.set(id, node);
    }
    return byId.get(id);
  },
  createElement: (tag) => new El(tag),
  createElementNS: (_, tag) => new El(tag),
  createTextNode: (text) => String(text),
  addEventListener() {},
  contains: () => true,
  querySelectorAll: () => [],
};
const storage = { getItem: () => null, setItem() {}, removeItem() {} };
const window = { innerWidth: 1280, innerHeight: 800, localStorage: storage, addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }) };

new Function("document", "window", "localStorage", script)(document, window, storage);

function tipOf(node) {
  const raw = node.dataset.tip;
  if (!raw) return "";
  try {
    const t = JSON.parse(raw);
    return [t.title, ...(t.lines || []), t.detail].filter(Boolean).join(" | ");
  } catch {
    return raw;
  }
}

const out = [];
function dump(node, depth) {
  if (typeof node === "string") {
    if (node.trim()) out.push(`${"  ".repeat(depth)}"${node.trim()}"`);
    return;
  }
  const leaf = node.kids.every((k) => typeof k === "string");
  let line = node.tag + (node.className ? `.${node.className.trim().split(/\s+/).join(".")}` : "");
  if (node.hidden) line += " [hidden]";
  if (leaf && node.textContent.trim()) line += ` "${node.textContent.trim()}"`;
  if (node.title) line += ` title="${node.title}"`;
  const tip = tipOf(node);
  if (tip) line += ` tip="${tip}"`;
  out.push("  ".repeat(depth) + line);
  if (!leaf) for (const kid of node.kids) dump(kid, depth + 1);
}
for (const id of ids) {
  const node = byId.get(id);
  if (!node || id === "activity-data" || (!node.kids.length && !node.hidden)) continue;
  out.push(`# ${id}${node.hidden ? " [hidden]" : ""}`);
  for (const kid of node.kids) dump(kid, 1);
}
process.stdout.write(out.join("\n") + "\n");
