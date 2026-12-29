import { useLayoutEffect, useRef } from "react";
import { BARE_TABLE, sceneMoves, type Scene } from "./logic";

const SHADE = "M-20-89Q0-98 20-89L35-51Q0-35-35-51Z";

// The bottom edge stays planted along the table's near-facing diagonal.
// The second column projects the height of the screen onto the tabletop
// when packed. Its two wings fold behind it at the same time.
const PACKED = { panel: "matrix(1, .5, -.56, .28, 0, 0)", wing: "skewY(0deg) scaleX(0)" };
const POSE = {
  bare: PACKED,
  packed: PACKED,
  half: { panel: "matrix(1, .5, -.6, .78, 0, 0)", wing: "skewY(-30deg) scaleX(.48)" },
  set: { panel: "matrix(1, .5, 0, 1, 0, 0)", wing: "skewY(-43deg) scaleX(1)" },
};

export function Tabletop({ scene }: { scene: Scene | null }) {
  const art = useRef<SVGSVGElement>(null);
  const panel = useRef<SVGGElement>(null);
  const light = useRef<SVGGElement>(null);
  const previous = useRef<Scene | null>(null);
  const { table, pieces, lit } = scene ?? BARE_TABLE;
  const pose = POSE[table];

  useLayoutEffect(() => {
    const svg = art.current;
    const before = previous.current;
    previous.current = scene;
    if (!svg?.animate || (before?.table === scene?.table && before?.lit === scene?.lit)) return;
    for (const move of svg.getAnimations({ subtree: true })) move.cancel();
    if (!scene) return;
    const rect = svg.getBoundingClientRect();
    const moves = sceneMoves(before, scene, {
      reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      hidden: document.visibilityState !== "visible",
      onScreen: rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth,
    });
    const easing = getComputedStyle(svg).getPropertyValue("--ease-out") || "ease-out";
    if (moves.settle) {
      svg.animate([{ transform: "translateY(-8px)" }, { transform: "none" }], { duration: 440, easing });
    }
    if (moves.hinge && before && panel.current) {
      const from = POSE[before.table];
      const timing = { duration: 520, easing };
      panel.current.animate([
        { transform: from.panel, opacity: before.table === "bare" ? 0 : 1 },
        { transform: pose.panel, opacity: table === "bare" ? 0 : 1 },
      ], timing);
      for (const wing of panel.current.querySelectorAll(".fd-wing")) {
        wing.animate([{ transform: from.wing }, { transform: pose.wing }], timing);
      }
    }
    if (moves.brighten) light.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing });
  }, [scene, table, lit, pose]);

  return (
    <svg ref={art} className="fd-tabletop-art" viewBox="0 0 420 344" aria-hidden="true" focusable="false">
      <path d="M16 232 196 143 406 242 221 338Z" fill="var(--ground-shadow)" />
      <g stroke="var(--navy)" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
        {/* Feet, rail and inset playing surface. */}
        <g fill="var(--leaf-mid)">
          <path d="M39 200v43l18 9 18-9v-30M337 213v40l18 9 18-9v-43M202 280v40l18 9 18-9v-40" />
          <path d="M39 200v43l18 9v-45M337 216v37l18 9v-45M202 280v40l18 9v-42" fill="var(--limb)" />
        </g>
        <path d="M14 174 220 277v23L14 197Z" fill="var(--leaf-soft)" />
        <path d="M220 277 406 184v23L220 300Z" fill="var(--leaf-deep)" />
        <path d="M14 174 200 81 406 184 220 277Z" fill="var(--seafoam-light)" />
        <path d="M36 174 200 92 384 184 220 266Z" fill="var(--seafoam)" strokeWidth="3" />
        <path d="m45 197 19 9m116 58 16 8m49 4 17-8m94-47 19-9" fill="none" strokeWidth="3" />

        {/* Folded leaves sit just below the cover. */}
        {table === "packed" && (
          <path d="m162 132 100 50 53-26.5v9l-53 26.5-100-50Zm100 50v9" fill="var(--limb)" />
        )}
        <g transform="translate(162 132)">
          <g ref={panel} style={{ transform: pose.panel }} opacity={table === "bare" ? 0 : 1}>
            <g className="fd-wing" style={{ transform: pose.wing }}>
              <path d="M0 0h-50v-88h50Z" fill="var(--leaf-mid)" />
              <path d="M-41-12h32m-16-10v9m0-59-14 26h7l-10 21h34l-10-21h7Z" fill="var(--limb)" strokeWidth="3" />
            </g>
            <g transform="translate(100 0)">
              <g className="fd-wing" style={{ transform: pose.wing }}>
                <path d="M0 0h60v-88H0Z" fill="var(--leaf-deep)" />
                <path d="m7-15 19-34 9 16 7-10 12 28Z" fill="var(--limb)" strokeWidth="3" />
                <path d="M35-76a14 14 0 1 0 14 20 17 17 0 0 1-14-20Z" fill="var(--seafoam-light)" strokeWidth="3" />
              </g>
            </g>
            <path d="M0 0v-94h100V0Z" fill="var(--leaf-soft)" />
            <path d="M8-8v-78h84v78Z" fill="var(--navy)" strokeWidth="2" />
            <g fill="var(--seafoam-light)" strokeWidth="3">
              <path d="M38-22v-35h24v35M31-57l19-24 19 24Z" />
              <path d="M17-13v-35h6v6h6v-6h6v16h30v-16h6v6h6v-6h6v35Z" fill="var(--limb)" />
              <path d="M44-13v-6a6 6 0 0 1 12 0v6M50-48v6" fill="var(--navy)" />
              <path d="m23-78 2 7 6 3-6 2-2 7-2-7-6-2 6-3Zm54 3 2 6 5 2-5 2-2 6-2-6-5-2 5-2Z" stroke="none" />
            </g>
          </g>
        </g>

        {/* The route is printed on the map. Only the pawns and die are loose. */}
        {table !== "bare" && (
          <g strokeWidth="3">
            <path d="m88 185 76-38 128 64-76 38Z" fill="var(--seafoam-light)" />
            <path d="M113 172.5l128 64M139 159.5l128 64M120 201l76-38m-44 54 76-38m-44 54 76-38" strokeWidth="2" opacity=".22" fill="none" />
            <path d="M124 186c40-21 84-5 58 11s31 33 63 12" fill="none" strokeDasharray="4 7" />
            <path d="m243 202 15 9m-16-1 17-8" />
            <ellipse cx="123" cy="186" rx="5" ry="3" fill="var(--navy)" />
          </g>
        )}
        {pieces && (
          <>
            <Pawn x={156} y={189} fill="var(--leaf-deep)" />
            <Pawn x={214} y={216} fill="var(--limb)" />
            <g transform="translate(317 176) scale(.88)" strokeWidth="3.5">
              <path d="m-25 0 25-13L25 0 0 13Z" fill="var(--seafoam-light)" />
              <path d="M-25 0 0 13v27l-25-13Z" fill="var(--limb)" />
              <path d="M25 0 0 13v27l25-13Z" fill="var(--leaf-soft)" />
              <g fill="var(--navy)" stroke="none">
                <ellipse rx="4.5" ry="2.7" />
                <g transform="translate(0 13) skewY(27)">
                  <circle cx="-18" cy="8" r="3" />
                  <circle cx="-7" cy="19" r="3" />
                </g>
                <g transform="translate(0 13) skewY(-27)">
                  <circle cx="7" cy="8" r="3" />
                  <circle cx="13" cy="14" r="3" />
                  <circle cx="19" cy="20" r="3" />
                </g>
              </g>
            </g>
          </>
        )}

        {/* A reading lamp with a pull chain and a fluted shade. */}
        <g transform="translate(68 168)">
          <path d="M-22-3v7a22 9 0 0 0 44 0v-7" fill="var(--leaf-deep)" />
          <ellipse cy="-3" rx="22" ry="9" fill="var(--limb)" />
          <path d="M-5-5v-55H5v55q-5 4-10 0Z" fill="var(--leaf-soft)" />
          <path d="M18-49v19" />
          <circle cx="18" cy="-28" r="3" fill="var(--navy)" strokeWidth="2" />
          <circle cy="-94" r="6" fill="var(--leaf-soft)" />
          <path d={SHADE} fill="var(--limb)" />
          {lit && (
            <g ref={light}>
              <path d={SHADE} fill="var(--custard)" />
              <path d="m-43-69-13-3m19-15-10-9m11 47-12 6M0-112v-11" />
            </g>
          )}
          <path d="m-9-91-7 44m25-44 7 44M-33-57q33 13 66 0" fill="none" strokeWidth="2.5" />
        </g>
      </g>
    </svg>
  );
}

function Pawn({ x, y, fill }: { x: number; y: number; fill: string }) {
  return (
    <g transform={`translate(${x} ${y})`} fill={fill} strokeWidth="3.5">
      <ellipse rx="15" ry="7" />
      <path d="M-12-4q6-9 6-20H6q0 11 6 20-12 7-24 0Z" />
      <circle cy="-29" r="11" />
    </g>
  );
}
