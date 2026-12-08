import { useId } from "react";
import type { ToolEntry } from "./tools";

// One stroke family for every Tool glyph: 32px grid, 2.5px navy stroke,
// round joins. The admin glyphs are the ordinary glyph plus a small gear, so
// Minecraft Launcher and Minecraft Admin stay distinct side by side.
//
// The named parts (glyph-body, glyph-lid, glyph-page, glyph-rings, glyph-dot,
// glyph-gear) are what The VIP Lobby's cabinet moves when a tile is picked
// (useCabinet.ts). An admin glyph only turns its gear; its body is still
// wrapped inside the mask's group, so the gear's cut would stay put if the
// body ever moved.

const Gear = () => (
  <g transform="translate(24 24)">
    <g className="glyph-gear">
      <circle r="6.2" fill="currentColor" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <rect key={a} x="-1.7" y="-8.4" width="3.4" height="4" rx="0.8" fill="currentColor" transform={`rotate(${a})`} />
      ))}
      <circle r="2.3" fill="var(--card)" />
    </g>
  </g>
);

const Cube = ({ mask }: { mask?: string }) => (
  <g mask={mask}>
    <g className="glyph-body">
      <path d="M16 3.5 27 9.5v13L16 28.5 5 22.5v-13z" />
      <path d="M5 9.5 16 15.5 27 9.5M16 15.5v13" />
    </g>
  </g>
);

const F = ({ mask }: { mask?: string }) => (
  <g mask={mask}>
    <g className="glyph-body">
      <path d="M8 28V5h15M8 15.5h11" strokeWidth="5" strokeLinecap="square" strokeLinejoin="miter" />
    </g>
  </g>
);

// The Lobby's own door, for Lobby Admin: who gets in. Its knob sits on the
// hinge-free left, clear of the gear's cut.
const Door = ({ mask }: { mask?: string }) => (
  <g mask={mask}>
    <g className="glyph-body">
      <path d="M8 28.5V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v21.5M4.5 28.5h23" />
      <circle cx="12" cy="17" r="1.4" fill="currentColor" stroke="none" />
    </g>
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

export function ToolGlyph({ glyph }: { glyph: ToolEntry["glyph"] }) {
  const admin = glyph === "cube-admin" || glyph === "foundry-admin" || glyph === "lobby-admin";
  const maskId = "gear-cut-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const mask = admin ? `url(#${maskId})` : undefined;
  return (
    <svg className="tool-glyph" data-glyph={glyph} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      {admin && (
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse">
            <rect width="32" height="32" fill="white" />
            <circle cx="24" cy="24" r="10.5" fill="black" />
          </mask>
        </defs>
      )}
      <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
        {glyph === "calendar" && <Calendar />}
        {glyph === "gift" && <Gift />}
        {(glyph === "cube" || glyph === "cube-admin") && <Cube mask={mask} />}
        {(glyph === "foundry" || glyph === "foundry-admin") && <F mask={mask} />}
        {glyph === "lobby-admin" && <Door mask={mask} />}
      </g>
      {admin && <Gear />}
    </svg>
  );
}
