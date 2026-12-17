/* Tooltips: one small label for everything with a data-tip, placed by the page so no frame can clip it. It waits a
   moment before it shows; once one is showing, the next glides straight over, as on the Mac. It sits under its
   thing, or above when there is no room below, and inside the window. "Save  +": what follows two spaces is
   the key for it, shown as a key. A click puts it away until the pointer leaves. */

const tip = el("div", "tip");
tip.setAttribute("aria-hidden", "true");
document.body.append(tip);
let tipFor = null, tipWait = 0;

function showTip(t) {
  const [words, key] = t.dataset.tip.split("  ");
  tip.replaceChildren(el("span", "", words));
  if (key) tip.append(el("kbd", "", key));
  const r = t.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  const below = r.bottom + 8 + h < innerHeight - 8;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  tip.style.top = `${below ? r.bottom + 8 : r.top - h - 8}px`;
  tip.classList.toggle("above", !below);
  tip.classList.add("on");
}

function hideTip() { clearTimeout(tipWait); tip.classList.remove("on"); }

addEventListener("pointerover", e => {
  if (e.pointerType === "touch") return;
  const t = e.target.closest ? e.target.closest("[data-tip]") : null;
  if (t === tipFor) return;
  clearTimeout(tipWait);
  tipFor = t;
  if (!t) { tipWait = setTimeout(hideTip, 120); return; }      // a short gap between two icons keeps it up
  if (tip.classList.contains("on")) showTip(t);
  else tipWait = setTimeout(() => { if (tipFor === t && t.isConnected) showTip(t); }, 450);
});
addEventListener("pointerdown", hideTip, true);
addEventListener("scroll", hideTip, true);
addEventListener("blur", () => { tipFor = null; hideTip(); });
addEventListener("focusin", e => {
  const t = e.target.closest ? e.target.closest("[data-tip]") : null;
  if (t && t.matches(":focus-visible")) { tipFor = t; showTip(t); }
});
addEventListener("focusout", () => { if (tipFor && !tipFor.matches(":hover")) { tipFor = null; hideTip(); } });
