"use strict";

// What every stand-in shares. Each listens on 127.0.0.1 only, which keeps
// other computers out, and answers only a request made to its own address,
// which keeps out a page somebody has open on this computer: a page can send
// requests to any port here, and a name it controls can be made to lead to
// 127.0.0.1. A request with another Host is refused. So is one with an
// Origin, which a page's change always carries and the site's never does.

const fs = require("node:fs");
const http = require("node:http");

// DynamoDB's own limit on a request is 16 MB; nothing here sends a tenth of it.
const MAX_BODY = 4 << 20;

// Why this request is not answered, or "" when it may be. own lists the
// addresses the stand-in answers to, as a Host header names them.
function stranger(req, own) {
  if (!own.includes(req.headers.host)) return "this stand-in answers only requests made to its own address";
  if (req.headers.origin !== undefined) return "this stand-in answers the site, and no page";
  return "";
}

// refuse answers 421, "this is not the server you asked for", and says why.
function refuse(res, why) {
  res.writeHead(421, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`${why}\n`);
}

const log = (line) => console.log(JSON.stringify({ time: new Date().toISOString(), ...line }));

// open makes a server listen on this computer and gives the port it got. It
// tries again for a while when this computer has no port to give: a busy one
// can have them all in use for a moment. Anything else that goes wrong is the
// caller's to deal with.
function open(server, port = 0, { tries = 50, every = 500 } = {}) {
  return new Promise((resolve, reject) => {
    const listen = () => server.listen(port, "127.0.0.1");
    server.on("listening", () => resolve(server.address().port));
    server.on("error", (error) => {
      if (error.code !== "EADDRNOTAVAIL" || tries-- <= 0) reject(error);
      else setTimeout(listen, every);
    });
    listen();
  });
}

// What a stand-in that cannot listen does: it says why, and ends.
function cannotListen(error) {
  console.error(`the stand-in cannot listen: ${error.message}`);
  process.exit(2);
}

// serve starts a stand-in. answer gets each request the stand-in may answer,
// with its whole body. Whatever answer throws becomes a 500 for that one
// request: no request may end the process.
function serve({ portFile, listen = 0, note = {}, answer }) {
  let own = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    let size = 0;
    req.on("error", () => {});
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
    });
    req.on("end", () => {
      const why = stranger(req, own) || (size > MAX_BODY ? "the body is too large" : "");
      if (why) {
        refuse(res, why);
        log({ method: req.method, refused: why });
        return;
      }
      try {
        answer(req, res, Buffer.concat(chunks).toString("utf8"));
      } catch (error) {
        if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ code: "internal", message: "the stand-in failed" }));
        log({ method: req.method, path: req.url, failure: error.stack });
      }
    });
  });
  open(server, Number(listen)).then((port) => {
    own = [`127.0.0.1:${port}`];
    fs.writeFileSync(portFile, `${port}\n`);
    log({ did: "listening", address: `http://127.0.0.1:${port}`, ...note });
  }, cannotListen);
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));
}

// The path and the query a request line names, or null for one that names
// none. The text is put behind a fixed address, so that nothing in it, such
// as a second slash, can be read as an address of its own.
function target(req) {
  if (!req.url.startsWith("/")) return null;
  try {
    return new URL(`http://127.0.0.1${req.url}`);
  } catch {
    return null;
  }
}

module.exports = { serve, open, cannotListen, stranger, refuse, target, log };
