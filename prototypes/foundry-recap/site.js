// A stand-in for what the site would answer the Foundry page. It is not the
// site's code and it reaches nothing: it keeps one world in memory and
// answers each request from it.
//
// world: { people, groups, recap, host, starts, recapBroken }
//   host: "stopped" | "starting" | "ready" | "unavailable"
//   starts: how many times Foundry was asked to start
//   recapBroken: true makes every recap route fail, as a storage fault would

import { holds, mayRead, mayWrite, publish, save, shown, withdraw } from "./rule.js";

// An address that leads nowhere, so nothing here can reach the real server.
export const JOIN_URL = "https://foundry.example/join";

export function standIn(world, now = () => new Date()) {
  const asked = [];
  const group = () => world.groups[world.recap.group];
  // A copy, as an answer on the wire is: the page never holds the world.
  const reply = (status, body) => ({ status, body: JSON.parse(JSON.stringify(body)) });
  const status = (code) => reply(code, { state: world.host, join_url: JOIN_URL, checked_at: now().toISOString() });
  const anyOf = (...grants) => (person) => grants.some((grant) => holds(person, grant));
  const writer = (person) => mayWrite(person, group());

  // What the writer gets back from every writer route.
  const writing = () => {
    const { draft, standing } = world.recap;
    return reply(200, {
      draft,
      standing: { kind: standing.kind, at: standing.at ?? null },
      changed: standing.kind === "published" && JSON.stringify(draft) !== JSON.stringify(standing.shown),
    });
  };

  // One row per route: who may ask, and the answer. The two server routes
  // are the site's as they are today. The recap routes are the proposal.
  const routes = {
    "GET /api/foundry/server": {
      allows: anyOf("foundry", "foundry-admin"),
      run: () => (world.host === "unavailable" ? reply(503, { code: "tool_unavailable", join_url: JOIN_URL }) : status(200)),
    },
    "POST /api/foundry/server/start": {
      allows: anyOf("foundry-admin"),
      run: () => {
        if (world.host === "unavailable") return reply(503, { code: "tool_unavailable" });
        if (world.host !== "stopped") return status(200);
        world.starts += 1;
        world.host = "starting";
        return status(202);
      },
    },
    "GET /api/foundry/recap": {
      recap: true,
      allows: anyOf("foundry"),
      // Someone outside the group gets the answer a group with no published
      // card gets. Only the writer's own answer says there is a draft to ask for.
      run: (person) => {
        const body = { recap: mayRead(person, group()) ? shown(world.recap) : null };
        if (writer(person)) body.writer = true;
        return reply(200, body);
      },
    },
    "GET /api/foundry/recap/draft": { recap: true, allows: writer, run: writing },
    "PUT /api/foundry/recap/draft": {
      recap: true,
      allows: writer,
      run: (_person, body) => {
        world.recap = save(world.recap, body);
        return writing();
      },
    },
    "POST /api/foundry/recap/publish": {
      recap: true,
      allows: writer,
      run: () => {
        const result = publish(world.recap, now().toISOString());
        if (!result.ok) return reply(400, { code: "incomplete", missing: result.missing });
        world.recap = result.recap;
        return writing();
      },
    },
    "POST /api/foundry/recap/withdraw": {
      recap: true,
      allows: writer,
      run: () => {
        const result = withdraw(world.recap, now().toISOString());
        if (!result.ok) return reply(409, { code: "not_published" });
        world.recap = result.recap;
        return writing();
      },
    },
  };

  // The site's order: is there such a route, who is asking, may they, and
  // only then the work. So a 401 or a 403 never depends on what the recap holds.
  function answer(route, person, body) {
    if (!route) return reply(404, { code: "not_found" });
    if (!person) return reply(401, { code: "signed_out" });
    if (!route.allows(person)) return reply(403, { code: "no_access" });
    if (route.recap && world.recapBroken) return reply(500, { code: "internal" });
    return route.run(person, body);
  }

  function request(method, path, { as = null, body = null } = {}) {
    const person = Object.hasOwn(world.people, as) ? world.people[as] : null;
    const result = answer(routes[`${method} ${path}`], person, body);
    asked.push({ method, path, status: result.status });
    return result;
  }

  return { world, asked, request, paths: Object.keys(routes) };
}
