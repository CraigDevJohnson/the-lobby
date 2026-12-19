import { Robot } from "./Robot";

// What the site answers, with a 404, for any address it has no page for. It
// names only Let's Plan Soccer, the one Tool that is public, so it shows a
// stranger nothing that a Visitor's front page does not. The links are plain,
// so the page reads and works without JavaScript.
export function NotFound() {
  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header-inner">
          <a className="identity identity-compact" href="/">
            The Lobby
          </a>
        </div>
      </header>

      <main className="nf-ground">
        <div className="nf-main">
          <h1 className="nf-title">We can’t find that page</h1>
          <p className="nf-lead">The address may have a typo, or the link may be out of date. Start from here instead.</p>
          <p className="nf-links">
            <a className="tactile tactile-small" href="/">
              Go to The Lobby
            </a>
            <a className="tactile tactile-small" href="/soccer">
              Let’s Plan Soccer
            </a>
          </p>
        </div>
      </main>

      <footer className="page-footer">
        <div className="page-footer-inner">
          <Robot className="lobby-robot" />
          <a href="/privacy">Privacy</a>
        </div>
      </footer>
    </div>
  );
}
