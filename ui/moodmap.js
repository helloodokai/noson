/* The mood map: every song heard, placed by its sound card (brightness across, energy up). Drag the dot to a
   feel to see your own songs near it, and ask the model for new ones there. Uses listen.js's askCard, readable,
   svg, wait and openNotes, and playlist.js's serviceLinks. */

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
};

const PAD = 8, SIZE = 100, IN = 4;                         // IN keeps the songs inside the frame
const at = v => PAD + IN + (SIZE - 2 * PAD - 2 * IN) * v / 10;   // a score as a place on the plot
const score = px => Math.max(0, Math.min(10, Math.round((px - PAD - IN) / (SIZE - 2 * PAD - 2 * IN) * 100) / 10));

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

async function openMoodMap() {
  for (const id of overlays) $(id).hidden = id !== "moodmap";
  const list = await vow.mood_songs().catch(() => []);
  mm.songs = list.map(s => { let card = null; try { card = s.card ? JSON.parse(s.card) : null; } catch (_) {} return { ...s, card }; });
  const g = current();
  const now = g && mm.songs.find(s => sameTrack(s, g.track) && s.card);
  if (now) mm.spot = { e: now.card.scores.energy, b: now.card.scores.brightness };
  renderMoodMap();
}

function closeMoodMap() {
  $("moodmap").hidden = true;
  mm.mapping = false;
  stopMoodPicks();
}

// ---------- the plot ----------

function plot() {
  const box = svg("svg", { viewBox: `0 0 ${SIZE} ${SIZE}`, class: "mm-plot", role: "img" });
  svg("title", {}, box).textContent = "Your songs by feel: brightness across, energy up";
  svg("rect", { x: PAD, y: PAD, width: SIZE - 2 * PAD, height: SIZE - 2 * PAD, rx: 2, class: "field" }, box);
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
  const lensRing = svg("circle", { r: 8, class: "lens", cx: -50, cy: -50 }, box);
  const dots = svg("g", { class: "dots" }, box);
  const where = [];                                 // each dot's own place, for the lens to spread from
  for (const s of placed()) {
    const [dx, dy] = nudge(`${s.title}\n${s.artist}`);
    const x = at(s.card.scores.brightness) + dx, y = at(10 - s.card.scores.energy) + dy;
    const now = g && sameTrack(s, g.track);
    const dot = svg("circle", { cx: x, cy: y, r: 1.3 + Math.min(s.plays, 8) * .22, class: now ? "song now" : s.fresh ? "song fresh" : "song",
                                style: `--mood: ${readable(s.card.colour) || "var(--accent)"}` }, dots);
    svg("title", {}, dot).textContent = `${s.title}${s.artist ? `, ${s.artist}` : ""} · ${s.card.genre}`;
    where.push({ dot, x, y, r: Number(dot.getAttribute("r")) });
    dot.onpointerdown = e => e.stopPropagation();
    dot.onclick = () => openNotes(asTrack(s), false);
    dot.onpointerenter = () => peek(s, dot);
    dot.onpointerleave = () => { $("mm-peek").hidden = true; };
    s.fresh = false;
  }

  const pin = svg("g", { class: "pin", transform: `translate(${at(mm.spot.b)} ${at(10 - mm.spot.e)})` }, box);
  svg("circle", { r: 9, class: "reach" }, pin);
  svg("circle", { r: 2.4, class: "dot" }, pin);

  const move = e => {
    const r = box.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * SIZE, y = (e.clientY - r.top) / r.height * SIZE;
    mm.spot = { b: score(x), e: 10 - score(y) };
    pin.setAttribute("transform", `translate(${at(mm.spot.b)} ${at(10 - mm.spot.e)})`);
    renderSpot();
  };
  box.onpointerdown = e => {
    box.setPointerCapture(e.pointerId);
    box.classList.add("dragging");
    move(e);
    box.onpointermove = move;
  };
  box.onpointerup = box.onpointercancel = () => { box.onpointermove = null; box.classList.remove("dragging"); };

  // the lens: pointing at songs that crowd one spot fans them out in a ring, each with a line back to its own
  // place, so each can be pointed at; it stays open until the pointer leaves the ring
  const legs = svg("g", { class: "legs" }, box);
  box.insertBefore(legs, dots);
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
    const close = where.filter(w => Math.hypot(w.x - mx, w.y - my) < 4);
    if (close.length < 2) return;
    const cx = close.reduce((a, w) => a + w.x, 0) / close.length, cy = close.reduce((a, w) => a + w.y, 0) / close.length;
    const members = where.filter(w => Math.hypot(w.x - cx, w.y - cy) < 4.5)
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
  return box;
}

// a song's card beside its dot: cover, name, and how the model heard it
function peek(s, dot) {
  const card = $("mm-peek"), area = $("mm-area").getBoundingClientRect(), d = dot.getBoundingClientRect();
  const words = el("div", "peek-words");
  words.append(el("b", "", s.title), el("span", "", s.artist),
               el("small", "", [s.card.genre, s.card.style, s.card.era, s.card.facts && s.card.facts.bpm ? `${s.card.facts.bpm} BPM` : ""].filter(Boolean).join(" · ")));
  if (s.card.moods && s.card.moods.length) words.append(el("small", "peek-moods", s.card.moods.join(", ")));
  card.replaceChildren(thumb(s, "thumb peek-art"), words);
  card.style.setProperty("--mood", readable(s.card.colour) || "var(--accent)");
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
    const b = el("button", "act", "Notes");
    b.onclick = () => openNotes(asTrack(s), false);
    row.append(b);
  } else {
    row.append(serviceLinks(s));
  }
  return row;
}

function renderSpot() {
  $("mm-words").textContent = spotWords(mm.spot);
  $("mm-scores").textContent = `Energy ${mm.spot.e.toFixed(1)} · Brightness ${mm.spot.b.toFixed(1)}`;
  const near = nearest();
  $("mm-near").replaceChildren(...(near.length ? near.map(s => songRow(s, true))
    : [el("li", "empty", "Your songs show here once they are on the map.")]));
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
  renderSpot();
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
    const p = await vow.stream_poll(id).catch(err => ({ text: "", done: true, error: String(err.message || err) }));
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
