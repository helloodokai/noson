/* Small things: the icon of the open panel stays lit in the top bar. */
for (const id of overlays) {
  const panel = $(id), button = document.getElementById(`${id}-open`);
  if (!panel || !button) continue;
  new MutationObserver(() => button.classList.toggle("on", !panel.hidden)).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
}

/* "Built by Odokai", in the corner of every screen: opens odok.ai in the browser */
$("odokai").onclick = e => { e.preventDefault(); openLink("https://odok.ai"); };
