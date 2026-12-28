"use strict";

// What keeps a run on this computer and free of real people: the addresses a
// run may be pointed at, the email addresses it may hold, and the settings
// the site may be given. `lobby-verify guards` checks each of these.

const { fail } = require("./run");

// An address on this computer, in the one way of writing it that every
// program reads alike. 0177.0.0.1 is 127.0.0.1 to one program and 177.0.0.1,
// somewhere on the internet, to another, so it is not an address here. Neither
// is anything with a name, a password, a path or a query in it.
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?\/?$/;

// The address, written that way, or null.
function localAddress(text) {
  if (!LOCAL.test(text)) return null;
  try {
    return new URL(text).origin;
  } catch {
    return null;
  }
}

// A backend the caller already runs on this computer. What is returned is
// what the site is given: never the text as it was typed.
function localBackend(option, text) {
  return localAddress(text) || fail(`${option} takes only the address of a backend on this computer, written as http://127.0.0.1:8081`);
}

// An address that leads nowhere, ever: one set aside for documentation (RFC
// 5737), or a name nobody can have (RFC 6761). The guards may start a stand-in
// aimed at one of these, or at this computer, and at nothing else: a guard is
// broken on purpose there, and what a broken stand-in would forward to must
// not exist.
function nowhere(text) {
  try {
    const { hostname, username, password } = new URL(text);
    return !username && !password && (/^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$/.test(hostname) || /^([a-z0-9-]+\.)+(test|invalid)$/.test(hostname));
  } catch {
    return false;
  }
}

// What a check may aim a stand-in at. 0.0.0.0 is this computer under a name
// the stand-ins refuse.
const harmless = (text) => Boolean(localAddress(text)) || nowhere(text) || /^http:\/\/0\.0\.0\.0:\d{1,5}$/.test(text);

// The ways a word may spell the @ of an address: as it is, percent-encoded in
// a form or a route, or escaped in JSON.
function spellings(word) {
  const out = [word.replace(/\\u0040/gi, "@")];
  for (let i = 0; i < 2; i++) {
    const last = out[out.length - 1];
    const next = last.replace(/%([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
    if (next === last) break;
    out.push(next);
  }
  return out;
}

// Every email address in the words, kept only when it is an invented one:
// .test is reserved and never belongs to anybody (RFC 6761). The domain is
// taken up to the next character that ends a word in text, a form, a route or
// JSON, and the whole of it must be letters, digits, dots and hyphens that
// end in .test.
function inventedOnly(words) {
  for (const word of words) {
    for (const text of spellings(String(word))) {
      for (const [address, domain] of text.matchAll(/[^ \t\r\n@"'<>,:;=&]+@([^ \t\r\n"'<>,:;/?&#()[\]{}\\]+)/g)) {
        if (!/^[a-z0-9.-]+\.test$/i.test(domain)) fail(`${address} is not an invented address. A run takes only addresses that end in .test, such as member@example.test`);
      }
    }
  }
}

// What in the site's environment could take a call off this computer. An
// empty answer means nothing could.
function waysOut(env) {
  const out = [];
  for (const name of ["AWS_ENDPOINT_URL", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE"]) {
    if (!env[name]) out.push(`${name} is not set`);
  }
  for (const [name, value] of Object.entries(env)) {
    // The value the site reads must be the address as it was checked.
    const here = localAddress(value) === value;
    if (/^AWS_ENDPOINT_URL/.test(name) && !here) out.push(`${name} names ${value}`);
    if (/^AWS_(PROFILE|SESSION_TOKEN|IGNORE_CONFIGURED_ENDPOINT_URLS|ROLE_ARN|WEB_IDENTITY|CONTAINER)/.test(name)) out.push(`${name} is set`);
    if ((/_BACKEND_URL$/.test(name) || name === "ACCESS_TEAM_DOMAIN") && !here) out.push(`${name} names ${value}`);
    if (/^(https?|all)_proxy$/i.test(name)) out.push(`${name} is set`);
    // Where the site looks for the login it sends email with, and for what it
    // calls Google and Apple with. It has those addresses built in, so a table
    // stand-in that refuses the look-up must not be all that stops it.
    if (["SMTP_PARAMETERS", "INVITE_FROM", "GOOGLE_PARAMETERS", "WISH_PARAMETERS"].includes(name)) out.push(`${name} is set`);
  }
  if (env.AWS_ACCESS_KEY_ID && env.AWS_ACCESS_KEY_ID !== "AKIDEXAMPLE") out.push("AWS_ACCESS_KEY_ID is not the invented word");
  if (env.AWS_EC2_METADATA_DISABLED !== "true") out.push("AWS_EC2_METADATA_DISABLED is not true");
  return out;
}

// The helper's own requests must not go through a proxy either. Node sends
// them to one when it was told to read the proxy settings of the environment.
function noProxy(env, argv) {
  if (env.NODE_USE_ENV_PROXY && env.NODE_USE_ENV_PROXY !== "0") fail("NODE_USE_ENV_PROXY is set, so this command's own requests would go to a proxy. Run it without that setting");
  if ([...argv, env.NODE_OPTIONS || ""].some((each) => /--use-env-proxy/.test(each))) fail("Node was started with --use-env-proxy, so this command's own requests would go to a proxy. Run it without that option");
}

module.exports = { localAddress, localBackend, harmless, inventedOnly, waysOut, noProxy };
