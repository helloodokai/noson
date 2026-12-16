/* Small things: the icon of the open panel stays lit in the top bar. */
for (const id of overlays) {
  const panel = $(id), button = document.getElementById(`${id}-open`);
  if (!panel || !button) continue;
  new MutationObserver(() => button.classList.toggle("on", !panel.hidden)).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
}
