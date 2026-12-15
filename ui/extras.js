// Your listening (stats from the heard log) and the household's Sonos alarms.

function openOverlay(id) { for (const o of overlays) $(o).hidden = o !== id; }

// ---------- your listening ----------

function bars(values, labels, title) {
  const most = Math.max(1, ...values);
  const box = el("div", "bars");
  values.forEach((v, i) => {
    const col = el("div", "bar");
    col.dataset.tip = `${labels[i]}: ${v} ${v === 1 ? "play" : "plays"}`;
    const fill = el("i"); fill.style.height = `${(v / most) * 100}%`;
    col.append(fill);
    box.append(col);
  });
  const wrap = el("section", "stat-block");
  wrap.append(el("h3", "", title), box);
  return wrap;
}

function ranking(title, counts) {
  const wrap = el("section", "stat-block");
  wrap.append(el("h3", "", title));
  const most = Math.max(1, ...counts.map(c => c.n));
  for (const c of counts) {
    const row = el("div", "rank");
    const name = el("span", "", c.name);
    const meter = el("i"); meter.style.width = `${(c.n / most) * 100}%`;
    row.append(name, el("b", "", String(c.n)), meter);
    wrap.append(row);
  }
  if (!counts.length) wrap.append(el("p", "say", "Nothing yet."));
  return wrap;
}

async function renderStats() {
  const s = await vow.listening_stats().catch(() => null);
  const body = $("stats-body");
  body.replaceChildren();
  if (!s || !s.plays) { $("stats-count").textContent = ""; body.append(el("p", "say", "Noson keeps count as songs play. Come back after some listening.")); return; }
  $("stats-count").textContent = `${s.plays} plays · ${s.songs} songs · ${s.artists} artists`;
  const day = d => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
  const hour = h => `${String(h).padStart(2, "0")}:00`;
  body.append(
    bars(s.days.map(d => d.n), s.days.map(d => day(d.name)), "The last two weeks"),
    bars(s.hours, s.hours.map((_, h) => hour(h)), "Through the day"),
    ranking("Artists", s.top_artists),
    ranking("Songs", s.top_songs),
    ranking("Rooms", s.rooms),
    ranking("From", s.sources));
}

$("stats-open").onclick = () => { openOverlay("stats"); renderStats(); };
$("stats-close").onclick = () => { $("stats").hidden = true; };

// ---------- alarms ----------

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function allRooms() { return (home?.groups || []).flatMap(g => g.rooms).sort((a, b) => a.name.localeCompare(b.name)); }

function alarmsSaid(text) { $("alarms-said").hidden = !text; $("alarms-said").textContent = text; }

// Sonos's days as seven marks, Sunday first (the same as alarm_days in alarms.vow).
function marksOf(days) {
  if (days === "DAILY") return "1111111";
  if (days === "WEEKDAYS") return "0111110";
  if (days === "WEEKENDS") return "1000001";
  return [0, 1, 2, 3, 4, 5, 6].map(d => days.startsWith("ON_") && days.includes(String(d)) ? "1" : "0").join("");
}

function alarmRow(a) {
  const rooms = allRooms();
  const row = el("div", "alarm");
  if (!a.enabled) row.classList.add("off");
  const time = el("input"); time.type = "time"; time.value = a.time; time.setAttribute("data-vow-nodrag", "");
  time.setAttribute("aria-label", "Time");
  let marks = marksOf(a.days || "DAILY");
  const days = el("div", "alarm-days");
  DAY_LETTERS.forEach((l, d) => {
    const b = el("button", "", l);
    b.setAttribute("aria-label", DAY_NAMES[d]); b.setAttribute("aria-pressed", String(marks[d] === "1"));
    b.onclick = () => { marks = marks.slice(0, d) + (marks[d] === "1" ? "0" : "1") + marks.slice(d + 1); b.setAttribute("aria-pressed", String(marks[d] === "1")); save(); };
    days.append(b);
  });
  const room = el("select"); room.setAttribute("aria-label", "Room"); room.setAttribute("data-vow-nodrag", "");
  for (const r of rooms) { const o = el("option", "", r.name); o.value = r.id; room.append(o); }
  if (a.room && !rooms.some(r => r.id === a.room)) { const o = el("option", "", "A room not found"); o.value = a.room; room.append(o); }
  room.value = a.room || rooms[0]?.id || "";
  const vol = el("input"); vol.type = "range"; vol.min = 0; vol.max = 100; vol.value = a.volume ?? 20; vol.setAttribute("aria-label", "Volume");
  vol.setAttribute("data-vow-nodrag", ""); fill(vol);
  const volN = el("b", "", String(vol.value));
  const music = el("span", "alarm-music", a.music || "Sonos chime");
  const on = el("button", "alarm-on"); on.setAttribute("role", "switch"); on.setAttribute("aria-checked", String(a.enabled)); on.setAttribute("aria-label", "On");
  const del = el("button", "alarm-del", "Delete");
  let id = a.id;
  async function save() {
    if (!time.value || !room.value) return;
    const ok = await vow.save_alarm(speaker, id, time.value, marks, room.value, Number(vol.value), on.getAttribute("aria-checked") === "true").catch(() => false);
    alarmsSaid(ok ? "" : "Could not save that alarm.");
    if (ok && !id) renderAlarms();          // a new alarm: read back its id
  }
  time.onchange = save; room.onchange = save;
  vol.oninput = () => { volN.textContent = vol.value; fill(vol); };
  vol.onchange = save;
  on.onclick = () => { const v = on.getAttribute("aria-checked") !== "true"; on.setAttribute("aria-checked", String(v)); row.classList.toggle("off", !v); save(); };
  del.onclick = async () => {
    if (!id) { row.remove(); return; }
    if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "Sure?"; setTimeout(() => { del.dataset.sure = ""; del.textContent = "Delete"; }, 3000); return; }
    const ok = await vow.remove_alarm(speaker, id).catch(() => false);
    if (ok) renderAlarms(); else alarmsSaid("Could not delete that alarm.");
  };
  const level = el("label", "alarm-vol"); level.append(vol, volN);
  row.append(time, on, days, room, level, music, del);
  return row;
}

async function renderAlarms() {
  if (!speaker) { alarmsSaid("Looking for your speakers…"); return; }
  const list = await vow.alarms(speaker).catch(() => null);
  if (!list) { alarmsSaid("Could not read the alarms."); return; }
  alarmsSaid("");
  $("alarms-count").textContent = list.length ? `${list.length}` : "";
  $("alarm-list").replaceChildren(...list.map(alarmRow));
  if (!list.length) $("alarm-list").append(el("p", "say", "No alarms yet. New alarm makes one; the Sonos app sees it too."));
}

$("alarms-open").onclick = () => { openOverlay("alarms"); renderAlarms(); };
$("alarms-close").onclick = () => { $("alarms").hidden = true; };
$("alarm-add").onclick = () => {
  const empty = $("alarm-list").querySelector("p.say"); if (empty) empty.remove();
  const row = alarmRow({ id: "", time: "07:00", days: "WEEKDAYS", enabled: true, room: allRooms()[0]?.id || "", volume: 20, music: "Sonos chime" });
  $("alarm-list").prepend(row);
  row.querySelector("input[type=time]").focus();
};

// ---------- playing songs on a speaker (through Spotify, with your own key) ----------

async function showSpotifyKey() {
  const ok = await vow.spotify_connected().catch(() => false);
  $("spotify-key-row").hidden = ok; $("spotify-keyed").hidden = !ok;
}
$("spotify-dash").onclick = e => { e.preventDefault(); vow.open_link("https://developer.spotify.com/dashboard").catch(() => {}); };
$("spotify-connect").onclick = async () => {
  const id = $("spotify-id").value.trim(), key = $("spotify-secret").value.trim();
  if (!id || !key) return;
  await vow.connect_spotify(id, key).catch(() => false);
  $("spotify-id").value = ""; $("spotify-secret").value = "";
  showSpotifyKey();
};
$("spotify-disconnect").onclick = async () => { await vow.disconnect_spotify().catch(() => false); showSpotifyKey(); };
$("settings-open").addEventListener("click", showSpotifyKey);

// Plays songs ([{title, artist}]) in the room on screen, in place of its queue; the button says how it went.
async function playSongs(button, songs) {
  const g = current();
  if (!g || !songs.length) return;
  const label = button.textContent;
  button.disabled = true; button.textContent = `Finding ${songs.length} on Spotify…`;
  const r = await vow.play_songs(g.host, g.id, JSON.stringify(songs.map(s => ({ title: s.title, artist: s.artist })))).catch(() => ({ error: "Could not reach the speaker" }));
  button.textContent = r.error ? r.error
    : `Playing on ${names(g)}${r.missing ? ` (${r.missing} not on Spotify)` : ""}`;
  setTimeout(() => { button.textContent = label; button.disabled = false; }, 5000);
}
$("playlist-play").onclick = () => playSongs($("playlist-play"), list.songs);
$("mm-play").onclick = () => playSongs($("mm-play"), mm.picks);
