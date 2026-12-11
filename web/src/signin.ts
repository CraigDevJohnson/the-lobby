// A sign-in that did not finish, as the site says in the address it sends the
// person back to the welcome with (internal/web, signinProblem). A not-invited
// address may come with its masked form, such as j…@example.test.
export type SignInNotice = { kind: "not-invited"; address?: string } | { kind: "failed" } | { kind: "unavailable" };

// The shape of internal/web's maskAddress, and its length at most.
const MASKED_ADDRESS = /^[a-z0-9]…@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const MASKED_ADDRESS_MAX = 64;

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
