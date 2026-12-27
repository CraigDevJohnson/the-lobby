import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { focusSharedControl, NARROW, ROW_FITS, sectionForHash, sectionIds, SECTIONS, stickyNav, tabDestination, viewPath, type Section } from "./adminNav";
import { AdminIcon } from "../AdminIcon";
import { useMedia } from "./useMedia";

export function DisclosureMark() {
  return (
    <svg className="mca-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 9.5l6 6 6-6" />
    </svg>
  );
}

const Panel = createContext<{ current: Section; compact: boolean; activate: (id: Section) => void } | null>(null);

export function usePanel() {
  return useContext(Panel)!;
}

export function AdminTabs({ onSection, children }: { onSection: (section: Section) => void; children: ReactNode }) {
  const [current, select] = useState(() => sectionForHash(typeof window === "undefined" ? "" : window.location.hash));
  useLayoutEffect(() => onSection(current), [onSection, current]);
  useLayoutEffect(() => {
    // Reveal the destination before the page's fragment handler moves focus.
    const follow = () => {
      if (window.location.pathname === viewPath.admin) flushSync(() => select((prev) => sectionForHash(window.location.hash, prev)));
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  const sticky = stickyNav({
    narrow: useMedia(NARROW),
    rowFits: useMedia(ROW_FITS),
    popover: typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype,
  });
  const compact = sticky === "picker";
  const activate = useCallback((id: Section) => {
    if (window.location.hash !== "#" + id) history.pushState(null, "", "#" + id);
    flushSync(() => select(id));
  }, []);
  return (
    <Panel value={{ current, compact, activate }}>
      <SectionLinks current={current} sticky={sticky} activate={activate} />
      {children}
    </Panel>
  );
}

function SectionLinks({ current, sticky, activate }: {
  current: Section;
  sticky: ReturnType<typeof stickyNav>;
  activate: (id: Section) => void;
}) {
  const compact = sticky === "picker";
  const nav = useRef<HTMLElement>(null);
  const links = useRef<HTMLUListElement>(null);
  const close = () => {
    if (compact) links.current?.hidePopover();
  };

  useLayoutEffect(() => {
    if (!nav.current) return;
    const bar = nav.current;
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--mca-nav-height", sticky ? bar.getBoundingClientRect().height + "px" : "0px");
    const resize = new ResizeObserver(measure);
    resize.observe(bar);
    measure();
    return () => {
      resize.disconnect();
      root.style.removeProperty("--mca-nav-height");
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
      <ul ref={links} role={compact ? "list" : "tablist"} aria-label="Sections" id="section-links" popover={compact ? "auto" : undefined}>
        {sectionIds.map((id) => (
          <li key={id} role={compact ? undefined : "presentation"}>
            <a
              href={`#${id}`}
              id={"tab-" + id}
              role={compact ? undefined : "tab"}
              aria-controls={"panel-" + id}
              aria-selected={compact ? undefined : current === id}
              aria-current={compact && current === id ? "location" : undefined}
              tabIndex={compact || current === id ? 0 : -1}
              onKeyDown={(event) => {
                if (compact || event.altKey || event.metaKey || event.ctrlKey) return;
                const next = tabDestination(id, event.key, sectionIds);
                if (!next && event.key !== " ") return;
                event.preventDefault();
                if (next) document.getElementById("tab-" + next)?.focus();
                else event.currentTarget.click();
              }}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                close();
                activate(id);
                if (compact) document.getElementById(id)?.focus({ preventScroll: true });
                nav.current?.scrollIntoView({ block: "start" });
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
  const panel = useContext(Panel);
  return (
    <section
      id={"panel-" + id}
      role={!panel || panel.compact ? "region" : "tabpanel"}
      hidden={panel !== null && panel.current !== id}
      className={className ? `mcx ${className}` : "mcx"}
      aria-labelledby={id}
    >
      <div className="mcx-head">
        <h2 ref={titleRef} id={id} className="mcx-title" tabIndex={-1}>
          <AdminIcon name={id} />{SECTIONS[id]}
        </h2>
        <a className="mcx-back" href="#sections" onClick={focusSharedControl}>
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
