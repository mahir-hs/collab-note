import { apply, transformOps, type Op } from "@ot";
import { DemoServer, Peer, type Commit } from "./wire";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const names: Record<string, string> = { ana: "Ana", ben: "Ben" };
const status = $("status");
const log = $("log");
const hold = $<HTMLButtonElement>("hold");
const both = $<HTMLButtonElement>("both");
const latency = $<HTMLInputElement>("latency");

const server = new DemoServer("Saturday trip\n\nTrain leaves at 9.\nBring a jacket.");
const peers = [$<HTMLTextAreaElement>("ana"), $<HTMLTextAreaElement>("ben")].map(
  (el) => new Peer(el.id, el, server, publish, refresh),
);
const [ana, ben] = peers;

function refresh(): void {
  const waiting = peers.reduce((sum, p) => sum + p.up.waiting + p.down.waiting, 0);
  const synced = waiting === 0 && peers.every((p) => p.el.value === server.text);
  const next = synced ? "Both texts match" : "Edits on the way";
  if (status.textContent !== next) status.textContent = next;
  status.dataset.synced = String(synced);
  $("version").textContent = `Version ${server.version}`;
}

function quote(text: string): string {
  const flat = text.replace(/\n/g, "↵");
  return `"${flat.length > 18 ? flat.slice(0, 17) + "…" : flat}"`;
}

function describe(op: Op): string {
  return op.type === "insert"
    ? `insert ${quote(op.text)} at ${op.pos}`
    : `delete ${op.length} at ${op.pos}`;
}

function publish(commit: Commit): void {
  $("empty").hidden = true;
  const item = document.createElement("li");
  item.dataset.author = commit.author;
  const who = document.createElement("strong");
  who.textContent = names[commit.author];
  const what = document.createElement("code");
  what.textContent = commit.ops.map(describe).join(", ") || "already deleted, nothing to do";
  item.append(who, what);
  const from = commit.sent[0]?.pos;
  const to = commit.ops[0]?.pos;
  if (to !== undefined && from !== to) {
    const moved = document.createElement("span");
    moved.textContent = `Sent for position ${from}, moved to ${to}`;
    item.append(moved);
  }
  log.prepend(item);
  while (log.children.length > 40) log.lastElementChild?.remove();
  for (const peer of peers) peer.deliver(commit);
}

latency.addEventListener("input", () => {
  $("latency-value").textContent = `${latency.value} ms`;
  for (const p of peers) p.up.latency = p.down.latency = Number(latency.value) / 2;
});
latency.dispatchEvent(new Event("input"));

hold.addEventListener("click", () => {
  const held = hold.getAttribute("aria-pressed") !== "true";
  hold.setAttribute("aria-pressed", String(held));
  for (const p of peers) {
    p.up.hold(held);
    p.down.hold(held);
  }
  refresh();
});

let run = 0;

async function typeTogether(a: string, b: string): Promise<void> {
  const mine = ++run;
  both.disabled = true;
  for (let i = 0; i < Math.max(a.length, b.length) && mine === run; i++) {
    if (a[i]) ana.type(a[i]);
    if (b[i]) ben.type(b[i]);
    await new Promise((done) => setTimeout(done, 70));
  }
  if (mine === run) both.disabled = false;
}

function stopTyping(): void {
  run++;
  both.disabled = false;
}

for (const p of peers) {
  p.el.addEventListener("pointerdown", stopTyping);
  p.el.addEventListener("keydown", stopTyping);
}

const lines = [
  [" with everyone", " Pack snacks."],
  [", rain or shine", " Charge your phone."],
  [" (finally)", " Bring the map."],
];
let turn = 0;

function demo(): void {
  const [a, b] = lines[turn++ % lines.length];
  const titleEnd = ana.el.value.indexOf("\n");
  const caret = titleEnd < 0 ? ana.el.value.length : titleEnd;
  ana.el.setSelectionRange(caret, caret);
  ben.el.setSelectionRange(ben.el.value.length, ben.el.value.length);
  void typeTogether(a, b);
}

both.addEventListener("click", demo);
refresh();
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  setTimeout(() => {
    if (run === 0 && server.version === 0 && document.activeElement?.tagName !== "TEXTAREA") demo();
  }, 900);
}

const start = "meet at noon";
const anaOp: Op = { type: "insert", pos: 0, text: "Let's " };
const benText = " sharp";
const benOp: Op = { type: "insert", pos: start.length, text: benText };
const rebase = $<HTMLInputElement>("rebase");

function replay(): void {
  const [op] = rebase.checked ? transformOps([benOp], [anaOp], false) : [benOp];
  const before = apply(start, [anaOp]);
  const mark = document.createElement("mark");
  mark.textContent = benText;
  $("outcome").replaceChildren(before.slice(0, op.pos), mark, before.slice(op.pos));
  $("outcome-note").textContent = rebase.checked
    ? `Ana added 6 characters in front, so the server moves Ben's insert from 12 to ${op.pos}.`
    : "Position 12 now points into the middle of a word, so Ben's text lands in the wrong place.";
}

rebase.addEventListener("change", replay);
replay();

const copy = $<HTMLButtonElement>("copy");
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("commands").textContent ?? "");
    copy.textContent = "Copied";
  } catch {
    copy.textContent = "Select the text to copy it";
  }
  setTimeout(() => (copy.textContent = "Copy commands"), 2000);
});
