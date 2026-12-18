/* The mood map: every song heard, placed by its sound card (brightness across, energy up), over a soft field
   coloured by where your listening lives. Drag the dot to a feel to see your own songs near it, play them, or ask
   the model for new ones there. A trail joins the last songs heard. Uses listen.js's askCard, readable, svg, wait
   and openNotes, and extras.js's playSongs and playlist.js's serviceLinks. */

const mm = {
  songs: [],          // [{title, artist, album, source, plays, card}], card parsed or null
  spot: { e: 6, b: 6 },   // the dot: energy and brightness, 0..10
  mapping: false,     // filling in cards for songs that have none
  mapped: 0,          // how many this round
  toMap: 0,
  stream: 0,          // the model's new songs for the spot, still arriving
  near: "",           // the listener's songs near the spot, sent with the ask
  picks: [],          // [{title, artist}]
  by: "",
  error: "",
  trail: [],          // the last songs heard, newest first: [{title, artist}]
  intro: false,       // the map has just opened: it blooms in once
  playing: "",        // the song on now, as key(), so a change redraws the trail
  shown: [],          // keys of the songs listed near the spot, so only new rows slide in
  way: "stay",        // mood radio: "stay" near the dot, or "drift" from the dot to the ring
  to: { e: 3, b: 3 }, // where a drift ends
  minutes: 60,
  mixNew: true,       // mix in new songs from the model along the way
  radio: [],          // keys of your songs in the radio last started, in play order, drawn on the map
  tuning: false,      // choosing the radio's songs
  said: "",           // how the radio's last start went
};

const PAD = 8, SIZE = 100, IN = 4;                         // IN keeps the songs inside the frame
const at = v => PAD + IN + (SIZE - 2 * PAD - 2 * IN) * v / 10;   // a score as a place on the plot
const score = px => Math.max(0, Math.min(10, Math.round((px - PAD - IN) / (SIZE - 2 * PAD - 2 * IN) * 100) / 10));
const key = s => `${s.title}\n${s.artist}`;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const ENERGY = ["Still", "Still", "Still", "Calm", "Calm", "Steady", "Steady", "Lively", "Lively", "Intense", "Intense"];
const LIGHT = ["dark", "dark", "dark", "moody", "moody", "even", "even", "warm", "warm", "bright", "bright"];
const spotWords = s => `${ENERGY[Math.round(s.e)]} and ${LIGHT[Math.round(s.b)]}`;

// a small fixed nudge per song, so songs with the same scores do not hide one another
function nudge(t) {
  let h = 0;
  for (const c of t) h = (h * 31 + c.charCodeAt(0)) | 0;
  return [((h & 255) / 255 - .5) * 3, (((h >> 8) & 255) / 255 - .5) * 3];
}

const placed = () => mm.songs.filter(s => s.card);
const unplaced = () => mm.songs.filter(s => !s.card && !isProgramme(s));   // radio shows are never placed
const dist = (s, p) => Math.hypot(s.card.scores.brightness - p.b, s.card.scores.energy - p.e);
const nearest = () => placed().sort((x, y) => dist(x, mm.spot) - dist(y, mm.spot)).slice(0, 6);
const asTrack = s => ({ title: s.title, artist: s.artist, album: s.album, source: s.source, art: "" });
const moodOf = s => readable(s.card.colour) || "var(--accent)";

async function openMoodMap() {
  for (const id of overlays) $(id).hidden = id !== "moodmap";
  const [list, heard] = await Promise.all([vow.mood_songs().catch(() => []), vow.history("", 12).catch(() => [])]);
  mm.songs = list.map(s => { let card = null; try { card = s.card ? JSON.parse(s.card) : null; } catch (_) {} return { ...s, card }; });
  mm.trail = heard;
  const g = current();
  mm.playing = g ? key(g.track) : "";
  const now = g && mm.songs.find(s => sameTrack(s, g.track) && s.card);
  if (now) mm.spot = { e: now.card.scores.energy, b: now.card.scores.brightness };
  mm.intro = !calm();
  mm.shown = [];
  renderMoodMap();
  mm.intro = false;
}

function closeMoodMap() {
  $("moodmap").hidden = true;
  mm.mapping = false;
  stopMoodPicks();
}

// the song on now changed while the map is open: the trail and the ripple follow it (app.js calls this)
async function moodMapFollows() {
  const g = current();
  if ($("moodmap").hidden || !g || key(g.track) === mm.playing) return;
  mm.playing = key(g.track);
  mm.trail = await vow.history("", 12).catch(() => mm.trail);
  renderMoodMap();
}

// ---------- the field: a soft wash of the songs' own colours, thickest where most of them sit ----------

const RGB = document.createElement("canvas").getContext("2d");
function rgbOf(colour) {
  RGB.fillStyle = "#c8c8dc";
  RGB.fillStyle = colour;
  const h = RGB.fillStyle;
  return h.startsWith("#") ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : [200, 200, 220];
}

function field() {
  const N = 64, c = document.createElement("canvas");
  c.width = c.height = N;
  const x = c.getContext("2d"), img = x.createImageData(N, N);
  const pts = placed().map(s => ({ b: s.card.scores.brightness, e: s.card.scores.energy, w: 1 + Math.min(s.plays, 8) * .2, rgb: rgbOf(moodOf(s)) }));
  const span = SIZE - 2 * PAD, inner = SIZE - 2 * PAD - 2 * IN, spread = 2 * 1.3 * 1.3;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const b = (span * (i + .5) / N - IN) / inner * 10, e = 10 - (span * (j + .5) / N - IN) / inner * 10;
    let sum = 0, r = 0, g = 0, bl = 0;
    for (const p of pts) {
      const k = p.w * Math.exp(-((p.b - b) ** 2 + (p.e - e) ** 2) / spread);
      sum += k; r += k * p.rgb[0]; g += k * p.rgb[1]; bl += k * p.rgb[2];
    }
    const o = (j * N + i) * 4;
    if (sum > 1e-4) { img.data[o] = r / sum; img.data[o + 1] = g / sum; img.data[o + 2] = bl / sum; }
    img.data[o + 3] = 255 * (1 - Math.exp(-sum * .55));
  }
  x.putImageData(img, 0, 0);
  return c.toDataURL();
}

// a smooth line through points (Catmull-Rom as curves)
function smooth(p) {
  if (p.length < 2) return "";
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], n = p[i + 2] || c;
    d += ` C${b[0] + (c[0] - a[0]) / 10} ${b[1] + (c[1] - a[1]) / 10} ${c[0] - (n[0] - b[0]) / 10} ${c[1] - (n[1] - b[1]) / 10} ${c[0]} ${c[1]}`;
  }
  return d;
}

// ---------- the plot ----------

function plot() {
  const box = svg("svg", { viewBox: `0 0 ${SIZE} ${SIZE}`, class: "mm-plot" + (mm.intro ? " intro" : ""), role: "img", tabindex: "0" });
  svg("title", {}, box).textContent = "Your songs by feel: brightness across, energy up. Arrow keys move the dot.";
  const defs = svg("defs", {}, box);
  const clip = svg("clipPath", { id: "mm-clip" }, defs);
  svg("rect", { x: PAD, y: PAD, width: SIZE - 2 * PAD, height: SIZE - 2 * PAD, rx: 2 }, clip);
  svg("rect", { x: PAD, y: PAD, width: SIZE - 2 * PAD, height: SIZE - 2 * PAD, rx: 2, class: "field" }, box);
  if (placed().length) svg("image", { href: field(), x: PAD, y: PAD, width: SIZE - 2 * PAD, height: SIZE - 2 * PAD,
                                      preserveAspectRatio: "none", "clip-path": "url(#mm-clip)", class: "terrain" }, box);
  for (const v of [2.5, 5, 7.5]) {
    svg("line", { x1: at(v), y1: PAD, x2: at(v), y2: SIZE - PAD, class: v === 5 ? "axis" : "grid" }, box);
    svg("line", { x1: PAD, y1: at(v), x2: SIZE - PAD, y2: at(v), class: v === 5 ? "axis" : "grid" }, box);
  }
  const word = (x, y, t, cls, anchor) => { svg("text", { x, y, class: cls, "text-anchor": anchor || "middle" }, box).textContent = t; };
  word(PAD + 2, PAD + 4.5, "Brooding", "corner", "start");
  word(SIZE - PAD - 2, PAD + 4.5, "Euphoric", "corner", "end");
  word(PAD + 2, SIZE - PAD - 2.5, "Melancholy", "corner", "start");
  word(SIZE - PAD - 2, SIZE - PAD - 2.5, "Sunny", "corner", "end");
  word(SIZE / 2, SIZE - 2.5, "dark  ·  brightness  ·  bright", "axis-label");
  const side = svg("text", { x: 3.5, y: SIZE / 2, class: "axis-label", "text-anchor": "middle", transform: `rotate(-90 3.5 ${SIZE / 2})` }, box);
  side.textContent = "calm  ·  energy  ·  intense";

  const g = current();
  const spotXY = () => [at(mm.spot.b), at(10 - mm.spot.e)];
  const [px, py] = spotXY();
  const where = new Map();                          // key -> each dot's own place, for the lens, threads and trail
  for (const s of placed()) {
    const [dx, dy] = nudge(key(s));
    where.set(key(s), { s, x: at(s.card.scores.brightness) + dx, y: at(10 - s.card.scores.energy) + dy, r: 1.3 + Math.min(s.plays, 8) * .22 });
  }

  // the trail: the last songs heard, oldest faint, joined in the order they played
  const stops = [];
  for (const p of [...mm.trail.slice(0, 8)].reverse()) {
    const w = where.get(key(p));
    if (w && (!stops.length || stops[stops.length - 1] !== w)) stops.push(w);
  }
  const trail = svg("g", { class: "trail" }, box);
  if (stops.length > 1) {
    const a = stops[0], z = stops[stops.length - 1];
    const grad = svg("linearGradient", { id: "mm-trail", gradientUnits: "userSpaceOnUse", x1: a.x, y1: a.y, x2: z.x, y2: z.y }, defs);
    svg("stop", { offset: "0", style: "stop-color: rgb(var(--on)); stop-opacity: 0" }, grad);
    svg("stop", { offset: "1", style: "stop-color: rgb(var(--on)); stop-opacity: .4" }, grad);
    svg("path", { d: smooth(stops.map(w => [w.x, w.y])), pathLength: "1", stroke: "url(#mm-trail)" }, trail);
  }

  // the mood radio last started: a dotted path through your songs in the order they play
  const plan = mm.radio.map(k => where.get(k)).filter(Boolean);
  if (plan.length > 1) svg("path", { d: smooth(plan.map(w => [w.x, w.y])), class: "plan" }, box);

  const threads = svg("g", { class: "threads" }, box);
  const lensRing = svg("circle", { r: 8, class: "lens", cx: -50, cy: -50 }, box);
  const legs = svg("g", { class: "legs" }, box);
  const ripples = svg("g", { class: "ripples" }, box);
  const dots = svg("g", { class: "dots" }, box);
  for (const w of where.values()) {
    const s = w.s, now = g && sameTrack(s, g.track);
    const dot = svg("circle", { cx: w.x, cy: w.y, r: w.r, class: "song" + (now ? " now" : "") + (s.fresh ? " fresh" : "") + (mm.intro ? " bloom" : ""),
                                style: `--mood: ${moodOf(s)}; --d: ${Math.round(Math.hypot(w.x - px, w.y - py) * 8)}ms` }, dots);
    svg("title", {}, dot).textContent = `${s.title}${s.artist ? `, ${s.artist}` : ""} · ${s.card.genre}`;
    w.dot = dot;
    dot.onpointerdown = e => e.stopPropagation();
    dot.onclick = () => openNotes(asTrack(s), false);
    dot.onpointerenter = () => { peek(s, dot); rowLit(key(s), true); };
    dot.onpointerleave = () => { $("mm-peek").hidden = true; rowLit(key(s), false); };
    if (now) for (const i of [0, 1]) svg("circle", { cx: w.x, cy: w.y, r: w.r, class: "ripple", style: `--mood: ${moodOf(s)}; animation-delay: ${i * 1.2}s` }, ripples);
    s.fresh = false;
  }

  // a drift's end: a ring joined to the dot by a dashed way, dragged like the dot
  const drift = () => mm.way === "drift";
  const goalXY = () => [at(mm.to.b), at(10 - mm.to.e)];
  const way = svg("line", { class: "way" }, box);
  const goal = svg("g", { class: "goal" }, box);
  svg("circle", { r: 3.4, class: "ring" }, goal);
  svg("circle", { r: 1, class: "core" }, goal);
  const drawWay = (x, y) => {
    const [gx, gy] = goalXY();
    way.style.display = goal.style.display = drift() ? "" : "none";
    goal.setAttribute("transform", `translate(${gx} ${gy})`);
    const d = Math.hypot(gx - x, gy - y) || 1;          // stop short of both rings
    way.setAttribute("x1", x + (gx - x) / d * 3.4); way.setAttribute("y1", y + (gy - y) / d * 3.4);
    way.setAttribute("x2", gx - (gx - x) / d * 4.2); way.setAttribute("y2", gy - (gy - y) / d * 4.2);
  };

  const pin = svg("g", { class: "pin", transform: `translate(${px} ${py})` }, box);
  svg("circle", { r: 9, class: "reach" }, pin);
  svg("circle", { r: 2.4, class: "dot" }, pin);

  // threads from the dot to the songs nearest it, which light up; redrawn as the dot moves
  const tie = (x, y) => {
    const near = new Set(nearest().map(key));
    threads.replaceChildren();
    for (const [k, w] of where) {
      w.dot.classList.toggle("near", near.has(k));
      const far = Math.hypot(w.x - x, w.y - y);       // a thread fades the further it reaches
      if (near.has(k) && far < 40) svg("line", { x1: x, y1: y, x2: w.x, y2: w.y, style: `--mood: ${moodOf(w.s)}; opacity: ${(.6 * (1 - far / 40)).toFixed(2)}` }, threads);
    }
  };
  let glide = 0;
  const place = (x, y) => { pin.setAttribute("transform", `translate(${x} ${y})`); tie(x, y); drawWay(x, y); };
  const goTo = (spot, slow) => {
    const [fx, fy] = (pin.getAttribute("transform").match(/[-\d.]+/g) || [px, py]).map(Number);
    mm.spot = spot;
    const [tx, ty] = spotXY();
    renderSpot();
    cancelAnimationFrame(glide);
    if (!slow || calm()) { place(tx, ty); return; }
    const start = performance.now();
    const step = now => {
      const t = Math.min(1, (now - start) / 380), e = 1 - Math.pow(1 - t, 3);
      place(fx + (tx - fx) * e, fy + (ty - fy) * e);
      if (t < 1) glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  };
  const spotAt = e => {
    const r = box.getBoundingClientRect();
    return { b: score((e.clientX - r.left) / r.width * SIZE), e: 10 - score((e.clientY - r.top) / r.height * SIZE) };
  };
  const pinXY = () => (pin.getAttribute("transform").match(/[-\d.]+/g) || [px, py]).map(Number);
  const moveGoal = spot => { mm.to = spot; drawWay(...pinXY()); renderRadio(); };
  box.onpointerdown = e => {
    box.setPointerCapture(e.pointerId);
    const r = box.getBoundingClientRect(), [gx, gy] = goalXY();
    const onGoal = drift() && Math.hypot((e.clientX - r.left) / r.width * SIZE - gx, (e.clientY - r.top) / r.height * SIZE - gy) < 5;
    box.classList.add(onGoal ? "steering" : "dragging");
    if (onGoal) { box.onpointermove = m => moveGoal(spotAt(m)); return; }
    goTo(spotAt(e), true);
    box.onpointermove = m => goTo(spotAt(m), false);
  };
  box.onpointerup = box.onpointercancel = () => { box.onpointermove = null; box.classList.remove("dragging", "steering"); };
  box.onkeydown = e => {
    const by = { ArrowLeft: [-.5, 0], ArrowRight: [.5, 0], ArrowUp: [0, .5], ArrowDown: [0, -.5] }[e.key];
    if (!by) return;
    e.preventDefault(); e.stopPropagation();
    const c = v => Math.max(0, Math.min(10, v));
    goTo({ b: c(mm.spot.b + by[0]), e: c(mm.spot.e + by[1]) }, true);
  };
  tie(px, py);
  drawWay(px, py);
  mm.redrawWay = () => drawWay(...pinXY());

  // the lens: pointing at songs that crowd one spot fans them out in a ring, each with a line back to its own
  // place, so each can be pointed at; it stays open until the pointer leaves the ring
  const all = [...where.values()];
  let lens = null;                                  // {x, y, reach, members}
  const glideTo = (w, x, y, r) => {
    const from = [Number(w.dot.getAttribute("cx")), Number(w.dot.getAttribute("cy")), Number(w.dot.getAttribute("r"))];
    const start = performance.now();
    const step = now => {
      const t = Math.min(1, (now - start) / 240), e = 1 - Math.pow(1 - t, 3);
      w.dot.setAttribute("cx", from[0] + (x - from[0]) * e);
      w.dot.setAttribute("cy", from[1] + (y - from[1]) * e);
      w.dot.setAttribute("r", from[2] + (r - from[2]) * e);
      if (t < 1) w.anim = requestAnimationFrame(step);
    };
    cancelAnimationFrame(w.anim);
    w.anim = requestAnimationFrame(step);
  };
  const closeLens = () => {
    if (!lens) return;
    for (const w of lens.members) glideTo(w, w.x, w.y, w.r);
    legs.replaceChildren();
    lensRing.classList.remove("on");
    lens = null;
  };
  const openLens = (mx, my) => {
    const close = all.filter(w => Math.hypot(w.x - mx, w.y - my) < 4);
    if (close.length < 2) return;
    const cx = close.reduce((a, w) => a + w.x, 0) / close.length, cy = close.reduce((a, w) => a + w.y, 0) / close.length;
    const members = all.filter(w => Math.hypot(w.x - cx, w.y - cy) < 4.5)
      .sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    const ring = Math.max(5, members.length * 1.6);
    lens = { x: cx, y: cy, reach: ring + 4, members };
    members.forEach((w, i) => {
      const a = -Math.PI / 2 + i * 2 * Math.PI / members.length;
      const x = cx + Math.cos(a) * ring, y = cy + Math.sin(a) * ring;
      svg("line", { x1: w.x, y1: w.y, x2: x, y2: y }, legs);
      glideTo(w, x, y, Math.max(w.r * 1.25, 2.2));
    });
    lensRing.setAttribute("cx", cx); lensRing.setAttribute("cy", cy); lensRing.setAttribute("r", ring + 3.2);
    lensRing.classList.add("on");
  };
  box.addEventListener("pointermove", e => {
    if (box.onpointermove) return;                 // dragging the dot
    const r = box.getBoundingClientRect();
    const mx = (e.clientX - r.left) / r.width * SIZE, my = (e.clientY - r.top) / r.height * SIZE;
    if (lens && Math.hypot(mx - lens.x, my - lens.y) <= lens.reach) return;
    closeLens();
    openLens(mx, my);
  });
  box.addEventListener("pointerdown", closeLens);
  box.addEventListener("pointerleave", () => { closeLens(); $("mm-peek").hidden = true; });
  mm.lightDot = (k, on) => { const w = where.get(k); if (w) w.dot.classList.toggle("lit", on); };
  return box;
}

// a song's row and its dot light together, whichever the pointer is over
function rowLit(k, on) {
  for (const row of document.querySelectorAll("#mm-near li")) if (row.dataset.key === k) row.classList.toggle("lit", on);
}

// a song's card beside its dot: cover, name, and how the model heard it
function peek(s, dot) {
  const card = $("mm-peek"), area = $("mm-area").getBoundingClientRect(), d = dot.getBoundingClientRect();
  const words = el("div", "peek-words");
  words.append(el("b", "", s.title), el("span", "", s.artist),
               el("small", "", [s.card.genre, s.card.style, s.card.era, s.card.facts && s.card.facts.bpm ? `${s.card.facts.bpm} BPM` : ""].filter(Boolean).join(" · ")));
  if (s.card.moods && s.card.moods.length) words.append(el("small", "peek-moods", s.card.moods.join(", ")));
  card.replaceChildren(thumb(s, "thumb peek-art"), words);
  card.style.setProperty("--mood", moodOf(s));
  card.hidden = false;
  const x = d.left - area.left + d.width / 2, y = d.top - area.top;
  card.style.left = `${Math.max(0, Math.min(area.width - card.offsetWidth, x - card.offsetWidth / 2))}px`;
  card.style.top = `${y - card.offsetHeight - 10 < 0 ? y + d.height + 10 : y - card.offsetHeight - 10}px`;
}

// ---------- the side: the spot, your songs near it, new songs for it ----------

function songRow(s, open) {
  const row = el("li", "song track");
  const what = el("div", "what");
  what.append(el("b", "", s.title), el("span", "", s.artist));
  row.append(withThumb(what, s));
  if (!open) markKnown(row, s);
  if (open) {
    row.dataset.key = key(s);
    row.style.setProperty("--mood", moodOf(s));
    row.onpointerenter = () => mm.lightDot && mm.lightDot(key(s), true);
    row.onpointerleave = () => mm.lightDot && mm.lightDot(key(s), false);
    const b = el("button", "act", "Notes");
    b.onclick = () => openNotes(asTrack(s), false);
    row.append(b);
  } else {
    row.append(serviceLinks(s));
  }
  return row;
}

function renderSpot() {
  const words = spotWords(mm.spot);
  if ($("mm-words").textContent !== words) {
    $("mm-words").textContent = words;
    $("mm-words").classList.remove("swap"); void $("mm-words").offsetWidth; $("mm-words").classList.add("swap");
  }
  $("mm-scores").textContent = `Energy ${mm.spot.e.toFixed(1)} · Brightness ${mm.spot.b.toFixed(1)}`;
  const near = nearest(), keys = near.map(key);
  if (keys.join("\n\n") !== mm.shown.join("\n\n")) {
    const before = new Set(mm.shown);
    $("mm-near").replaceChildren(...(near.length ? near.map((s, i) => {
      const row = songRow(s, true);
      if (!before.has(key(s))) { row.classList.add("enter"); row.style.animationDelay = `${i * 35}ms`; }
      return row;
    }) : [el("li", "empty", "Your songs show here once they are on the map.")]));
    mm.shown = keys;
  }
  renderRadio();
  $("mm-find").disabled = Boolean(mm.stream);
  $("mm-find").textContent = mm.stream ? "Finding…" : mm.picks.length ? "Find again here" : "Find new songs here";
  $("mm-by").hidden = !mm.by;
  $("mm-by").textContent = mm.by ? `Chosen by ${mm.by}` : "";
  const rows = mm.picks.map(s => songRow(s, false));
  if (mm.stream && !mm.picks.length) rows.push(el("li", "empty", "Choosing…"));
  if (mm.error) rows.push(el("li", "empty", mm.error));
  $("mm-picks").replaceChildren(...rows);
  $("mm-play").hidden = mm.stream || mm.picks.length < 2;
  $("mm-save").hidden = $("mm-play").hidden;
}

function renderMoodMap() {
  if ($("moodmap").hidden) return;
  const on = placed().length, left = unplaced().length, all = on + left;
  $("mm-count").textContent = all ? `${on} of ${all} songs placed` : "";
  const more = $("mm-more");
  more.hidden = !mm.mapping && left === 0;
  more.textContent = mm.mapping ? `Stop (${mm.mapped} of ${mm.toMap})` : `Place ${left} more`;
  more.classList.toggle("busy", mm.mapping);
  const area = $("mm-area");
  if (!all) area.replaceChildren(el("p", "empty", "Nothing heard yet. Songs that play on your speakers are placed here by how they feel."));
  else {
    const card = el("div", "mm-peek");
    card.id = "mm-peek";
    card.hidden = true;
    area.replaceChildren(plot(), card);
    if (!on && !mm.mapping) area.append(el("p", "mm-hint", `The model sizes up each song to place it. Choose “Place ${left} more” to start.`));
  }
  mm.shown = mm.intro ? [] : mm.shown;
  renderSpot();
}

// ---------- mood radio: a queue of songs along a path through the map ----------

const LONG = { 30: "half an hour", 60: "an hour", 120: "two hours" };
const songsFor = minutes => Math.round(minutes / 3.5);            // a song is about three and a half minutes
const feel = p => spotWords(p).toLowerCase();

function renderRadio() {
  for (const b of document.querySelectorAll("#mm-way button")) b.setAttribute("aria-checked", String(b.dataset.way === mm.way));
  for (const b of document.querySelectorAll("#mm-long button")) b.setAttribute("aria-checked", String(Number(b.dataset.min) === mm.minutes));
  $("mm-new").checked = mm.mixNew;
  const n = songsFor(mm.minutes), long = LONG[mm.minutes];
  $("mm-radio-plan").textContent = mm.way === "drift"
    ? `From ${feel(mm.spot)} to ${feel(mm.to)} over ${long}, about ${n} songs. Drag the ring to where it ends.`
    : `About ${n} songs that feel ${feel(mm.spot)}, for ${long}.`;
  $("mm-radio").disabled = mm.tuning || placed().length < 2;
  $("mm-radio").textContent = mm.tuning ? "Choosing songs…" : "Start mood radio";
  $("mm-radio-said").hidden = !mm.said;
  $("mm-radio-said").textContent = mm.said;
}

// Your songs along the way from one feel to another (the same feel twice to stay put): at each step the closest
// unused song to that point of the way, not by the artist just before when another is nearly as close. Songs you
// turned down are left out. Staying put, the songs near the spot come in a shuffled order. Each comes with t, how far
// along the way it belongs (0 to 1).
function radioPlan(songs, from, to, n) {
  const pool = songs.filter(s => s.card && !isDisliked(s));
  const out = [], used = new Set(), stay = from.e === to.e && from.b === to.b;
  for (let i = 0; i < n && used.size < pool.length; i++) {
    const t = n > 1 ? i / (n - 1) : 0, p = { e: from.e + (to.e - from.e) * t, b: from.b + (to.b - from.b) * t };
    const last = out.length ? out[out.length - 1].artist : "";
    let best = null, cost = Infinity;
    for (const s of pool) {
      if (used.has(key(s))) continue;
      const c = dist(s, p) + (s.artist && s.artist === last ? 1.5 : 0);
      if (c < cost) { cost = c; best = s; }
    }
    used.add(key(best));
    out.push({ title: best.title, artist: best.artist, key: key(best), t });
  }
  if (stay) for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  if (stay) out.forEach((x, i) => { x.t = out.length > 1 ? i / (out.length - 1) : 0; });
  return out;
}

// New songs from the model at points along the way (just the spot when staying): asked together, each answer
// read as it ends. Gives [{title, artist, t}] and why none came, if none did.
async function newAlong(from, to, n) {
  const stops = from.e === to.e && from.b === to.b ? [0] : [0, .5, 1];
  const each = Math.max(1, Math.ceil(n / stops.length));
  const asks = stops.map(async t => {
    const p = { e: from.e + (to.e - from.e) * t, b: from.b + (to.b - from.b) * t };
    const near = placed().sort((x, y) => dist(x, p) - dist(y, p)).slice(0, 5).map(s => `${s.title} | ${s.artist}`).join("\n");
    const s = await vow.mood_start(Math.round(p.e), Math.round(p.b), near).catch(err => ({ stream: 0, error: String(err.message || err) }));
    if (!s.stream) return { songs: [], error: WHY[s.error] || s.error };
    let text = "";
    for (const until = Date.now() + 90000; Date.now() < until;) {
      const r = await streamPoll(s.stream).catch(err => ({ text: "", done: true, error: String(err.message || err) }));
      text += r.text;
      if (r.done) { if (r.error && !text) return { songs: [], error: r.error }; break; }
      await wait(300);
    }
    vow.stream_stop(s.stream).catch(() => {});
    const picks = await vow.mood_songs_from(text, near).catch(() => []);
    const span = stops.length > 1 ? .5 : 1, start = Math.max(0, Math.min(1 - span, t - span / 2));
    return { songs: picks.slice(0, each).map((x, i) => ({ title: x.title, artist: x.artist, t: start + span * (i + .5) / each })), error: "" };
  });
  const got = await Promise.all(asks);
  return { songs: got.flatMap(g => g.songs), error: got.every(g => !g.songs.length) ? (got.find(g => g.error) || {}).error || "" : "" };
}

async function startRadio() {
  const g = current();
  if (!g || mm.tuning) return;
  const to = mm.way === "drift" ? mm.to : mm.spot, n = songsFor(mm.minutes);
  Object.assign(mm, { tuning: true, said: "" });
  renderRadio();
  const fresh = mm.mixNew ? await newAlong(mm.spot, to, Math.round(n / 3)) : { songs: [], error: "" };
  const known = new Set(fresh.songs.map(key));
  const own = radioPlan(placed(), mm.spot, to, n - fresh.songs.length).filter(x => !known.has(x.key));
  const songs = [...own, ...fresh.songs].sort((a, b) => a.t - b.t);
  const r = songs.length
    ? await vow.play_songs(g.host, g.id, JSON.stringify(songs.map(x => ({ title: x.title, artist: x.artist })))).catch(() => ({ error: "Could not reach the speaker" }))
    : { error: "Place a few songs on the map first." };
  mm.tuning = false;
  if (r.error) mm.said = r.error;
  else {
    mm.radio = own.map(x => x.key);
    const lost = r.missing ? ` (${r.missing} not on Spotify)` : "";
    const why = mm.mixNew && fresh.error ? ` No new songs this time: ${fresh.error}` : "";
    mm.said = `Playing ${r.queued} songs on ${names(g)}${lost}.${why}`;
    renderMoodMap();
  }
  renderRadio();
}

// ---------- filling in the map: one song at a time, newest first ----------

async function placeMore() {
  if (mm.mapping) { mm.mapping = false; renderMoodMap(); return; }
  const todo = unplaced();
  Object.assign(mm, { mapping: true, mapped: 0, toMap: todo.length, error: "" });
  renderMoodMap();
  const wanted = () => mm.mapping && !$("moodmap").hidden;
  for (const s of todo) {
    while (wanted() && mm.stream) await wait(400);           // new songs for the spot go first
    if (!wanted()) break;
    const r = await askCard(asTrack(s), wanted);
    if (r.error) { mm.error = WHY[r.error] || `Placing stopped: ${r.error}`; break; }
    try { s.card = r.card ? JSON.parse(r.card) : null; } catch (_) { s.card = null; }
    s.fresh = Boolean(s.card);
    mm.mapped += 1;
    renderMoodMap();
  }
  mm.mapping = false;
  renderMoodMap();
}

// ---------- new songs for the spot ----------

function stopMoodPicks() {
  if (mm.stream) vow.stream_stop(mm.stream).catch(() => {});
  mm.stream = 0;
}

async function findMoodPicks() {
  stopMoodPicks();
  const e = Math.round(mm.spot.e), b = Math.round(mm.spot.b);
  mm.near = nearest().slice(0, 5).map(s => `${s.title} | ${s.artist}`).join("\n");
  Object.assign(mm, { picks: [], by: "", error: "" });
  let s;
  try { s = await vow.mood_start(e, b, mm.near); } catch (err) { s = { stream: 0, error: String(err.message || err) }; }
  if (!s.stream) { mm.error = WHY[s.error] || s.error; renderSpot(); return; }
  Object.assign(mm, { stream: s.stream, by: s.by });
  renderSpot();
  const id = s.stream;
  let text = "", lines = 0;
  while (id === mm.stream) {
    if ($("moodmap").hidden) { stopMoodPicks(); return; }
    const p = await streamPoll(id).catch(err => ({ text: "", done: true, error: String(err.message || err) }));
    if (id !== mm.stream) return;
    text += p.text;
    const whole = p.done ? text : text.slice(0, text.lastIndexOf("\n") + 1);
    if (whole.split("\n").length !== lines || p.done) {
      lines = whole.split("\n").length;
      mm.picks = await vow.mood_songs_from(whole, mm.near);
      checkSongs(mm.picks, renderSpot);
    }
    if (p.done) { mm.stream = 0; if (p.error) mm.error = p.error; }
    renderSpot();
    if (!p.done) await wait(250);
  }
}

$("moodmap-open").onclick = openMoodMap;
$("moodmap-close").onclick = closeMoodMap;
$("mm-more").onclick = placeMore;
$("mm-find").onclick = findMoodPicks;
$("mm-radio").onclick = startRadio;
for (const b of document.querySelectorAll("#mm-way button")) b.onclick = () => {
  mm.way = b.dataset.way;
  if (mm.way === "drift" && Math.hypot(mm.to.e - mm.spot.e, mm.to.b - mm.spot.b) < 2)   // a ring away from the dot
    mm.to = { e: mm.spot.e > 5 ? mm.spot.e - 4 : mm.spot.e + 4, b: mm.spot.b > 5 ? mm.spot.b - 3 : mm.spot.b + 3 };
  if (mm.redrawWay) mm.redrawWay();
  renderRadio();
};
for (const b of document.querySelectorAll("#mm-long button")) b.onclick = () => { mm.minutes = Number(b.dataset.min); renderRadio(); };
$("mm-new").onchange = () => { mm.mixNew = $("mm-new").checked; renderRadio(); };

// ---------- placing songs in the background (Settings turns it on) ----------

// While on, songs heard without a sound card get one, newest first, one at a time with a pause between, so the
// map is full when it opens. It steps aside while the map's own Place button is running, and rests when there
// is nothing left or the model cannot be reached.
const mapBg = { on: false, running: false, placed: 0, said: "" };

function showMapBackground() {
  for (const b of document.querySelectorAll("#map-background button")) b.setAttribute("aria-checked", String((b.dataset.on === "1") === mapBg.on));
  $("map-background-said").hidden = !mapBg.said;
  $("map-background-said").textContent = mapBg.said;
}

async function placeInBackground() {
  if (mapBg.running) return;
  mapBg.running = true;
  const wanted = () => mapBg.on && !mm.mapping;
  try {
    while (mapBg.on) {
      if (mm.mapping) { await wait(5000); continue; }
      const list = await vow.mood_songs().catch(() => []);
      const todo = list.filter(s => !s.card && !isProgramme(s));
      if (!todo.length) { mapBg.said = mapBg.placed ? `Every song is on the map (${mapBg.placed} placed in the background).` : "Every song is on the map."; showMapBackground(); await wait(60000); continue; }
      const s = todo[0];
      mapBg.said = `Placing “${s.title}” (${todo.length} to go).`;
      showMapBackground();
      const r = await askCard(asTrack(s), wanted);
      if (r.error) { mapBg.said = WHY[r.error] || `Resting: ${r.error}`; showMapBackground(); await wait(10 * 60000); continue; }
      if (!r.card) { mapBg.said = `Couldn’t place “${s.title}”; trying again later.`; showMapBackground(); await wait(10 * 60000); continue; }
      {
        mapBg.placed += 1;
        mapBg.said = todo.length > 1 ? `${todo.length - 1} songs left to place.` : "Every song is on the map.";
        showMapBackground();
        const shown = mm.songs.find(x => x.title === s.title && x.artist === s.artist);
        if (shown && !$("moodmap").hidden) { try { shown.card = JSON.parse(r.card); shown.fresh = true; } catch (_) {} renderMoodMap(); }
      }
      await wait(5000);
    }
  } finally {
    mapBg.running = false;
  }
}

vow.map_in_background().then(on => { mapBg.on = on; showMapBackground(); if (on) placeInBackground(); }).catch(() => {});
for (const b of document.querySelectorAll("#map-background button")) {
  b.onclick = async () => {
    mapBg.on = await vow.set_map_in_background(b.dataset.on === "1").catch(() => mapBg.on);
    if (!mapBg.on) mapBg.said = "";
    showMapBackground();
    if (mapBg.on) placeInBackground();
  };
}
