// A sign-in that did not finish, as the site says in the address it sends the
// person back to the welcome with (internal/web, signinProblem). A not-invited
// address may come with its masked form, such as j…@example.test.
export type SignInNotice = { kind: "not-invited"; address?: string } | { kind: "failed" } | { kind: "unavailable" };

// The shape of internal/web's maskAddress, and its length at most.
const MASKED_ADDRESS = /^[a-z0-9]…@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const MASKED_ADDRESS_MAX = 29;

// The welcome's notice from the address's query: the outcome in signin=, and
// with not-invited, the masked address in as=. Anyone can make a link with any
// as=, so only the exact shape the site makes is ever shown.
export function signInNotice(query: URLSearchParams): SignInNotice | undefined {
  switch (query.get("signin")) {
    case "not-invited": {
      const as = query.get("as");
      const masked = as !== null && as.length <= MASKED_ADDRESS_MAX && MASKED_ADDRESS.test(as);
      return { kind: "not-invited", address: masked ? as : undefined };
    }
    case "failed":
      return { kind: "failed" };
    case "unavailable":
      return { kind: "unavailable" };
    default:
      return undefined;
  }
}

// Where the prerendered not-invited welcome leaves room for the address. The
// server puts the masked address there, or "That address" (internal/web/ui.go).
export const ADDRESS_SLOT = "__SIGNIN_ADDRESS__";

// Each outcome's welcome the build prerenders, by the file's suffix.
export const PRERENDERED_NOTICES: Readonly<Record<SignInNotice["kind"], SignInNotice>> = {
  "not-invited": { kind: "not-invited", address: ADDRESS_SLOT },
  failed: { kind: "failed" },
  unavailable: { kind: "unavailable" },
};

// The notice the page's address arrived with, taken off the address so a
// reload or a shared link does not repeat it. as= goes even on its own.
export function takeSignInNotice(): SignInNotice | undefined {
  const url = new URL(window.location.href);
  const notice = signInNotice(url.searchParams);
  if (url.searchParams.has("signin") || url.searchParams.has("as")) {
    url.searchParams.delete("signin");
    url.searchParams.delete("as");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  return notice;
}

const standaloneMode = "(display-mode: standalone)";

export function isStandaloneDisplay(browser: {
  navigator?: Partial<Navigator> & { standalone?: boolean };
  matchMedia?(query: string): { matches: boolean } | null;
}): boolean {
  return browser.navigator?.standalone === true || browser.matchMedia?.(standaloneMode)?.matches === true;
}

export function watchStandaloneDisplay(onChange: () => void) {
  const mode = window.matchMedia?.(standaloneMode);
  mode?.addEventListener("change", onChange);
  return () => mode?.removeEventListener("change", onChange);
}

// The signed-out page's copy of the site's hold on Sign in (internal/web,
// signedOutHoldCookie), which the browser drops when the hold ends.
const HOLD_COOKIE = "site_signed_out_hold";

// Whether a document.cookie string still holds that copy.
export function signInHeld(cookie: string): boolean {
  return cookie.split(";").some((pair) => {
    const [name, ...value] = pair.split("=");
    return name.trim() === HOLD_COOKIE && value.join("=").trim() !== "";
  });
}
