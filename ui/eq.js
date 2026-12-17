/* A room's sound: bass, treble and loudness. The speaker keeps them itself, so they hold across apps and
   restarts. Changes show at once and are sent as the slider moves; a refusal puts the last good value back. */

const eqState = { room: null, at: null, eq: null, sending: {} };

async function openEq(r, button) {
  const panel = $("eq");
  Object.assign(eqState, { room: r, at: button, eq: null });
  for (const b of document.querySelectorAll(".eq-btn.on")) b.classList.remove("on");
  button.classList.add("on");
  panel.hidden = false;
  renderEq();
  place();
  const e = await vow.eq(r.host).catch(() => null);
  if (eqState.room !== r) return;
  eqState.eq = e && e.ok ? e : { error: true };
  renderEq();
}

function closeEq() {
  $("eq").hidden = true; eqState.room = null;
  for (const b of document.querySelectorAll(".eq-btn.on")) b.classList.remove("on");
}

// beside the room's tile, kept on screen
function place() {
  const panel = $("eq"), tile = document.querySelector(`[data-room="${eqState.room.id}"]`);
  const r = (tile || eqState.at).getBoundingClientRect(), w = panel.offsetWidth, h = panel.offsetHeight;
  panel.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2))}px`;
  panel.style.top = `${Math.max(12, r.top - h - 10)}px`;
}

// sends the newest value only, and only once the last one is answered
async function sendEq(what, value, call) {
  const s = eqState.sending;
  s[what] = value;
  if (s[`${what}-busy`]) return;
  s[`${what}-busy`] = true;
  let sent;
  do {
    sent = s[what];
    const r = eqState.room;
    const ok = await call(r.host, sent).catch(() => false);
    if (!ok && eqState.room === r && eqState.eq) { eqState.eq.failed = true; renderEq(); }
  } while (s[what] !== sent);
  s[`${what}-busy`] = false;
}

function slider(label, key, call) {
  const e = eqState.eq;
  const row = el("label", "eq-row");
  const value = el("span", "eq-val", (e[key] > 0 ? "+" : "") + e[key]);
  const input = el("input");
  Object.assign(input, { type: "range", min: -10, max: 10, step: 1, value: e[key] });
  input.style.setProperty("--at", `${(e[key] + 10) * 5}%`);
  input.oninput = () => {
    e[key] = Number(input.value);
    value.textContent = (e[key] > 0 ? "+" : "") + e[key];
    input.style.setProperty("--at", `${(e[key] + 10) * 5}%`);
    sendEq(key, e[key], call);
  };
  input.ondblclick = () => { input.value = 0; input.oninput(); };
  row.append(el("span", "eq-name", label), input, value);
  return row;
}

function renderEq() {
  const panel = $("eq"), e = eqState.eq, r = eqState.room;
  if (!r) return;
  const head = el("div", "eq-head");
  head.append(el("b", "", r.name), el("span", "", "Sound"));
  const body = [head];
  if (!e) body.push(el("p", "eq-note", "Asking the speaker…"));
  else if (e.error) body.push(el("p", "eq-note", "The speaker did not answer."));
  else {
    body.push(slider("Bass", "bass", vow.set_bass), slider("Treble", "treble", vow.set_treble));
    const loud = el("button", "eq-toggle" + (e.loudness ? " on" : ""), "Loudness");
    loud.setAttribute("aria-pressed", String(e.loudness));
    loud.onclick = () => { e.loudness = !e.loudness; renderEq(); sendEq("loudness", e.loudness, vow.set_loudness); };
    const flat = el("button", "eq-flat", "Flat");
    flat.disabled = e.bass === 0 && e.treble === 0;
    flat.onclick = () => {
      e.bass = 0; e.treble = 0; renderEq();
      sendEq("bass", 0, vow.set_bass); sendEq("treble", 0, vow.set_treble);
    };
    const foot = el("div", "eq-foot");
    foot.append(loud, flat);
    body.push(foot);
    if (e.failed) body.push(el("p", "eq-note", "The speaker refused a change; open it again to see where it is."));
    body.push(el("p", "eq-note", "Kept by the speaker, for every app."));
  }
  panel.replaceChildren(...body);
}

addEventListener("pointerdown", e => {
  if (!$("eq").hidden && !e.target.closest("#eq") && !e.target.closest(".eq-btn")) closeEq();
}, true);
addEventListener("keydown", e => { if (e.key === "Escape") closeEq(); });
addEventListener("resize", () => { if (!$("eq").hidden) place(); });
