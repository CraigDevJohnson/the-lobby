import type { Ref } from "react";

export function Presents({ ref }: { ref: Ref<SVGGElement> }) {
  return (
    <svg className="wish-presents" viewBox="0 0 360 262" width="360" height="262" aria-hidden="true" focusable="false">
      <path d="M9 181 176 97.5l182.5 91-180.5 75z" fill="var(--ground-shadow)" />

      <g stroke="var(--navy)" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
        <path d="M28.5 154.5v28.5l13.5 7v-29zM297 154.5v28.5l13 7v-29zM163 221.5v29l13 6.5v-28.5z" fill="var(--limb)" />
        <path d="M55 154.5v28.5l-13 7v-29zM323.5 154.5v28.5l-13.5 7v-29zM189 221.5v29l-13 6.5v-28.5z" fill="var(--leaf-mid)" />
        <path d="M22 148v11l154 77v-11z" fill="var(--limb)" />
        <path d="M330 148v11l-154 77v-11z" fill="var(--leaf-mid)" />
        <path d="m176 71 154 77-154 77L22 148z" fill="var(--leaf-soft)" />

        <g ref={ref}>
          <g>
            <path d="M211 33.5 257.5 56.5V160L211 137z" fill="var(--leaf-soft)" />
            <path d="M303.5 33.5 257.5 56.5V160l46-23z" fill="var(--leaf-mid)" />
            <path d="m257.5 10.5 46 23-46 23-46.5-23z" fill="var(--limb)" />
            <g fill="var(--custard)" strokeWidth="2.5">
              <path d="M227 145V41.5l46.5-23 14 7-46 23V152zM227 41.5l14.5 7" />
              <path d="M287.5 145V41.5l-46-23-14.5 7 46.5 23V152zM287.5 41.5l-14 7" />
            </g>
            <Bow x={257.5} y={33.5} size={1.22} />
          </g>

          <g>
            <path d="M60.5 74l77 38.5v69l-77-38.5z" fill="var(--limb)" />
            <path d="M214.5 74l-77 38.5v69l77-38.5z" fill="var(--leaf-soft)" />
            <path d="m137.5 35.5 77 38.5-77 38.5-77-38.5z" fill="var(--seafoam-light)" />
            <g fill="var(--custard)" strokeWidth="2.5">
              <path d="M91 158V89l77-38.5 16.5 8-77 38.5v69.5zM91 89l16.5 8" />
              <path d="M184.5 158V89l-77-38.5-16.5 8L168 97v69.5zM184.5 89 168 97" />
            </g>
            <Bow x={137.5} y={74} size={1.5} />
          </g>

          <g>
            <path d="M140.5 142.5v42a42 21 0 0 0 84 0v-42z" fill="var(--limb)" />
            <path d="M175 154.5v51h15v-51" fill="var(--custard)" strokeWidth="2.5" />
            <path d="M136.5 140.5v14a46 23 0 0 0 92 0v-14z" fill="var(--seafoam-light)" />
            <ellipse cx="182.5" cy="140.5" rx="46" ry="23" fill="var(--seafoam-light)" />
            <path d="M175 140.5v37h15v-37M175 163.5h15" fill="var(--custard)" strokeWidth="2.5" />
            <path d="M182.5 140.5c37 2 61 14 62 67" fill="none" strokeWidth="2.5" />
            <g transform="translate(244.5 203) rotate(-10)">
              <path d="M-7 0H7l8 9v32h-30V9z" fill="var(--seafoam-light)" />
              <circle cy="9" r="3" fill="var(--navy)" stroke="none" />
              <path d="M-7 22H7M-7 31H3" strokeWidth="2.5" />
            </g>
            <Bow x={182.5} y={140.5} size={1.25} />
          </g>
        </g>
      </g>
    </svg>
  );
}

function Bow({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`} fill="var(--custard)" strokeWidth={2.5 / size}>
      <path d="m-3 1-12 12h9l6-8 7 10 8-3z" />
      <path d="M0 0C-8-16-26-19-27-8-28 3-12 5 0 0ZM0 0C8-16 26-19 27-8 28 3 12 5 0 0Z" />
      <path d="m-10-6 6 3M10-6 4-3" fill="none" />
      <rect x="-6" y="-7" width="12" height="11" rx="4" />
    </g>
  );
}

export function BlankTag() {
  return (
    <svg className="wish-blank-tag" viewBox="-48 8 208 92" width="208" height="92" aria-hidden="true" focusable="false">
      <g stroke="var(--navy)" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
        <g transform="rotate(-5 90 56)">
          <path d="M56 24h86a9 9 0 0 1 9 9v46a9 9 0 0 1-9 9H56L38 70V42z" fill="var(--seafoam-light)" />
          <path d="M56 24h14v64H56L38 70V42z" fill="var(--limb)" />
          <circle cx="54" cy="56" r="5.5" fill="var(--card)" />
        </g>
        <path d="M54 59C24 72 2 56 3 36S29 17 30 29C31 45 2 50-15 37Q-27 28-40 41" fill="none" />
      </g>
    </svg>
  );
}

export function HeldString() {
  return (
    <svg className="wish-held-string" viewBox="0 0 32 28" aria-hidden="true" focusable="false">
      <circle cx="26" cy="21" r="3.5" />
      <path d="M3 2C-1 16 8 27 26 21" />
    </svg>
  );
}
