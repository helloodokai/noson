/* Album art for songs in lists. Covers come through Vow (the page has no network) and are kept by it, so each
   song's is fetched once. Only covers on screen are fetched, one at a time, and not while the controls are in
   use, since each fetch holds the app's calls for a moment. A picture shows only once it has decoded: until
   then, or if there is none, a quiet tile with the artist's initial. Never a broken image. */

const artWaiting = new Map();   // "title\nartist" -> promise of a checked data: URL or ""
const artQueue = [];
let artBusy = false, touched = 0;
for (const ev of ["pointerdown", "keydown", "wheel"]) addEventListener(ev, () => { touched = Date.now(); }, true);

// a data: URL that really is a picture, or ""
async function decodes(d) {
  if (typeof d !== "string" || !d.startsWith("data:image/")) return "";
  try {
    const img = new Image();
    img.src = d;
    await img.decode();
    return img.naturalWidth > 1 ? d : "";
  } catch (_) { return ""; }
}

function coverFor(x) {
  const key = `${x.title}\n${x.artist}`;
  const got = covers.get(key);
  if (typeof got === "string") return Promise.resolve(got);
  if (!artWaiting.has(key)) artWaiting.set(key, new Promise(resolve => { artQueue.push({ x, key, resolve }); drainArt(); }));
  return artWaiting.get(key);
}

async function drainArt() {
  if (artBusy) return;
  artBusy = true;
  while (artQueue.length) {
    while (Date.now() - touched < 1200) await wait(300);
    const job = artQueue.shift();
    const d = await decodes(await vow.cover(job.x.title, job.x.artist).catch(() => ""));
    covers.set(job.key, d);
    artWaiting.delete(job.key);
    job.resolve(d);
  }
  artBusy = false;
}

const seen = new IntersectionObserver(entries => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    e.target.load();
  }
}, { rootMargin: "200px" });

// a cover tile for a song, filled once its picture is ready
function thumb(x, cls = "thumb") {
  const box = el("i", cls);
  const who = (x.artist || x.title || "?").trim();
  box.dataset.initial = who.charAt(0).toUpperCase();
  let h = 0;
  for (const ch of who) h = (h * 31 + ch.codePointAt(0)) % 360;
  box.style.setProperty("--h", h);                                   // the artist's own colour behind the initial
  const show = d => { if (d) { box.style.backgroundImage = `url("${d}")`; box.classList.add("in"); } };
  const got = covers.get(`${x.title}\n${x.artist}`);
  if (typeof got === "string") show(got);          // already here: shown still, since lists are redrawn often
  else { box.load = () => coverFor(x).then(d => { show(d); box.classList.add("fresh"); }); seen.observe(box); }
  return box;
}

// a row's title block with its cover beside it
function withThumb(what, x) {
  what.classList.add("has-art");
  what.prepend(thumb(x));
  return what;
}
