import { Fragment, type ReactNode, useId } from "react";
import { storeForLink, type KnownStoreId, type StoreBrand } from "./stores";

const logos: Record<KnownStoreId, ReactNode> = {
  amazon: (
    <svg viewBox="0 0 76 30" focusable="false">
      <text className="wish-store-text" x="2" y="17" textLength="72" lengthAdjust="spacingAndGlyphs">amazon</text>
      <path d="M4 21.5C17 28.5 36 28.5 50 22.5" />
      <path d="M44.1 21.3 50 22.5 46.8 27.6" />
    </svg>
  ),
  target: (
    <>
      <svg viewBox="0 0 24 24" focusable="false">
        <circle cx="12" cy="12" r="8.75" className="wish-store-ring" />
        <circle cx="12" cy="12" r="3.5" className="wish-store-solid" />
      </svg>
      <span>Target</span>
    </>
  ),
  walmart: (
    <>
      <span>Walmart</span>
      <svg viewBox="0 0 24 24" focusable="false" className="wish-store-spark">
        <path d="M12 8.8V2.5M14.8 10.4l5.4-3.15M14.8 13.6l5.4 3.15M12 15.2v6.3M9.2 13.6l-5.4 3.15M9.2 10.4 3.8 7.25" />
      </svg>
    </>
  ),
  etsy: (
    <>
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M5 4.5h14V8h-2V6.5H9.5V11H15v2H9.5v4.5H17V16h2v3.5H5v-2h2v-11H5Z" className="wish-store-solid" />
      </svg>
      <span>Etsy</span>
    </>
  ),
  steam: (
    <>
      <svg viewBox="0 0 24 24" focusable="false">
        <circle cx="12" cy="12" r="9.5" />
        <circle cx="15.5" cy="9" r="3" />
        <path d="M8.5 15.5 13.2 11.2" />
        <circle cx="8.5" cy="15.5" r="2.25" className="wish-store-solid" />
      </svg>
      <span>STEAM</span>
    </>
  ),
  lego: <span className="wish-store-badge">LEGO</span>,
  "best-buy": (
    <svg viewBox="0 0 62 32" focusable="false">
      <path d="M15 2.5h42.5a2 2 0 0 1 2 2v23a2 2 0 0 1-2 2H15L2.5 16Z" className="wish-store-tag" />
      <circle cx="11.5" cy="16" r="2.25" className="wish-store-hole" />
      <text className="wish-store-text" x="37" y="14.5" textAnchor="middle">BEST</text>
      <text className="wish-store-text" x="37" y="26" textAnchor="middle">BUY</text>
    </svg>
  ),
  bookshop: (
    <>
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M12 6.5C9.5 4.8 6 4.4 3 5v13c3-.5 6.5-.2 9 1.5 2.5-1.7 6-2 9-1.5V5c-3-.6-6.5-.2-9 1.5ZM12 6.5v13" />
      </svg>
      <span>Bookshop.org</span>
    </>
  ),
  "barnes-and-noble": (
    <>
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M6 3.5h12v17l-6-3.75-6 3.75Z" />
      </svg>
      <span>Barnes &amp; Noble</span>
    </>
  ),
  rei: (
    <>
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M2 19.5 9 7.5l4.2 6.2 2.8-3.7 6 9.5Z" className="wish-store-solid" />
      </svg>
      <span>REI</span>
    </>
  ),
  ikea: (
    <svg viewBox="0 0 56 26" focusable="false">
      <rect x="1" y="1" width="54" height="24" rx="3" className="wish-store-solid" />
      <ellipse cx="28" cy="13" rx="24" ry="9.5" className="wish-store-oval" />
      <text className="wish-store-text" x="28" y="17.4" textAnchor="middle">IKEA</text>
    </svg>
  ),
  apple: (
    <svg viewBox="0 0 24 24" focusable="false">
      <path
        className="wish-store-solid"
        d="M16.9 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9-.7 0-1.8-.8-3-.8-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.3.9-1.3 1.3-2.6 1.3-2.6s-2.5-1-2.5-3.8ZM14.6 5.6c.6-.8 1.1-1.9 1-3-1 0-2.1.7-2.8 1.5-.6.7-1.1 1.8-1 2.9 1.1.1 2.2-.6 2.8-1.4Z"
      />
    </svg>
  ),
  nintendo: <span className="wish-store-badge">Nintendo</span>,
  babylist: <span>babylist</span>,
  ebay: <span>ebay</span>,
};

function StoreLogo({ store }: { store: StoreBrand }) {
  if (store.kind === "website") {
    return (
      <span className="wish-store-mark wish-store-website" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false">
          <circle cx="12" cy="12" r="9" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
          <path d="M3 12h18M4.6 7.5h14.8M4.6 16.5h14.8" />
        </svg>
        <span className="wish-store-label">
          {store.shortHost.split(".").map((part, i) => (
            <Fragment key={i}>
              {i > 0 && (
                <>
                  .<wbr />
                </>
              )}
              {part}
            </Fragment>
          ))}
        </span>
      </span>
    );
  }
  return <span className={`wish-store-mark wish-store-${store.id}`} aria-hidden="true">{logos[store.id]}</span>;
}

export function ExternalWishLists({ links }: { links: readonly string[] }) {
  const heading = useId();
  if (links.length === 0) return null;
  return (
    <>
      <p id={heading} className="wish-store-heading">External wish lists</p>
      <ul className="wish-store-links" aria-labelledby={heading}>
        {links.map((url) => {
          const store = storeForLink(url);
          return (
            <li key={url}>
              <a
                className="wish-store-link"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${store.name} wish list (opens in a new tab)`}
                title={`${store.name} wish list`}
              >
                <StoreLogo store={store} />
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}
