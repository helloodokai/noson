// Your listening (stats from the heard log) and playing songs on a speaker.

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

// ---------- playing songs on a speaker (through Spotify, with your own key) ----------

async function showSpotifyKey() {
  const ok = await vow.spotify_connected().catch(() => false);
  $("spotify-key-row").hidden = ok; $("spotify-keyed").hidden = !ok;
}
$("spotify-dash").onclick = e => { e.preventDefault(); openLink("https://developer.spotify.com/dashboard"); };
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
