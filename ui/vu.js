/* The aura: the cover breathes. Soft shapes in the song's colours swell out from behind the cover on each beat,
   lean towards the louder channel, and send ripples out on the strong beats. Sonos never shares the sound
   itself, so this is an impression, not a measurement: it moves to the song's tempo (Deezer's BPM, else the
   card's tempo score), its energy and danceability from the sound card, and the room's volume. It settles into
   a faint still glow when nothing plays or the room is muted. */

const vu = { key: "", bpm: 100, energy: 5, dance: 5, colour: "", needles: [0, 0], walk: [0, 0], last: 0, beat: 0, ripples: [] };

// a felt pulse between 70 and 140: Deezer often gives double or half
function feltBpm(bpm) {
  let b = bpm > 0 ? bpm : 100;
  while (b > 140) b /= 2;
  while (b < 70) b *= 2;
  return b;
}

async function vuTrack(t) {
  const key = `${t.title}\n${t.artist}`;
  if (key === vu.key) return;
  vu.key = key;
  Object.assign(vu, { bpm: 100, energy: 5, dance: 5, colour: "" });
  if (!t.title) return;
  let text = await vow.kept_card(t.title, t.artist).catch(() => "");
  if (text && !text.includes('"facts"')) text = await vow.card_facts(t.title, t.artist).catch(() => text);
  if (key !== vu.key || !text) return;
  try {
    const k = JSON.parse(text);
    const s = k.scores || {};
    vu.energy = s.energy ?? 5;
    vu.dance = s.dance ?? 5;
    vu.colour = readable(k.colour) || "";
    vu.bpm = feltBpm(k.facts && k.facts.bpm ? k.facts.bpm : 60 + 8 * (s.tempo ?? 5));
  } catch (_) {}
}

// where each needle wants to be now, 0 (rest) to 1 (full scale)
function vuTargets(now) {
  const g = current();
  if (!g || !playing(g) || g.rooms.every(r => r.muted)) return [0, 0];
  vuTrack(g.track);
  const beat = now / 1000 * vu.bpm / 60;
  const kick = Math.exp(-7 * (beat % 1)) + 0.45 * Math.exp(-9 * ((beat + 0.5) % 1)) * (vu.dance / 10);
  const gain = 0.3 + 0.7 * Math.sqrt(g.volume / 100);
  return [0, 1].map(i => {
    vu.walk[i] = Math.max(-0.12, Math.min(0.12, vu.walk[i] + (Math.random() - 0.5) * 0.03));
    const level = 0.28 + 0.045 * vu.energy + (0.12 + 0.02 * vu.dance) * kick + vu.walk[i];
    return Math.max(0, Math.min(1.05, level * gain));
  });
}

// the shape's edge at an angle: a circle bent by a few slow waves, pushed out by the beat
function auraRadius(a, base, swell, t, seed, lean) {
  const waves = Math.sin(a * 3 + t * 0.7 + seed) * 0.05 + Math.sin(a * 5 - t * 1.1 + seed * 2) * 0.03 * (1 + swell)
              + Math.sin(a * 2 + t * 0.4 + seed * 3) * 0.04;
  return base * (1 + waves * 0.7 + swell * 0.18 + lean * Math.cos(a) * 0.08);
}

// How strong the aura is, from Settings: 0 (off) to 1
let auraStrength = 0.4;
function showAuraStrength() {
  $("aura-strength").value = Math.round(auraStrength * 100);
  $("aura-strength-n").textContent = auraStrength ? `${Math.round(auraStrength * 100)}` : "Off";
  fill($("aura-strength"));
  $("aura").hidden = !auraStrength;
}
vow.aura_strength().then(n => { auraStrength = n / 100; showAuraStrength(); }).catch(() => {});
$("aura-strength").oninput = () => {
  auraStrength = Number($("aura-strength").value) / 100;
  showAuraStrength();
  vow.set_aura_strength(Math.round(auraStrength * 100)).catch(() => {});
};

// The canvas reaches a little past the cover on every side (see .aura); the shapes, with their blur, are kept
// inside it, so nothing is ever cut off at its edge. The blur is the canvas's own CSS filter, which every
// web view draws (a canvas context's filter is not drawn everywhere).
function drawAura(canvas, needles, t) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== w) {
    canvas.width = w; canvas.height = h;
    canvas.style.filter = `blur(${Math.round(w * 0.02)}px)`;
  }
  const c = canvas.getContext("2d");
  c.clearRect(0, 0, w, h);
  if (!auraStrength) return;
  const css = getComputedStyle(document.documentElement);
  const accent = css.getPropertyValue("--accent").trim() || "#fff";
  const colours = [vu.colour || accent, accent, vu.colour || accent];
  const level = (needles[0] + needles[1]) / 2, lean = needles[1] - needles[0];
  const cx = w / 2, cy = h / 2;
  const room = Math.min(w, h) / 2 - w * 0.02 * 2.5;                 // the most the shape may reach, blur and all
  const base = Math.min(w, h) * 0.38;                                // the cover's own edge: the beat pushes it out from there
  colours.forEach((colour, k) => {
    c.beginPath();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const r = Math.min(room, auraRadius(a, base * (1 - k * 0.05), level * auraStrength * (1 - k * 0.25), t + k * 1.7, k * 2.3, lean));
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.globalAlpha = (0.12 + level * 0.3) * auraStrength * (1 - k * 0.2);
    c.fillStyle = colour;
    c.fill();
  });
  for (const r of vu.ripples) {
    const age = (t - r.born) / 1.6;
    c.beginPath();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const rr = Math.min(room, auraRadius(a, base * (0.95 + age * 0.3), 0, r.born, r.seed, 0));
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.globalAlpha = Math.max(0, (1 - age) * (1 - age) * 0.5 * r.strength * auraStrength);
    c.strokeStyle = vu.colour || accent;
    c.lineWidth = 2;
    c.stroke();
  }
  c.globalAlpha = 1;
}

const stillVu = matchMedia("(prefers-reduced-motion: reduce)");
function tickVu(now) {
  requestAnimationFrame(tickVu);
  const canvas = $("aura");
  if (!canvas || !auraStrength || document.hidden || now - vu.last < 33) return;   // about 30 frames a second is plenty
  const dt = Math.min(0.1, (now - (vu.last || now)) / 1000);
  vu.last = now;
  const t = now / 1000;
  const targets = vuTargets(stillVu.matches ? 0 : now);
  vu.needles = vu.needles.map((n, i) => {
    const want = stillVu.matches && targets[i] ? 0.4 : targets[i];
    return n + (want - n) * (1 - Math.exp(-dt / (want > n ? 0.07 : 0.28)));   // quick to swell, slow to settle
  });
  // a ripple on each downbeat, when it is loud enough to matter
  const beat = Math.floor(t * vu.bpm / 60);
  if (beat !== vu.beat) {
    vu.beat = beat;
    const level = (vu.needles[0] + vu.needles[1]) / 2;
    if (!stillVu.matches && level > 0.25 && beat % 4 === 0) vu.ripples.push({ born: t, seed: Math.random() * 6, strength: Math.min(1, level * 1.3) });
  }
  vu.ripples = vu.ripples.filter(r => t - r.born < 1.6);
  drawAura(canvas, vu.needles, stillVu.matches ? 0 : t);
}
requestAnimationFrame(tickVu);
