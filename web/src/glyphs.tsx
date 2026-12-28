import type { Cabinet } from "./tools";

// useCabinet.ts moves the named parts when a tile is picked.
const Cube = () => (
  <g className="glyph-body">
    <path d="M16 3.5 27 9.5v13L16 28.5 5 22.5v-13z" />
    <path d="M5 9.5 16 15.5 27 9.5M16 15.5v13" />
  </g>
);

const F = () => (
  <g className="glyph-body">
    <path d="M8 28V5h15M8 15.5h11" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
  </g>
);

// Drawn as its binding (top and rule) and a page below it, so the page can
// flip over the binding to the next one.
const Calendar = () => (
  <g>
    <path d="M4.5 12.5v-2a4 4 0 0 1 4-4h15a4 4 0 0 1 4 4v2z" />
    <path className="glyph-rings" d="M10.5 3.5v6M21.5 3.5v6" />
    <g className="glyph-page">
      <path d="M4.5 12.5v11a4 4 0 0 0 4 4h15a4 4 0 0 0 4-4v-11" />
      {[17.5, 22.5].map((y) =>
        [10.5, 16, 21.5].map((x) => (
          <circle key={`${x}-${y}`} className="glyph-dot" cx={x} cy={y} r="1.3" fill="currentColor" stroke="none" />
        )),
      )}
    </g>
  </g>
);

// Drawn as the box and its lid (with the bow), so the lid can hop off the
// box and land back on it.
const Gift = () => (
  <g>
    <g className="glyph-body">
      <path d="M6 14h20v13H6zM16 14v13" />
    </g>
    <g className="glyph-lid">
      <path d="M4.5 9h23v5h-23zM16 9v5" />
      <path d="M16 9c-6 0-9-2-7-5 2-2 5 0 7 5 2-5 5-7 7-5 2 3-1 5-7 5z" />
    </g>
  </g>
);

export function ToolGlyph({ glyph }: { glyph: Cabinet["glyph"] }) {
  return (
    <svg className="tool-glyph" data-glyph={glyph} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
        {glyph === "calendar" && <Calendar />}
        {glyph === "gift" && <Gift />}
        {glyph === "cube" && <Cube />}
        {glyph === "foundry" && <F />}
      </g>
    </svg>
  );
}
