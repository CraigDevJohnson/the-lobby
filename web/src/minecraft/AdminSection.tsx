import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { arrivalSection, sectionAt, sectionIds, SECTIONS, type Section } from "./adminNav";
import { useMedia } from "./useMedia";

export function SectionLinks() {
  const narrow = useMedia("(max-width: 48rem) and (min-height: 20rem), (max-width: 60rem) and (20rem <= height <= 30rem)");
  const compact = narrow && "showPopover" in HTMLElement.prototype;
  const [current, setCurrent] = useState<Section>("mods");
  const nav = useRef<HTMLElement>(null);
  const links = useRef<HTMLUListElement>(null);
  const close = () => {
    if (compact) links.current?.hidePopover();
  };

  useLayoutEffect(() => {
    if (!compact || !nav.current) return;
    const bar = nav.current;
    const root = document.documentElement;
    const headings = sectionIds.map((id) => ({ id, title: document.getElementById(id)! }));
    let frame = 0;

    const update = () => {
      frame = 0;
      const edge = bar.offsetHeight + parseFloat(getComputedStyle(headings[0].title).scrollMarginTop);
      const height = root.clientHeight;
      const remaining = root.scrollHeight - height - window.scrollY;
      const positions = headings.map(({ id, title }) => ({ id, top: title.getBoundingClientRect().top }));
      setCurrent(sectionAt(positions, { edge, height, remaining }, arrivalSection(window.location.hash)));
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(bar);
    for (const { title } of headings) resize.observe(title.closest("section")!);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("hashchange", schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("hashchange", schedule);
    };
  }, [compact]);

  return (
    <nav
      id="sections"
      ref={nav}
      className="mca-jump"
      aria-label="Sections"
      tabIndex={-1}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      {compact && (
        <button type="button" className="mca-picker" popoverTarget="section-links">
          <span>Sections</span>
          <strong>{SECTIONS[current]}</strong>
        </button>
      )}
      <ul ref={links} role="list" id="section-links" popover={compact ? "auto" : undefined}>
        {sectionIds.map((id) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={compact && current === id ? "location" : undefined}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                close();
                document.getElementById(id)?.focus({ preventScroll: true });
              }}
            >
              {SECTIONS[id]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function AdminSection({
  id,
  lead,
  titleRef,
  className,
  children,
}: {
  id: Section;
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
          Back to sections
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
