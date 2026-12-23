import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import {
  arrivalSection,
  keepHold,
  NARROW,
  ROW_FITS,
  sectionAt,
  sectionIds,
  SECTIONS,
  stickyNav,
  type FocusHold,
  type Section,
} from "./adminNav";
import { useMedia } from "./useMedia";

export function DisclosureMark() {
  return (
    <svg className="mca-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 9.5l6 6 6-6" />
    </svg>
  );
}

export function SectionLinks() {
  const sticky = stickyNav({
    narrow: useMedia(NARROW),
    rowFits: useMedia(ROW_FITS),
    popover: typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype,
  });
  const compact = sticky === "picker";
  const [current, setCurrent] = useState<Section | null>(null);
  const nav = useRef<HTMLElement>(null);
  const links = useRef<HTMLUListElement>(null);
  const close = () => {
    if (compact) links.current?.hidePopover();
  };

  useLayoutEffect(() => {
    if (!nav.current) return;
    const bar = nav.current;
    const root = document.documentElement;
    const headings = sectionIds.map((id) => {
      const title = document.getElementById(id)!;
      return { id, title, section: title.closest("section")! };
    });
    let covered = 0;
    let frame = 0;
    let focusedControl: Element | null = null;
    let hold: FocusHold | null = null;

    const updateNavHeight = () => {
      covered = sticky ? bar.getBoundingClientRect().height : 0;
      root.style.setProperty("--mca-nav-height", `${covered}px`);
    };
    const holdFor = (control: Element | null): FocusHold | null => {
      const id = headings.find(({ section }) => section.contains(control))?.id;
      if (!control || !id) return null;
      // Back can restore a scroll position far from the heading it focuses.
      const { top, bottom } = control.getBoundingClientRect();
      if (bottom <= covered || top >= root.clientHeight) return null;
      return { id, y: window.scrollY, height: root.scrollHeight, settled: false };
    };
    const update = () => {
      frame = 0;
      const active = document.activeElement;
      // Measure after focus has scrolled the control into view.
      if (!bar.contains(active) && focusedControl !== active) {
        focusedControl = active;
        hold = holdFor(active);
      } else if (hold) {
        hold = keepHold(hold, { y: window.scrollY, height: root.scrollHeight });
      }
      if (hold) {
        setCurrent(hold.id);
        if (!hold.settled) schedule();
        return;
      }
      const edge = covered + parseFloat(getComputedStyle(headings[0].title).scrollMarginTop);
      const height = root.clientHeight;
      const remaining = root.scrollHeight - height - window.scrollY;
      const positions = headings.map(({ id, title }) => ({ id, top: title.getBoundingClientRect().top }));
      setCurrent(sectionAt(positions, { edge, height, remaining }, arrivalSection(window.location.hash)));
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    const resize = new ResizeObserver(() => {
      updateNavHeight();
      schedule();
    });
    resize.observe(bar);
    for (const { section } of headings) resize.observe(section);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("hashchange", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    updateNavHeight();
    update();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      root.style.removeProperty("--mca-nav-height");
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("hashchange", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
    };
  }, [sticky]);

  return (
    <nav
      id="sections"
      ref={nav}
      className="mca-jump"
      data-sticky={sticky}
      aria-label="Sections"
      tabIndex={-1}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      {compact && (
        <button type="button" className="mca-picker" popoverTarget="section-links">
          <span>Sections</span>
          <strong>{current && SECTIONS[current]}</strong>
          <span className="mca-picker-all">See all {sectionIds.length}</span>
          <DisclosureMark />
        </button>
      )}
      <ul ref={links} role="list" id="section-links" popover={compact ? "auto" : undefined}>
        {sectionIds.map((id) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={current === id ? "location" : undefined}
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

export function AdminQuestion({ ask, consequence }: { ask: string; consequence?: string }) {
  return (
    <>
      {ask}
      {consequence && <> <strong>{consequence}</strong></>}
    </>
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
