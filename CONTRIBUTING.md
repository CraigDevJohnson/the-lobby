# Contributing

This is Craig's personal site, and it is not taking outside contributions. Bug reports are welcome: open an issue with the bug form, and keep personal details out of it, since the repository is public. Report security problems privately as [SECURITY.md](SECURITY.md) describes.

The rest of this page is how changes get made here, by Craig or an agent working for him.

## Making a change

1. Branch from `main`.
2. Run `task` to list the commands. `task ci` starts with [the secret scan](docs/pipeline.md#on-a-pull-request) (`task secrets`), then runs the CI checks without credentials. Run `task go:patch`, `task vuln` and `task lint` separately to check for Go patches, known vulnerabilities and problems in the shell scripts and OpenTofu. For `task lint`, install the versions of ShellCheck, TFLint and Trivy in the [Security workflow](.github/workflows/security.yml).
3. Open a pull request into `main`. The template asks what changes, what was checked (with screenshots for a change to the screens), and what happens after merge.
4. CI (the Go and Infrastructure checks) must pass before `main` takes the change. It runs the Go tests with the race detector, compares the memory store with the DynamoDB code, and checks that every route that changes something refuses a request from another site. Codex reviews Craig's pull requests. A pull request from a branch in this repository (not Dependabot's) also gets a Plan of dev, showing what deploying it would change in AWS and Cloudflare. If its read-only Cloudflare token is missing, the Plan fails before the build. Restore the repository secret `CLOUDFLARE_API_TOKEN_READ_ONLY` and rerun the job.
5. Pull requests are squash-merged. A merge to `main` deploys dev at once; production waits for Craig's approval in that Deploy run ([docs/pipeline.md](docs/pipeline.md)). After each deploy, a smoke test checks the site's health, that nothing reaches it around Cloudflare, the Access redirects, the `/` and `/vip` redirects, the Landing page at `/lobby` and its script, and that a calendar app gets a calendar link's answer without a Cloudflare challenge.

## Conventions

- **Titles**: pull request titles and commit subjects use [Conventional Commits](https://www.conventionalcommits.org/): a type, an optional scope, then a short summary in the imperative that says what changes, such as `feat(foundry): offer Start Foundry and Stop Foundry on the player page`. The types are `feat`, `fix`, `docs`, `refactor`, `test`, `build`, `ci` and `chore`.
- **Words**: use the terms in [CONTEXT.md](CONTEXT.md), such as Member, Cabinet and The VIP Lobby, not their listed synonyms.
- **Decisions**: a decision worth recording gets an ADR in [docs/adr/](docs/adr/).
- **Docs**: update README.md and the docs a change touches in the same pull request.
- **Changelog**: a change someone would notice gets a line under its merge date in [CHANGELOG.md](CHANGELOG.md), in the same pull request. Routine dependency updates do not.
- **Secrets**: never commit them. Secret OpenTofu variables go in `secrets.auto.tfvars`, which is ignored.

## Labels

- Type: `bug`, `enhancement`, `documentation`, `question`, `accessibility`, `security`.
- Triage: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix` ([docs/agents/triage-labels.md](docs/agents/triage-labels.md)).
- Priority: `P0` (emergency) to `P3` (nice to have).
- `dependencies` marks Dependabot's pull requests.
