# Agent guidance

The site behind craigdevjohnson.com: a Go server on AWS Lambda, behind Cloudflare, that serves the React app built from `web/`. Cloudflare Access covers only the sign-in paths and `/admin`. Members' routes are guarded by the site's own Sign-in session, and the Landing page, Privacy and calendar links are public (ADR 0004, ADR 0010). Cabinet backends generally live in their own repos. The site stores saved soccer calendars, Wish Lists and a Foundry group's recap (ADR 0011, ADR 0019, ADR 0023). Read [README.md](README.md) first, then [CONTEXT.md](CONTEXT.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Commands

- `task` lists them all.
- Run `task ci` before pushing. It starts with the [secret scan](docs/pipeline.md#on-a-pull-request) (`task secrets`). It then checks the generated Cabinet catalog, Go formatting, vet, Go tests with the race detector, agreement between the memory and DynamoDB stores (`task store:check`), screen types and tests, and offline OpenTofu checks.
- Run [the other checks](docs/pipeline.md#on-a-pull-request) separately. Use `task go:patch` for Go patches, `task vuln` for known vulnerabilities and `task lint` for shell scripts and OpenTofu. Lint needs ShellCheck, TFLint and Trivy.
- `task tools:generate` updates the Go catalog. `task tools:check` checks it without writing. Both need Node 22.18 or later.
- `task run` builds the screens and serves the site locally, with sign-in disabled.
- The screens need Node 20.19 or later to build and Node 22.18 or later for `task ui:test`.

## Adding a Cabinet

1. Add the Cabinet in `web/src/tools.ts` and a page with the same ID and path in `web/src/pages.ts`. Set the page's `file` to its prerendered HTML filename. If the header changes with sign-in, set `memberFile` for the Member opening too.
2. Register the screen in `web/src/main.tsx` and `web/src/entry-server.tsx`.
3. Cover the Cabinet in `web/src/Privacy.tsx`. Use the topic's exact title for `privacyTopic` in the Cabinet entry.
4. If the Cabinet has an API, mount it in `internal/app/app.go` and set `apiPrefix` to its route prefix. Set `apiPrefix` to `null` for a page alone.
5. Run `go generate ./internal/tools`, then `task ci`. Commit `internal/tools/tools_gen.go` with the change.

## Rules

- Live changes need Craig's go-ahead for that specific change. That covers `task infra:*:apply`, `task infra:inputs:push`, `task member:add` and `task member:remove`, and anything else that writes to AWS or Cloudflare. Offline checks and plans are fine, and so is `task infra:inputs:pull`, which only reads.
- A step these docs describe as run from a computer, a laptop or Craig's Mac can also run in a cloud thread: an agent session in a cloud container, not on Craig's computer. The thread signs in with `aws sso login --sso-session identity-center --use-device-code` and posts the link and the code for Craig to approve on his phone (aws-setup's `aws-design.md` §5.2). Do not ask Craig to use his own computer for a step a cloud thread can do; [infra/README.md](infra/README.md#running-it-locally) says what it cannot do yet. The approval rule above is unchanged there. A thread pulls a root's private input files before it plans, never opens or prints one, and deletes them before it signs out ([infra/README.md](infra/README.md#private-input-files)).
- Deploys run in GitHub Actions: a merge to `main` deploys dev, and production waits for Craig's approval ([docs/pipeline.md](docs/pipeline.md)).
- The repository and its Actions logs are public. Keep email addresses, tokens, calendar links (Session links and Member links) and other personal details out of code, issues, pull requests and logs.
- Screen design follows [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md), the [surface briefs](.impeccable/surfaces/) and the mockups in `.impeccable/`. Give Impeccable a source file or a target like `route:/minecraft`. Use `route:/lobby` or `web/src/Welcome.tsx` for the public welcome, and `route:/vip` or `web/src/VipLobby.tsx` for the signed-in lobby.
- Impeccable Live takes `web/` as the app and reads the component previews from there, so `web/.impeccable/design.json` is a link to `.impeccable/design.json`. Edit the file in the root and keep the link.
- If your session starts in another repository, Impeccable's edit hook can skip files here. Before committing screen changes in that case, run `detect --changed` from this checkout's root with the Impeccable skill's `scripts/impeccable` launcher.

## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues for `CraigDevJohnson/the-lobby`. See [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

Use the default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See [docs/agents/triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Use a single-context layout with root `CONTEXT.md` and `docs/adr/`. See [docs/agents/domain.md](docs/agents/domain.md).

### Verifying a change in the running site

Use the `verify-lobby` skill to show a change to the screens or the Go server working in the real site, or to look at a page as it renders. It builds this checkout, serves it on this computer, drives the pages in a headless browser, and keeps evidence under `.verify/`, which Git ignores. A plain launch is a Visitor's site with sign-in disabled. `lobby-verify launch --sign-in` adds local stand-ins for Cloudflare Access, the site's table and the Cabinets' backends, so invented Members (`.test` addresses only) can sign in and what needs a Sign-in session can be driven, with no change to the site. `lobby-verify guards` checks what the site itself must refuse there, and that every page fits a phone, with larger text too. It reaches no live system by itself, with one exception: saving a wish with a new or changed Product link makes the site ask that page for a picture, so a wish in a run has no Product link unless that request is what you are checking. It proves nothing about Cloudflare or AWS. Its `site member` commands write only the run's own stand-in. A backend named with `--soccer-backend`, `--minecraft-backend` or `--foundry-backend` is the exception: whatever that program can reach, the run can change, so name only one that holds no credentials. See [.agents/skills/verify-lobby/SKILL.md](.agents/skills/verify-lobby/SKILL.md). Project skills live in `.agents/skills/`, and `.claude/skills` is a link to that folder.

### Inspecting deployed dev as a Member

Use the `inspect-dev` skill to see what a signed-in Member sees on `dev.craigdevjohnson.com`, through Cloudflare, Access and AWS. It is a walk in an isolated browser with the dev-only test Member, who holds `soccer`, `wish`, `minecraft` and `foundry` and no admin grant: the signed-out prompt, a sign-in, Your devices, The VIP Lobby, the granted Cabinets on desktop and phone, a refused Cabinet, and sign-out. It opens and cancels a form in Wish Lists, remembers and forgets one Team, and only reads Minecraft and Foundry, whose buttons act on real dev servers. Access emails a real code, so a person types the address and the code in the browser, and the agent never sees either. A pass that cannot sign in is reported as `blocked`, never as a pass, and neither a public page nor a `verify-lobby` run stands in for it. It adds nothing to the site and changes no policy. Evidence stays under `.verify/dev/` with no address, code, cookie, token or private link in it. Setting up or removing the test Member is a live change that needs Craig's go-ahead. See [.agents/skills/inspect-dev/SKILL.md](.agents/skills/inspect-dev/SKILL.md).
