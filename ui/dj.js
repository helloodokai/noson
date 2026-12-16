/* The DJ: when one song follows another in the room on screen, a line under the album says how they connect,
   written by your model (or kept from the last time the same two songs met). It fades after a while. Talk on
   the radio is not a song, so it never gets a line. Off in Settings, Between songs. */

let djOn = true, djStream = 0, djTimer = 0;
const djLast = new Map();          // group id -> the last song heard there, {title, artist}

function djShow(text) {
  const p = $("dj");
  p.textContent = text;
  p.hidden = !text;
  p.classList.remove("gone");
  clearTimeout(djTimer);
  if (text) djTimer = setTimeout(() => p.classList.add("gone"), 45000);
}

function djSync() {
  const g = current();
  if (!g) return;
  const t = g.track;
  const song = playing(g) && t.title && t.artist && !isProgramme(t);
  const before = djLast.get(g.id);
  if (!song) { if (!t.title) djShow(""); return; }
  if (before && before.title === t.title && before.artist === t.artist) return;
  djLast.set(g.id, { title: t.title, artist: t.artist });
  if (djStream) { vow.stream_stop(djStream).catch(() => {}); djStream = 0; }
  djShow("");
  if (before && djOn) djSay(g.id, before, { title: t.title, artist: t.artist });
}

async function djSay(id, before, now) {
  const s = await vow.dj_start(before.title, before.artist, now.title, now.artist).catch(() => null);
  const still = () => current()?.id === id && current().track.title === now.title;
  if (!s || !still()) { if (s && s.stream) vow.stream_stop(s.stream).catch(() => {}); return; }
  if (s.cached) { djShow(s.cached); return; }
  if (!s.stream) return;
  const stream = djStream = s.stream;
  let text = "";
  for (;;) {
    if (stream !== djStream || !still()) { vow.stream_stop(stream).catch(() => {}); return; }
    const p = await vow.stream_poll(stream).catch(() => ({ text: "", done: true, error: "failed" }));
    text += p.text;
    if (p.done) {
      djStream = 0;
      if (!p.error && text.trim()) djShow(await vow.keep_dj(before.title, before.artist, now.title, now.artist, text).catch(() => ""));
      return;
    }
    await wait(300);
  }
}

function showDjSetting() {
  for (const b of document.querySelectorAll("#dj-on button")) b.setAttribute("aria-checked", String((b.dataset.on === "1") === djOn));
}
vow.dj_on().then(on => { djOn = on; showDjSetting(); }).catch(() => {});
for (const b of document.querySelectorAll("#dj-on button")) {
  b.onclick = async () => {
    djOn = await vow.set_dj(b.dataset.on === "1").catch(() => djOn);
    showDjSetting();
    if (!djOn) djShow("");
  };
}
