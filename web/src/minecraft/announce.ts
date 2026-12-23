// announcer writes a page's status line. The line empties first and fills a
// frame later, so the same words are read out again. clear also drops words
// still waiting for their frame.
export function announcer(show: (text: string) => void) {
  let frame = 0;
  let topic: "launcher" | undefined;
  const clear = (only?: "launcher") => {
    if (only && only !== topic) return;
    cancelAnimationFrame(frame);
    topic = undefined;
    show("");
  };
  const say = (text: string, about?: "launcher") => {
    clear();
    topic = about;
    frame = requestAnimationFrame(() => show(text));
  };
  return { say, clear };
}
