---
status: accepted
date: 2026-10-11
---

# Zone-wide Cloudflare settings live in bootstrap

Cloudflare allows one zone ruleset per phase and one One-time PIN identity provider per account. The origin-secret header (ADR 0005), the calendar-link settings, Bot Fight Mode and the identity provider are therefore declared once, in `infra/bootstrap`, with one rule per environment. Each rule matches every hostname that environment serves. The environment root declares its DNS records, certificates and Access applications.

Until production existed, the dev root declared all of them. Production first served `next.craigdevjohnson.com` in the same zone, and its first apply would have failed on a second ruleset per phase.

`infra/bootstrap` also declares Smart Tiered Cache once for the zone shared by dev and production (#450).

## Considered options

- The production root owns the zone-wide pieces and takes dev's hostname and origin secret as inputs. Asymmetric: a change to dev's header would need a production deploy and its approval, and the production job would hold dev's secret.
- Each environment in its own Cloudflare zone. Not possible: all hostnames are in `craigdevjohnson.com`.
- Dropping the header in favour of something not zone-wide. API Gateway's HTTP API has no resource policy to allow only Cloudflare, and ADR 0005 stands.

## Consequences

- `bootstrap` is applied with the Cloudflare token as well as the AWS profile, and its gitignored `bootstrap.auto.tfvars` holds every environment's origin secret beside the environment's own `secrets.auto.tfvars` and GitHub's `ORIGIN_SECRET_<ENV>`. Rotating a secret touches all three and needs a `bootstrap` apply and a deploy.
- Update `bootstrap`'s environment map and the environment root together when adding or removing a hostname.
- The move is a one-time import into `bootstrap` after dev forgets the objects through `removed` blocks; `infra/README.md` has the steps.
