import type { ReactNode, Ref } from "react";

export const SECTIONS = {
  mods: "Mods",
  goals: "Goals",
  players: "Players",
  operators: "Operators",
  backups: "Backups",
};

export function arrivalSection(hash: string) {
  try {
    const id = decodeURIComponent(hash.slice(1));
    return id === "sections" || Object.hasOwn(SECTIONS, id) ? id : null;
  } catch {
    return null;
  }
}

export function AdminSection({
  id,
  lead,
  titleRef,
  className,
  children,
}: {
  id: keyof typeof SECTIONS;
  lead: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={className ? `mcx ${className}` : "mcx"} aria-labelledby={id}>
      <div className="mcx-head">
        <h2 ref={titleRef} id={id} className="mcx-title" tabIndex={-1}>
          {SECTIONS[id]}
        </h2>
        <a className="mcx-back" href="#sections">
          <svg className="mcx-back-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6 14.5l6-6 6 6" />
          </svg>
          <span className="visually-hidden">Back to </span>
          Sections
        </a>
      </div>
      <p className="mcx-lead">{lead}</p>
      {children}
    </section>
  );
}

export function WorldHeading({ name, scope }: { name: string; scope: "goal" | "operators" | "backups" }) {
  return (
    <h3 className="mcx-world-name">
      {name}
      <span className="visually-hidden"> {scope}</span>
    </h3>
  );
}
