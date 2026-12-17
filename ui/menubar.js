// The menu bar popover: what each group is playing, play, pause and skip, its volume, and each room's own volume
// and mute folded under it. The full window does the rest.
const $ = id => document.getElementById(id);
let speaker = "";
const art = new Map();             // url -> data: URL, or a promise of one
const open = new Set(JSON.parse(localStorage.getItem("menubar-open") || "[]"));   // groups whose rooms are unfolded
const holds = new Map();           // what the person just changed -> { until, value }: the speakers' answer waits
const drawn = new Map();           // group id -> what its card shows, so an unchanged card is left alone
let house = [];

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const hold = (key, value, ms = 2500) => holds.set(key, { until: Date.now() + ms, value });
const held = key => { const h = holds.get(key); return h && h.until > Date.now() ? h : null; };
const playing = g => g.state === "PLAYING" || g.state === "TRANSITIONING";
function fill(range) { range.style.setProperty("--fill", `${range.value}%`); }

function picture(url) {
  if (!url) return "";
  const got = art.get(url);
  if (typeof got === "string") return got;
  if (!got) art.set(url, vow.art(url).catch(() => "").then(d => { art.set(url, d); draw(); return d; }));
  return "";
}

function icon(name) { const s = el("span"); s.innerHTML = `<svg><use href="#i-${name}"/></svg>`; return s.firstChild; }

function button(cls, tip, child, onclick) {
  const b = el("button", cls);
  b.dataset.tip = tip;
  b.setAttribute("aria-label", tip);
  b.append(child);
  b.onclick = onclick;
  return b;
}

function slider(value, label, send) {
  const r = el("input");
  Object.assign(r, { type: "range", min: 0, max: 100, value });
  r.setAttribute("aria-label", label);
  fill(r);
  r.oninput = () => { fill(r); send(Number(r.value)); };
  return r;
}

// A room's mute: it changes in place so its icon can move, and holds until the speakers have caught up
function mute(r, holder) {
  const b = el("button", "icon-btn mute");
  b.innerHTML = MUTE_ICON;
  const label = () => { b.dataset.tip = r.muted ? "Unmute" : "Mute"; b.setAttribute("aria-label", `${b.dataset.tip} ${r.name}`); };
  label();
  b.onclick = () => {
    r.muted = !r.muted;
    hold(`mute:${r.id}`, r.muted);
    holder.classList.toggle("muted", r.muted);
    label();
    vow.set_mute(r.host, r.muted);
  };
  return b;
}

function roomRow(r) {
  const row = el("div", "room" + (r.muted ? " muted" : ""));
  const num = el("span", "num", String(r.volume));
  row.append(el("span", "name", r.name),
    slider(r.volume, `${r.name} volume`, v => { num.textContent = v; hold(`room:${r.id}`, v); vow.set_volume(r.host, v); }),
    num, mute(r, row));
  return row;
}

function card(g) {
  const on = playing(g), solo = g.rooms.length === 1;
  const box = el("div", "group" + (on ? " playing" : "") + (open.has(g.id) && !solo ? " open" : "") + (solo && g.rooms[0].muted ? " muted" : ""));
  box.dataset.id = g.id;
  const cover = el("div", "cover");
  const data = picture(g.track.art);
  if (data) cover.style.backgroundImage = `url("${data}")`; else cover.classList.add("none");
  const text = el("div", "text");
  const rooms = el("p", "rooms");
  const bars = el("span", "bars");
  bars.append(el("i"), el("i"), el("i"));
  rooms.append(el("span", "", g.rooms.map(r => r.name).join(" + ")), bars);
  const what = [g.track.title || g.track.source, g.track.artist].filter(Boolean).join(" · ");
  text.append(rooms, el("p", "track", what || "Nothing playing"));

  const transport = el("div", "transport");
  const play = button("play", on ? "Pause" : "Play", icon(on ? "pause" : "play"), () => {
    const now = !playing(g);
    g.state = now ? "PLAYING" : "PAUSED_PLAYBACK";
    hold(`state:${g.id}`, g.state);
    (now ? vow.play(g.host) : vow.pause(g.host)).catch(() => {});
    draw();
    const b = $("groups").querySelector(`[data-id="${g.id}"] .play`);
    if (b) b.classList.add("flip");
  });
  transport.append(button("", "Previous", icon("prev"), () => vow.previous(g.host).finally(refresh)), play,
                   button("", "Next", icon("next"), () => vow.next(g.host).finally(refresh)));

  const level = el("div", "level");
  const num = el("span", "num", String(g.volume));
  level.append(slider(g.volume, `${g.rooms.map(r => r.name).join(" and ")} volume`, v => {
    num.textContent = v; hold(`group:${g.id}`, v); vow.set_group_volume(g.host, v);
  }), num);
  if (solo) level.append(mute(g.rooms[0], box));
  else {
    const more = button("icon-btn more", "Each room", icon("chevron"), () => {
      if (open.has(g.id)) open.delete(g.id); else open.add(g.id);
      localStorage.setItem("menubar-open", JSON.stringify([...open]));
      box.classList.toggle("open", open.has(g.id));
      more.setAttribute("aria-expanded", String(open.has(g.id)));
    });
    more.setAttribute("aria-expanded", String(open.has(g.id)));
    level.append(more);
  }
  box.append(cover, text, transport, level);
  if (!solo) {
    const fold = el("div", "fold"), inner = el("div");
    inner.append(...g.rooms.map(roomRow));
    fold.append(inner);
    box.append(fold);
  }
  return box;
}

// What a card shows; a card whose answer has not changed is not drawn again (so nothing under the pointer jumps)
const shows = g => JSON.stringify([g.state, g.track.title, g.track.artist, g.track.source, picture(g.track.art).length, g.volume,
  g.rooms.map(r => [r.id, r.name, r.volume, r.muted])]);

function draw() {
  if (!house.length) return;
  if (document.querySelector("input[type=range]:active")) return;      // never under a finger
  const cards = house.map(g => {
    const key = shows(g), old = $("groups").querySelector(`[data-id="${g.id}"]`);
    if (old && drawn.get(g.id) === key) return old;
    drawn.set(g.id, key);
    return card(g);
  });
  const now = [...$("groups").children];
  if (cards.length !== now.length || cards.some((c, i) => c !== now[i])) $("groups").replaceChildren(...cards);
}

// One at a time: Vow answers the page's calls in turn, so asking again before the last answer came back
// (a slow or sleeping speaker makes each take seconds) would pile calls up behind everything else.
let asking = false;
const known = new Map();   // group id -> its last answer
async function refresh() {
  if (!speaker || asking) return;
  asking = true;
  const h = await vow.state(speaker).catch(() => null);
  asking = false;
  if (!h || h.error) return;
  for (const g of h.groups) {
    const was = known.get(g.id);                 // a speaker that did not answer keeps what it last said
    if (!g.answered && was) Object.assign(g, { state: was.state, track: was.track, volume: was.volume });
    if (g.answered) known.set(g.id, g);
    const s = held(`state:${g.id}`), v = held(`group:${g.id}`);
    if (s) g.state = s.value;
    if (v) g.volume = v.value;
    for (const r of g.rooms) {
      const m = held(`mute:${r.id}`), rv = held(`room:${r.id}`);
      if (m) r.muted = m.value;
      if (rv) r.volume = rv.value;
    }
  }
  house = h.groups;
  draw();
}

async function connect() {
  try { speaker = localStorage.getItem("speaker") || ""; } catch (_) {}   // the window may have found one already
  if (!speaker) speaker = await vow.discover().catch(() => "");
  if (!speaker) { $("groups").replaceChildren(el("p", "note", "No speakers found on this network")); return; }
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 3000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });   // fresh as it opens
}

$("open").onclick = () => vowWindow.show();
connect();
