/* The model's replies as they stream in. The app's loop hears each piece and sends it here unasked
   ({stream, text}, then {stream, end: true, error} once the reply is complete); streamPoll(id) gives what has
   come since it was last asked, as the poll it replaces did: { text, done, error, thinking }. */

const streamed = new Map();   // stream id -> { text, done, error } not yet read

vow.on(t => {
  if (!t.startsWith('{"stream"')) return;
  let p;
  try { p = JSON.parse(t); } catch (_) { return; }
  const s = streamed.get(p.stream) || { text: "", done: false, error: "" };
  s.text += p.text || "";
  if (p.end) { s.done = true; s.error = p.error || ""; }
  streamed.set(p.stream, s);
});

async function streamPoll(id) {
  const s = streamed.get(id) || { text: "", done: false, error: "" };
  if (s.done) streamed.delete(id); else streamed.set(id, { text: "", done: false, error: "" });
  return { text: s.text, done: s.done, error: s.error, thinking: false };
}
