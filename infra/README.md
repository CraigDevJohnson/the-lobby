# Infrastructure

OpenTofu for the site and for the family's Cloudflare Gateway. Five roots, one module.

| Path | What it is |
|---|---|
| `bootstrap/` | Applied from a checkout, this root owns the private S3 bucket that holds every root's state (its own included), the three roles GitHub Actions assumes and the $5 monthly budget. It also owns the shared Cloudflare settings (ADR 0008) for the origin-secret header, calendar links, Bot Fight Mode, Smart Tiered Cache and the One-time PIN identity provider. |
| `modules/site/` | Everything one environment of the site needs: the Lambda, API Gateway, the Sign-in sessions table, the Cabinet backends the site may call, the rule that starts [the daily calendar updates](#the-daily-calendar-updates), production's [alarms](../docs/pipeline.md#when-an-alarm-emails-you), and the Cloudflare DNS records, busy-page Worker, routes and Access applications for its hostname: `/signin` for Members, and `/admin` for the family devices page (ADR 0010). |
| `environments/dev/` | `dev.craigdevjohnson.com`. Calls the module, stores state in the bucket. |
| `environments/prod/` | `craigdevjohnson.com`. The same module; its deployer role, boundary and state key come from `bootstrap`, so the two environments cannot drift apart. |
| `zero-trust/` | The [family Gateway configuration](#the-family-gateway-configuration) (ADR 0009). It covers the Kids and Adults DNS locations, policies and kids' allows, device enrollment, the Gateway root and inspection switches. It also declares the Owner's profile matched by `owner_email`, the development bypass list and its macOS-only HTTP policy. The tests check both device scopes and certificate installation. Applied by hand, outside Deploy. |

Cloudflare allows one zone ruleset per phase and one One-time PIN identity provider per account, so those cannot belong to an environment: `bootstrap` declares each once, with one rule per environment's hostname, and every root that applies it needs the Cloudflare token too (ADR 0008). The module only reads the One-time PIN provider, finding it by type, for the Access application's allowed login methods.

## Running it locally

Where this page says a computer, a laptop or Craig's Mac, a cloud thread counts too: an agent session in a cloud container, not on Craig's computer. It signs in with `aws sso login --sso-session identity-center --use-device-code` in place of each `aws sso login` below. No browser opens: the thread posts the link and the code, which lasts 10 minutes, and Craig approves on his phone (aws-setup's `aws-design.md` §5.2). One sign-in covers every profile, and each thread needs its own. What needs Craig's approval first does not change. As of 2026-11-17 the sign-in has been proven with read-only calls and, in aws-setup, `tofu plan` and one approved `tofu apply` of a saved plan; `task member:add`, SecureString writes and `bootstrap`'s role changes use the same sign-in and tools but have not been tried from a cloud thread.

Planned from a checkout, each root also reads a gitignored file of private inputs that a fresh checkout lacks: `bootstrap.auto.tfvars`, `zero-trust.auto.tfvars` or an environment's `secrets.auto.tfvars`. These files are in the state bucket, and a cloud thread fetches them with `task infra:inputs:pull` before it plans a root ([Private input files](#private-input-files), ADR 0016). All four were uploaded on 2026-11-17 by a cloud thread that had copied them from Craig's computer. The same thread pulled them back and planned `bootstrap`, which showed no changes, and `zero-trust`, which showed only the in-place update of the two DNS locations that `infra/zero-trust/locations.tf` describes. The Cloudflare token a cloud container is given in `CLOUDFLARE_API_TOKEN` was enough for both plans. No cloud thread has applied either root.

A cloud thread does not run the wizards, which ask a person at the keyboard; where it runs a wizard's commands itself, Craig's approval in the conversation takes the place of the wizard's `y`. Setting a secret value and the production approval in GitHub stay Craig's, from a phone or any browser, and so does anything checked on a real device.

Needs OpenTofu 1.13 or newer, an AWS SSO login, and a Cloudflare API token, either in the environment or in the file `~/.config/craigdevjohnson/cloudflare_api_token` (mode 600) that `task infra:dev:plan` and `task infra:dev:apply` read. Nothing secret goes in the repo.

```sh
export AWS_PROFILE=workloads-admin
aws sso login
export CLOUDFLARE_API_TOKEN=...   # or leave it to the token file above
```

### Cloudflare permissions

Scope Workers Scripts to the account that holds `craigdevjohnson.com` and Workers Routes to that zone. Use the following [busy-page Worker](../docs/adr/0025-busy-page-at-cloudflare.md) permissions for dev and production.

| Token | Account / Workers Scripts | Zone / Workers Routes |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` for deploys and local applies | Edit | Edit |
| `CLOUDFLARE_API_TOKEN_READ_ONLY` for pull-request plans | Read | Read |

The Plan token also needs Read for Zone, DNS, Access Apps and Access Identity Providers. Keep it separate from the token that can edit the zone.

When OpenTofu creates, changes or repairs a site route, it runs [worker-quota.sh](modules/site/worker-quota.sh) with the deploy token. The [provider lacks the quota setting](https://github.com/cloudflare/terraform-provider-cloudflare/issues/1506). The script checks the route ID, pattern and Worker, sets `request_limit_fail_open` if needed and reads it back. A missing confirmation fails the apply. A change to the helper also runs this check. The provider cannot detect a manual change to the flag alone. After a dashboard edit, check **Workers Routes** for **Fail open** on the site route.

**If the quota check fails**, the route may already be serving requests. Stopping the apply does not remove it. Check **Workers Routes** for the affected hostname and hold any pending production approval. If you cannot confirm **Fail open**, [revert the Worker change through the deployment pipeline](../docs/pipeline.md#rolling-back). Check that the route no longer points to the Worker after the rollback reaches that environment.

The public job omits provider diagnostics. If a Workers step fails, check the dashboard and review a fresh plan privately before retrying. If Cloudflare asks for first-time Workers setup, stop and tell the Owner what it needs. Do not enable a paid plan.

For the existing DNS, Access and bootstrap resources, the token also needs Zone / DNS Edit, Zone / Transform Rules Edit, Zone / Config Rules Edit, Zone / Bot Management Edit (or Zone Settings Edit on the free plan), Zone / Zone Read, and Account / Access: Apps and Policies Edit, Account / Access: Organizations, Identity Providers, and Groups Edit, all on `craigdevjohnson.com` and its account.

For Smart Tiered Cache, the `bootstrap` token needs Zone / Zone Settings Edit ([Zone Settings Write in the API](https://developers.cloudflare.com/api/cache/settings/smart-tiered-cache/methods/create/)). If the token already has it for Bot Fight Mode, no change is needed. The Deploy workflow never applies `bootstrap`.

The `zero-trust` root is applied by hand with a token that also has Account / Zero Trust Edit (the API calls it Zero Trust Write), for the locations, policies, certificate, Gateway and device settings and the device profile. Its Access needs, Apps and Policies Edit for the enrollment application and Organizations, Identity Providers, and Groups Read for the identity provider lookup, the token above already covers. The deploy token stays as it is: nothing in the pipeline applies this root.

### Where state lives

Every root keeps its state in the bucket `craigdevjohnson-tofu-state-793680745829` (us-west-2, versioned, encrypted, private), one key per root:

| Root | Key |
|---|---|
| `bootstrap` | `the-lobby/bootstrap/terraform.tfstate` |
| `environments/dev` | `the-lobby/dev/terraform.tfstate` |
| `environments/prod` | `the-lobby/prod/terraform.tfstate` |
| `zero-trust` | `the-lobby/zero-trust/terraform.tfstate` |

Locking uses the backend's own lock file (`<key>.tflock` next to the state); there is no DynamoDB lock table. Each deployer can only write under its own environment's prefix.

#### Private input files

Four files that OpenTofu reads are gitignored, because they hold the origin secrets and the family's addresses: `infra/bootstrap/bootstrap.auto.tfvars`, `infra/zero-trust/zero-trust.auto.tfvars`, and `secrets.auto.tfvars` in `infra/environments/dev` and `infra/environments/prod`. They are kept beside the state, in the same bucket (ADR 0016). Each one's key is `the-lobby/inputs/` followed by its path from the repository root, so the first is `the-lobby/inputs/infra/bootstrap/bootstrap.auto.tfvars`. The two environment files are optional copies of what GitHub holds for the pipeline. The bucket has held all four since 2026-11-17.

```sh
export AWS_PROFILE=workloads-admin
task infra:inputs:pull     # every one of the four the bucket holds, into the checkout
task infra:inputs:push     # every one of the four the checkout holds, into the bucket
task infra:inputs:push -- infra/zero-trust/zero-trust.auto.tfvars   # only the ones named
```

Both print one line per file: its name and what happened to it, with the version id of the object read or written. Neither prints a file's content. `pull` writes each file with mode 600. It names a file the bucket does not hold and goes on, and a bucket that holds none of the four is an error. It does not replace a local file that differs from the bucket's copy: it says so, leaves that file and ends with an error, and `FORCE=1` replaces it. `push` refuses any path but the four.

A pull is a read and needs no approval. A push changes AWS, so Craig approves that push first, like any other write. The natural moment is right after an approved apply, so the bucket holds what was last applied. A cloud thread never opens or prints a pulled file, and deletes the pulled files and any saved plan before it signs out.

Only the administrator manages the private files under `the-lobby/inputs/`. The three pipeline roles cannot read or write that prefix. Keep those files out of the deployers' state prefixes. The [shared Family devices list](#the-family-devices-page) is a separate object that holds only addresses. The bootstrap and environment input files still contain origin secrets.

A full plan of `bootstrap` or `zero-trust` can show the addresses these files hold. A cloud thread keeps them out of its conversation by showing only the resource headers and the totals, the way `.github/scripts/tofu.sh` trims the pipeline's output:

```sh
tofu -chdir=infra/zero-trust plan -input=false -no-color | grep -E '^(Plan:|No changes\.|  # )'
```

#### Moving the existing state (once)

Both roots that exist today were set up differently: `bootstrap` kept a local `terraform.tfstate`, and `dev` used the key `website/dev/terraform.tfstate`. The config now names the new keys, and OpenTofu moves the state when it sees the change:

```sh
cd infra/bootstrap
tofu init -migrate-state        # local file  ->  the-lobby/bootstrap/terraform.tfstate

cd ../environments/dev
tofu init -migrate-state        # website/dev/...  ->  the-lobby/dev/terraform.tfstate
```

Answer `yes` when asked to copy the state. A `tofu plan` straight after should show no change to anything that already exists (`bootstrap` will list the new roles and budget to add). The old `website/dev/terraform.tfstate` object stays in the bucket; delete it once the plan from the new key looks right. `bootstrap/terraform.tfstate` stays on disk and gitignored; keep it until the same check passes there, then delete it. If the bootstrap state is ever lost, the bucket can be taken back with `tofu import aws_s3_bucket.state craigdevjohnson-tofu-state-793680745829`; the roles and budget are cheap to recreate.

### Order

1. `bootstrap`, once:

   ```sh
   cd infra/bootstrap
   cp bootstrap.auto.tfvars.example bootstrap.auto.tfvars   # private inputs; gitignored
   tofu init                       # or `tofu init -migrate-state` if the local state file is still there
   tofu plan
   tofu apply
   ```

   The budget filters on the `project` tag, which must be active as a cost allocation tag in the management account; see [Cost control](#cost-control).

   The apply prints three role ARNs (`pr_planner_role_arn`, `dev_deployer_role_arn`, `prod_deployer_role_arn`). The workflows in `.github/` use them; `docs/pipeline.md` says where they go. On a fresh account, leave `api_gateway_api_ids` empty for this first apply and do not give GitHub the deployer role ARNs yet. The roles then have no API write authority and no collection-level authority to create an API or custom domain. Apply each environment once with the administrator profile as step 3 describes, copy its `tofu output -raw api_id` into `bootstrap.auto.tfvars`, and apply `bootstrap` again before enabling either deployer in GitHub.

   Later changes to this root are applied the same way, from `main`, once their pull request has merged. A checkout without `bootstrap.auto.tfvars` fetches it first with `task infra:inputs:pull`, in place of the `cp`. After an apply that followed a change to the file, `task infra:inputs:push -- infra/bootstrap/bootstrap.auto.tfvars` puts the new one in the bucket, with Craig's go-ahead ([Private input files](#private-input-files)). `bootstrap/wizard.sh` does the plan and the apply on Craig's Mac: it makes a clean copy of `origin/main` in a temporary folder with the checkout's `bootstrap.auto.tfvars`, plans, lists the changes one to a line, and applies only after a `y`:

   ```sh
   git -C ~/Projects/the-lobby fetch -q origin main
   git -C ~/Projects/the-lobby show origin/main:infra/bootstrap/wizard.sh > /tmp/bootstrap-wizard.sh
   bash /tmp/bootstrap-wizard.sh
   ```

   `origin_secrets` holds, per environment, the value Cloudflare adds in the `X-Origin-Secret` header for that environment's hostname. It must equal the `origin_secret` that environment's own root gives its Lambda (`secrets.auto.tfvars` there, `ORIGIN_SECRET_<ENV>` in GitHub), or that site refuses every request. Rotating one means changing it in all three places and applying `bootstrap` and the environment.

   `api_gateway_api_ids` holds each environment's generated HTTP API id. It is not secret, but it lives in the same private input file so replacing an API and changing its deployer's authority are one explicit administrator handoff. For an existing environment, copy the id from the first label of its existing `api_endpoint` output before applying this bootstrap change; later versions expose the same value directly as `api_id`. If an id is absent, the corresponding deployer can update, delete and tag its existing exact custom domain and manage its mappings, but it cannot write any API, route, integration, stage, deployment or API tag. It also cannot create or re-create an API or custom domain because the collection resources needed for creation are not granted.

   #### Replacing or removing an API or its custom domain

   A deployer may delete its environment's HTTP API and its custom domain, but it cannot create either one, and OpenTofu deletes a resource before it creates the replacement. Left to the Deploy workflow, a change that replaces one of them, such as a new hostname, would take the site offline and then fail. So `.github/scripts/tofu.sh` saves each plan before it applies it, and refuses a plan that creates, deletes or replaces the environment's HTTP API or one of its custom domains. The Apply step fails with an error that names the resource, before anything has changed, and so does every later run until an administrator has made the change. The route, the integration, the stage and the mapping under those two are still the workflow's to delete or replace.

   An administrator makes the change, from a computer or a cloud thread with the `workloads-admin` profile, from `main` once the change has merged. Craig approves each plan before it is applied. The order, shown for dev; production takes `prod` and `prod.tfvars`:

   1. Plan and apply the environment by hand, the way step 3 of [Order](#order) does, after `task lambda` has built the zip the plan reads. This is the apply that replaces or removes the API or the domain:

      ```sh
      task lambda
      cd infra/environments/dev
      tofu init
      tofu plan -var-file=dev.tfvars
      tofu apply -var-file=dev.tfvars
      ```

   2. Record the new identity in `bootstrap`, then plan and apply `bootstrap` as above. A replaced API has a new id: put what `tofu output -raw api_id` prints, still in `infra/environments/dev`, in `api_gateway_api_ids` in `bootstrap.auto.tfvars`, and take a removed API's id out of it. After the apply, `task infra:inputs:push -- infra/bootstrap/bootstrap.auto.tfvars` puts the changed file in the bucket, with Craig's go-ahead. A changed hostname is already in `local.environments` (`bootstrap/locals.tf`), from the same pull request. A custom domain replaced under the same hostname changes neither, so `bootstrap` needs no apply. Until `bootstrap` is applied the deployer's grant still names the old API id or hostname, so the workflow cannot change the new one, and a new hostname answers 403, because Cloudflare still adds the origin secret for the old one.

   3. Run the Deploy workflow on `main` again, from its page in GitHub or with the command below. Its plan no longer deletes the API or the domain, so the pipeline deploys as it did before:

      ```sh
      gh workflow run deploy.yml --repo CraigDevJohnson/the-lobby --ref main
      ```

   #### Moving the zone-wide Cloudflare pieces into bootstrap (once)

   Until October 2026 the dev root owned the two zone rulesets, Bot Fight Mode and the One-time PIN provider. The dev root now carries `removed` blocks that drop them from its state without deleting them from Cloudflare, and `bootstrap` takes the same objects over by import. Do this before the first production deploy, in this order:

   1. Merge and let the Deploy workflow apply dev, so dev forgets the four objects (its summary shows them under "removed", nothing destroyed). Delete the `removed` blocks in `environments/dev/main.tf` afterwards.
   2. In `bootstrap`, with `bootstrap.auto.tfvars` filled in and the Cloudflare token set, import the four objects. The ids come from the Cloudflare API: `GET /zones/<zone_id>/rulesets` lists the rulesets with their phases, `GET /accounts/<account_id>/access/identity_providers` the identity providers.

      ```sh
      cd infra/bootstrap
      tofu import cloudflare_ruleset.origin_secret 'zones/<zone_id>/<ruleset_id of phase http_request_late_transform>'
      tofu import cloudflare_ruleset.calendar_links 'zones/<zone_id>/<ruleset_id of phase http_config_settings>'
      tofu import cloudflare_bot_management.zone '<zone_id>'
      tofu import cloudflare_zero_trust_access_identity_provider.otp 'accounts/<account_id>/<identity_provider_id>'
      tofu plan
      ```

      The plan changes nothing but the rulesets: each gains its production rule beside the dev rule it already had, and the names lose the `site-dev-` prefix. Anything else in the plan means an import took the wrong object; stop and read it.
   3. `tofu apply`. From here the two rulesets carry one rule per environment, and the production hostname's origin-secret header exists before the first production deploy needs it. From here, commits from before the move cannot be deployed again, because their dev root would try to create the objects a second time; `docs/pipeline.md` (Rolling back) says what to do instead.

   On a completely fresh account the bucket does not exist yet, so the backend in `bootstrap/versions.tf` has nothing to talk to: comment that block out, `tofu init` and `tofu apply` with local state, put the block back and run `tofu init -migrate-state`. The fresh account also needs the GitHub OIDC provider, which this root looks up rather than creates (see below).

2. GitHub: the repository needs two environments, `dev` and `production`, because each deployer role trusts only the token a job gets when it targets that environment. Setting them up is part of `docs/pipeline.md`.

3. Before planning either environment, [seed the shared Family devices list](#the-family-devices-page). Plan `environments/dev`, and `environments/prod` the same way with `prod.tfvars`. The non-secret settings are committed in `dev.tfvars`; the secrets go in the gitignored `secrets.auto.tfvars`, which OpenTofu loads by itself:

   ```sh
   cd infra/environments/dev
   cp secrets.auto.tfvars.example secrets.auto.tfvars   # fill in; gitignored
   tofu init                       # or `tofu init -migrate-state` for the key change
   tofu plan -var-file=dev.tfvars
   tofu apply -var-file=dev.tfvars
   ```

   `task infra:dev:plan` and `task infra:dev:apply` run the same two commands from the repository root.

4. `zero-trust`, by hand and in two applies, when the family devices are set up; see [The family Gateway configuration](#the-family-gateway-configuration). It does not depend on the environments, but the `/admin` page in each environment consumes its outputs (#42).

### Before the first dev apply

- The old site's `dev` custom domain in API Gateway (us-west-2) has been removed. Custom domain names are unique per region, so the new one cannot be created while it exists.
- The Go server has been built and zipped: `dist/site.zip` containing one binary named `bootstrap` (the Makefile or Taskfile does this). `tofu validate` does not need it; `plan` and `apply` do.
- Zero Trust is set up on the Cloudflare account with a team domain (Cloudflare One, Settings, Custom Pages); that domain is the `access_team_domain` value.
- Two records already in the zone belong to the old dev site and will clash with records this root creates. Take them over rather than let the apply fail:
  - the proxied `dev` CNAME: `tofu import 'module.site.cloudflare_dns_record.site' '<zone_id>/<record_id>'`
  - the DNS-only ACM validation CNAME for `dev.craigdevjohnson.com` (its name starts with `_`): `tofu import 'module.site.cloudflare_dns_record.acm_validation["dev.craigdevjohnson.com"]' '<zone_id>/<record_id>'`

  Record ids come from the Cloudflare API (`GET /zones/<zone_id>/dns_records?name=...`). Alternatively delete both by hand first. Either way, remove them from the old site's state too, or its eventual destroy will delete them.
- Cloudflare allows one zone ruleset per phase and one One-time PIN identity provider per account; `bootstrap` owns them (ADR 0008). If the account already has a One-time PIN provider, import it there. If the zone already has a Request Header Transform ruleset or a Configuration Rules ruleset, read its rules before importing it: `bootstrap`'s `cloudflare_ruleset` declares the whole phase, so once the ruleset is imported the next apply deletes every rule in it that it does not declare, including rules for other hostnames. Carry any rule worth keeping into `bootstrap` (or recreate it elsewhere) first, then import, and read the plan before applying. Without the import, Cloudflare refuses a second ruleset for the phase and the apply fails, leaving the existing rules alone.
- The zone's SSL mode should be Full (strict); API Gateway serves a real certificate for the hostname.

### Before the first production apply

- `bootstrap` has been applied with the production secret in `origin_secrets` (above), so Cloudflare adds the header for the production hostnames. The smoke test's `/healthz` answers 403 until that rule is live.
- GitHub holds the production side (`docs/pipeline.md`): the `production` environment with Craig as required reviewer, its secrets `CLOUDFLARE_API_TOKEN` and `ORIGIN_SECRET_PROD` (the same value as `origin_secrets.prod`), and the variable `AWS_PROD_DEPLOYER_ROLE_ARN` (bootstrap's `prod_deployer_role_arn`). Both environments require the shared list before the first plan. The three profile settings can follow later.
- The Deploy workflow's production job runs on every push to `main` once `environments/prod/main.tf` exists, and waits for approval each time. Create production once with the administrator profile and complete the `api_gateway_api_ids` handoff above before setting `AWS_PROD_DEPLOYER_ROLE_ARN`; the first approved workflow deployment can then update those existing exact API and custom-domain identities.
- Production backends are deployed and their values are in `prod.tfvars` before the Cabinets are expected to work there; until then each Cabinet's page says its backend is unavailable.

### The family Gateway configuration

`zero-trust/` declares the family devices' filtering (ADR 0009, the plan in #40): the `Kids` and `Adults` DNS locations with DNS over HTTPS endpoints, the kids' block, SafeSearch and YouTube Restricted Mode policies and the adults' malware and phishing block, the block page the kids' block policies show, the kids' block on iCloud Private Relay, the `Kids allowed` list with its allow policy and the allow policy that turns itself off after an hour, a five-minute cap on how long a device keeps a DNS answer, device enrollment for the two adults by one-time code, the Gateway root certificate, the Do Not Inspect policies, and the TLS decryption and proxy switches behind `inspect_https`. The addresses and the household's own app ids go in the gitignored `zero-trust.auto.tfvars`; nothing personal is committed. The items of `Kids allowed` and the timed policy's domain, switch and expiry are edited in the dashboard, and a plan leaves them alone (`kids_allows.tf`, #285).

[`owner_mac.tf`](zero-trust/owner_mac.tf) takes over three dashboard objects for [the Owner's Mac](../docs/family-devices.md#the-owners-mac) (#407).

- **Dev TLS Inspection Bypass** is a domain list. Edit its contents only in the dashboard. OpenTofu ignores the entries.
- **Do Not Inspect dev and non-keychain apps** uses that list and limits the exception to macOS. The two existing app exceptions still cover the iPhones and Mac.
- **Craig's Profile** matches `owner_email` so it covers both the Owner's Mac and iPhone. It defaults to a full tunnel and allows mode switching. The private support address and Split Tunnel settings stay in the dashboard. The provider only reads the fallback domains.

Cloudflare saved the profile's email selector as a [regular expression](https://developers.cloudflare.com/ruleset-engine/rules-language/operators/#regular-expression-matching). The existing address selects only the Owner from the enrollment list, so the import keeps that expression. For a tagged address such as `owner+mac@example.test`, other special characters or a pattern that also matches another enrolled address, the profile uses [literal equality](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/configure/device-profiles/#user-email).

`settings.tf` sets `root_certificate_installation_enabled = true` so the agent installs the Gateway root on the Mac. GitHub Actions never applies this root.

#### Before you plan

Sign in for the state bucket and [fetch the private inputs](#private-input-files) if the checkout lacks them. For a new configuration, copy `zero-trust.auto.tfvars.example` to `zero-trust.auto.tfvars` and replace the examples. In either case set `owner_email` to the address the Owner used to enroll both devices. It has no default. The wizard asks for the enrollment list but leaves this address for you to set.

```sh
cd infra/zero-trust
export AWS_PROFILE=workloads-admin && aws sso login
export CLOUDFLARE_API_TOKEN=...   # or the token file above
tofu init
```

**One-time imports for [#455](https://github.com/CraigDevJohnson/the-lobby/issues/455).** OpenTofu 1.13's mock provider rejects `import` blocks. Before the first plan with these declarations, check `tofu state list` and get Craig's approval for each missing import. Run the commands below in `infra/zero-trust`, replacing `<account_id>` privately. Skip objects already in state.

```sh
tofu import -input=false cloudflare_zero_trust_list.dev_tls_inspection_bypass '<account_id>/96eafb9f-2198-4f4b-b593-a8b7712ef150'
tofu import -input=false cloudflare_zero_trust_gateway_policy.do_not_inspect_dev '<account_id>/ba567742-8cc8-428d-af8c-218a6852e67a'
tofu import -input=false cloudflare_zero_trust_device_custom_profile.owner '<account_id>/b69960a2-ae0d-4ed3-9e83-2986a45a4f33'
```

For #455, expect only an in-place change to the policy's `identity` after the imports. Stop if the plan adds or destroys anything, changes the list or device profile, or shows other changes beyond the previous baseline. A plan that creates any of the three means its import is missing.

#### Initial account setup

Before the first apply, take over what the account already has rather than create a second of it; the ids come from the Cloudflare API with the same token:

- A DNS location Gateway made on first use (`GET /accounts/<account_id>/gateway/locations`): rename it `Kids` or `Adults` through the import, or leave it alone, but do not make a second default. `tofu import 'cloudflare_zero_trust_dns_location.location["kids"]' '<account_id>/<location_id>'`.
- The account's Gateway certificate (`GET /accounts/<account_id>/gateway/certificates`; accounts created since 2024-10-17 have one in state `available`, already in use by Gateway): `tofu import cloudflare_zero_trust_gateway_certificate.gateway '<account_id>/<certificate_id>'`. Never generate a second; Cloudflare allows three generations a day and ten available at once. The root leaves the provider's `activate` switch unset: set to true it asks Cloudflare to activate the certificate on every update, which Cloudflare refuses for one in use (code 2118).
- The enrollment application, if the dashboard already made one (`GET /accounts/<account_id>/access/apps`, the entry of type `warp`): `tofu import cloudflare_zero_trust_access_application.enrollment 'accounts/<account_id>/<app_id>'`.
- The account's Gateway settings always exist: `tofu import cloudflare_zero_trust_gateway_settings.account '<account_id>'`. The [device settings](https://github.com/cloudflare/terraform-provider-cloudflare/blob/v5.30.0/docs/resources/zero_trust_device_settings.md#import) also support import by account ID. The first apply enables certificate installation and leaves both proxies off by default.

Run `tofu plan` and read it privately. From the repository root, `task infra:zero-trust:plan` and `task infra:zero-trust:apply` run the plan and apply. With Craig's approval, return changed inputs to the bucket after an apply with `task infra:inputs:push -- infra/zero-trust/zero-trust.auto.tfvars`.

Only `cloudflare_zero_trust_*` resources may appear, which `task infra:zero-trust:scope` also checks on the declarations. The first apply, with `inspect_https` at its default `false`, creates everything else and prints `kids_doh_url`, `adults_doh_url` and `gateway_root_ca_pem`; those go into GitHub, as the secrets `KIDS_DOH_URL` and `ADULTS_DOH_URL` and the variable `GATEWAY_ROOT_CA_PEM`, and into each environment's `secrets.auto.tfvars` for the `/admin` page and the profiles (docs/pipeline.md). The second apply, with `inspect_https = true` in the tfvars, comes only after the adult profile is installed and the certificate trusted on both iPhones (docs/family-devices.md); decryption before that breaks HTTPS on them. `lock_client = true` is a later, optional third.

Every apply and import changes the live Cloudflare account or its state; Craig approves each one first.

`zero-trust/wizard.sh` handles initial setup on Craig's Mac from a checkout of main. Set `owner_email` and import the three Mac objects first. The wizard asks before each remaining import, apply and deploy approval. It checks the plan's scope, runs the first apply, sets the GitHub secrets and variable, and starts a Deploy run for both sites. A rerun leaves objects already in state alone. `wizard.sh inspect` is the second apply and `wizard.sh lock` the optional third. The wizard updates the private enrollment list, `inspect_https` and `lock_client` in their respective steps. If asked, it also updates both environments' `secrets.auto.tfvars`. Return changed inputs to the bucket as for a manual apply.

### The family devices page

The site module reads `the-lobby/config/admin-emails.json` in the [state bucket](#where-state-lives) on every local and workflow plan (ADR 0020). Each hostname keeps its own Access application and audience (ADR 0010). This list controls only `/admin` and its downloads. Manage device enrollment separately with `enrollment_emails` in Zero Trust.

Use Content-Type `application/json` and a nonempty JSON array of plain email strings, for example `["one@example.test", "two+family@example.test"]`. Use plain ASCII mailboxes and a dotted domain with a letter-only final label. Omit display names, spaces and wildcards. Case-only duplicates are rejected. A missing, unreadable, unversioned or invalid object stops the plan. Check the key, permissions, current version, content type and format privately. Never paste the body, state, debug logs or a saved plan into a public log.

#### Roll out in two steps

1. **Enable reads and seed the object.** Merge the bootstrap change first, with the existing readers and both GitHub secrets still in place. Use the [current bootstrap inputs](#private-input-files) from S3. Compare the plan to unchanged main. Expect only three in-place updates to the `no-secret-reads` policies. Stop if the plan would change API Gateway permissions or use `not-configured` for an existing API ID. Apply only with Craig's approval. Compare the two deployed `/admin` policies privately. If they differ, ask Craig which addresses to keep. With approval, upload the agreed list in its current order.
2. **Switch the readers.** Run the new PR's dev Plan and check both environments privately. OpenTofu can show an in-place update on the first plan because the new reader marks the policy sensitive. Verify that all application values match, including the ID, audience and rules. Stop on any unexpected changes. Merge the reader change only after both plans pass. Follow Deploy through dev and the production approval. Verify the Access redirects and profile downloads on both hostnames.

For a local plan, supply the same [profile settings](#profile-settings) as Deploy. Stop if the Lambda would lose either DNS endpoint or the root certificate. A plan can preserve Access and still disable profile downloads.

The following check covers only the Access application. For each environment, run it in the root with `PLAN` set to the private saved plan. It prints only a boolean. Require `true` and a successful exit, then remove the plan.

```sh
set -o pipefail
tofu show -json "$PLAN" | jq -e '
  [.resource_changes[]
   | select(.address == "module.site.cloudflare_zero_trust_access_application.admin[0]")
   | .change] as $app
  | ($app | length) == 1 and ($app[0] |
      (.actions == ["no-op"] or .actions == ["update"]) and
      .before != null and .before == .after)'
```

Keep the old settings for rollback until both deployments succeed and no older runs are queued or waiting for approval. An older revision could otherwise read an empty list and remove the application. With Craig's approval, retire `ADMIN_EMAILS_DEV` and `ADMIN_EMAILS_PROD` and remove the obsolete `admin_emails` lines from the private environment files. [Push just those files](#private-input-files) with approval. Until then a local plan may warn about an undeclared variable. Neither those lines nor `TF_VAR_admin_emails` can override S3.

#### Upload, update or roll back

Keep the JSON in a private file outside the checkout, mode 600. Set `LIST_FILE` to its path. Each write requires Craig's approval. For the first upload, refuse to overwrite an existing object.

```sh
bucket=craigdevjohnson-tofu-state-793680745829
key=the-lobby/config/admin-emails.json
aws s3api put-object --profile workloads-admin --region us-west-2 \
  --bucket "$bucket" --key "$key" --if-none-match '*' \
  --content-type application/json --body "$LIST_FILE" --query VersionId --output text
```

For later edits, record the version ID and ETag of the object you intend to replace. The following command shows only metadata.

```sh
aws s3api head-object --profile workloads-admin --region us-west-2 \
  --bucket "$bucket" --key "$key" --query '[VersionId,ETag,ContentType]'
```

Set `ETAG` to the reviewed ETag, including its quotes. Upload the complete new list with the same [put-object command](https://docs.aws.amazon.com/cli/latest/reference/s3api/put-object.html), replacing `--if-none-match '*'` with `--if-match "$ETAG"`. On a conflict, review the newer version first. Remove the temporary local copy after use.

An upload starts no workflow. Plan both environments and run Deploy from `main`. Production checks the version fingerprint against dev in the same run before applying. If the list changed while waiting for approval, start a fresh Deploy so dev checks the new version first.

To roll back the list, restore the last good S3 version as a new current version with approval. Check the content type, then repeat the deployment. Never delete the object to roll back. To revert the reader code, first restore and verify the old secrets and local assignments. Revert the IAM exception only after both environments have stopped reading the object.

#### Profile settings

The three optional settings still come from GitHub through `TF_VAR_*` in workflows and from `secrets.auto.tfvars` locally.

| Variable | Where it lands | What it is |
|---|---|---|
| `kids_doh_url` | the Lambda's `KIDS_DOH_URL` | The Kids location's DNS over HTTPS endpoint, the Zero Trust root's `kids_doh_url` output; `KIDS_DOH_URL` in GitHub. |
| `adults_doh_url` | the Lambda's `ADULTS_DOH_URL` | The Adults location's endpoint, the root's `adults_doh_url` output; `ADULTS_DOH_URL` in GitHub. |
| `gateway_root_ca_pem` | the Lambda's `GATEWAY_ROOT_CA_PEM` | The Gateway root certificate as PEM, the root's `gateway_root_ca_pem` output; `GATEWAY_ROOT_CA_PEM` in GitHub. |

Empty means not configured yet: the page says so and serves no file with a placeholder in it. The plan refuses an endpoint that is not a Gateway one, anything but exactly one PEM certificate, and a certificate too large for the Lambda environment's 4 KB cap.

### Inviting Members

A Member is invited by their Member record alone (ADR 0013). Access on `/signin` emails a code to any address and only proves who someone is; the site then starts a Sign-in session only for an address with a Member record in that environment's table, and anyone else lands on the welcome page with a notice that the address, shown masked, hasn't been invited. Cloudflare's free plan counts each person who signs in through Access as a seat, up to 50, whether or not they are a Member; removing someone from Zero Trust's users frees theirs ([seat management](https://developers.cloudflare.com/cloudflare-one/team-and-resources/users/seat-management/)). Lobby Admin at `/lobby/admin` adds, changes and removes Members for anyone with the `lobby-admin` grant. A fresh environment has no Members, so after its first apply, and whenever the page can't be used, run the site's Owner command from a computer with an admin profile, naming the environment and the Cabinets the Member may use:

```sh
aws sso login --profile workloads-admin
task member:add ENV=prod MEMBER=someone@example.com TOOLS="soccer minecraft"
```

The task runs the Owner command against that environment's table in us-west-2 with `AWS_PROFILE`, `workloads-admin` unless set; the line above is the same as:

```sh
AWS_PROFILE=workloads-admin AWS_REGION=us-west-2 SESSIONS_TABLE=site-prod-sessions \
  go run ./cmd/site member add someone@example.com soccer minecraft
```

`TOOLS` is the Member's whole list, because `member add` replaces the Cabinets they had; give an existing Member's current Cabinets along with the new one. `minecraft-admin` also gives `minecraft`, and `foundry-admin` also gives `foundry`. `task member:list` shows the Members and their Cabinets, and `task member:remove ENV=prod MEMBER=someone@example.com` drops one, which ends their Sign-in sessions at once. A removal first marks the Member's record, then deletes their calendar and connections, and deletes the record last (#130); it ends their Sign-in sessions after that, even when the rest stopped with an error (#134). If it stops with an error after the mark and before the record is deleted, the Member is still listed but has no access: they can't sign in, and `member:add` for the address is refused. Run the same `task member:remove` again, or press Remove on Lobby Admin again, until it goes through. If only ending their Sign-in sessions failed, the Member is already gone and the sessions left grant nothing. Each environment keeps its own Members: an address invited on dev is not invited on production until it is added there too. `ENV="dev prod"` runs a task on both, one after the other, and `member:list` lists both when `ENV` is left out. The first `lobby-admin` grant on each environment comes from this command; after that, Lobby Admin adds, removes and changes Members in that environment, and won't take away its own user's `lobby-admin`.

Run `member:add` and `member:remove` from a checkout of `main` at or after #128, and against an environment only once the Deploy of #128 has finished there, which for production is after Craig approves it; until then, change that environment's Members on Lobby Admin, which is part of that server and so always matches it. From #128 a newly invited Member's record carries a generation, and a Sign-in session counts only for the generation it began under, so a session left from before a removal stays ended when the address is added again. A Member added by the new command while the environment is still on the older server signs in again once after the Deploy, because the older server started their Sign-in session without the generation. `member:add` from an older checkout writes the record without its generation, which signs a Member who had one out everywhere, and an older `member:remove` deletes the record without ending the Member's Sign-in sessions. The same holds for #130's mark, which only a server and a checkout at or after #130 know. Until the Deploy of #130 has finished in an environment, a removal that failed part-way there still leaves a Member who can sign in, so run it again at once. `member:add` from an older checkout writes over a marked record as if the removal had not begun, which brings the Member back with what was left of their calendar.

Run `member:add` and `member:remove` from a checkout of `main` at or after #128, and against an environment only once the Deploy of #128 has finished there, which for production is after Craig approves it; until then, change that environment's Members on Lobby Admin, which is part of that server and so always matches it. From #128 a newly invited Member's record carries a generation, and a Sign-in session counts only for the generation it began under, so a session left from before a removal stays ended when the address is added again. A Member added by the new command while the environment is still on the older server signs in again once after the Deploy, because the older server started their Sign-in session without the generation. `member:add` from an older checkout writes the record without its generation, which signs a Member who had one out everywhere, and an older `member:remove` deletes the record without ending the Member's Sign-in sessions.

Adding a Member on Lobby Admin also emails them their invite (ADR 0014): how to sign in at that environment's own address, their Cabinets, each Minecraft world's address with the `minecraft` grant (or a link to the Launcher when the worlds can't be read), and how to join Foundry with the `foundry` grant. The page still shows the line to copy, and says when the email didn't send; the Member is added either way. **Email invite**, beside **Copy invite** there and in the row of a Member who is signed in on no device, sends the email again with the Cabinets they hold then. The Owner command and later changes to a Member's Cabinets send nothing. The email goes from `The Lobby <lobby@craigdevjohnson.com>` through Fastmail's SMTP server, signed in as Craig's Fastmail account with an app password limited to SMTP, never his account password. `infra/fastmail/wizard.sh` walks through it: it opens Fastmail's settings to make the app password, sends one test email to `lobby@craigdevjohnson.com` with it, and stores the Fastmail username and the app password as SecureStrings under `/the-lobby/dev/smtp/` and `/the-lobby/prod/smtp/`, which each site role may read. By hand, for one environment:

```sh
aws sso login --profile workloads-admin
aws ssm put-parameter --profile workloads-admin --region us-west-2 --type SecureString \
  --name /the-lobby/prod/smtp/username --value '<Fastmail username>'
read -rs SMTP_PASSWORD   # paste the app password; it isn't shown or kept in your shell history
aws ssm put-parameter --profile workloads-admin --region us-west-2 --type SecureString \
  --name /the-lobby/prod/smtp/password --value "$SMTP_PASSWORD"
unset SMTP_PASSWORD
```

Do the same with `dev` in place of `prod`; add `--overwrite` to replace a value. The site reads them the first time it sends an email after it starts, and keeps them, so a changed password takes effect at the next deploy or cold start. The daily updates' emails, about a moved game (ADR 0017) and about an update that stopped (ADR 0022), use the same sender and login. Until both exist, each add says the email didn't send, and the log says the invite stopped at `settings`; a moved game still moves, a refused connection's update still stops, and their emails stop there too.

A cloud thread cannot send the wizard's test email, because it cannot reach port 465, and it is not given the app password. Craig can type the username and the password into Parameter Store in the AWS console instead, from a phone or any browser.

## Wish Lists buyer key

Alongside `google/` and `smtp/`, the site role can read `/the-lobby/<env>/wish/` with `ssm:GetParameters`. Lambda receives that path in `WISH_PARAMETERS`. Craig creates `/the-lobby/<env>/wish/buyer-key` by hand as a SecureString containing 32 random bytes in standard base64. Use a different key in each environment. Never overwrite, delete or copy it. `WISH_BUYER_KEY` supplies the same format directly for local tests only.

Follow [#469](https://github.com/CraigDevJohnson/the-lobby/issues/469) for approvals and deployment order. After the dev deploy, `task wish:rekey:check ENV=dev` prints counts without writing and exits 1 if work remains. With Craig's approval, run `task wish:rekey ENV=dev` and repeat the check. Expect exit 0 and no units or holds to move. Unknown keys include guests and removed Members. Repeat with `ENV=prod` after production approval, deployment and smoke tests.

## Connecting a Cabinet backend

Each Cabinet's backend is its own Lambda in its own repository, and the site calls it at the backend's Function URL with requests signed by the site's own role, the only caller AWS lets through (ADR 0006). The module takes three settings per Cabinet, named after the environment variables the Go server reads:

| Variable | Where it lands | What it is |
|---|---|---|
| `soccer_backend_url` | the Lambda's `SOCCER_BACKEND_URL` | The Function URL of the soccer repo's Lambda, from that repo's OpenTofu output. |
| `soccer_backend_function_arn` | the site role's `lambda:InvokeFunctionUrl` grant, and `lambda:InvokeFunction` limited to calls through the URL | The Lambda behind that URL, `soccer-<environment>-server`. |
| `soccer_backend_signing` | the Lambda's `SOCCER_BACKEND_SIGNING` | Only to override signing: `lambda` always signs, `off` never does. Normally empty. |

The Minecraft Launcher's backend takes the same three with `minecraft_`: the minecraft repo's `<prefix>-<environment>-launcher`, whose address is that repo's `launcher_url` output.

Foundry's backend takes the same three with `foundry_`: the foundry repo's `foundry-<environment>-controller`, whose address and ARN are that repo's `controller_urls` and `controller_function_arns` outputs, keyed by environment.

Empty means unset: the Lambda gets no `*_BACKEND_URL`, the site role gets no grant, and the Cabinet's page says its backend is unavailable. A URL and its ARN are set together. The ARN must name a function in this account and region called `*-<environment>-*`, which is all the site permissions boundary lets the role call, and be the function itself or an alias, never a numbered version, because a Function URL belongs to one of those; and the URL must be a Function URL's root in this region (`https://<id>.lambda-url.<region>.on.aws/`, with no path, query or fragment), the only region the server signs for. OpenTofu refuses anything else at plan time rather than letting the deployed site get `AccessDenied` or `403` from a URL it signed for the wrong region.

The values go in `dev.tfvars` or `prod.tfvars`, committed. They are not secret: a Function URL with `AWS_IAM` auth answers 403 to anyone but the site's role. They belong in the file because the Deploy workflow applies it on every push to `main`, so a value set only on a computer would be undone by the next deploy. The backend's side is its own repository's job: a Function URL with `AWS_IAM` auth and a resource policy naming `site-<environment>-server`.

Calendar apps fetch Session links at `/soccer/link/<token>.ics` with their own headers rather than a browser's, so `bootstrap` turns Browser Integrity Check off on that path of every hostname with a Cloudflare configuration rule (ADR 0005).

### Campaign names

| Variable | Where it lands | What it is |
|---|---|---|
| `foundry_campaigns` | the Lambda's `FOUNDRY_CAMPAIGNS` | Optional [JSON map of world IDs to campaign names](../docs/foundry-backend.md#campaign-names). Both environments use the same GitHub secret. |

Keep this map out of committed inputs. For a local plan, use the environment’s ignored `secrets.auto.tfvars`. An empty value omits the setting. Keep the map small enough to fit with the other settings in [Lambda's 4 KB environment](https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars.html).

## The daily calendar updates

The EventBridge rule `site-<environment>-icloud-daily` runs at 16:00 UTC. It invokes the site's `live` Lambda alias twice with distinct inputs, `{"task":"icloud-daily"}` and `{"task":"google-daily"}`. Each provider gets a separate deadline for following Teams, copying upcoming games and emailing Members about moves and stopped updates. The existing permission on the alias covers both targets of this rule (ADR 0018).

Dev and production each have the rule. A Member connected on both, with the daily update on in both, gets two runs a day, and two emails when a game moves, so keep it off on dev except while proving a change.

`icloud/wizard.sh` proves the daily update on dev with a real Apple Account, on Craig's Mac. It walks through the set-up on dev, starts a run on the dev Lambda instead of waiting for the morning, reads the run's counts from its log, and asks what the calendar shows: that a game already there isn't added twice, that new games arrive at the right Boise time with their reminder, and that a game deleted afterwards stays deleted. It doesn't cover a moved game or its email yet (ADR 0017). It changes nothing in AWS.

```sh
git -C ~/Projects/the-lobby fetch -q origin main
git -C ~/Projects/the-lobby show origin/main:infra/icloud/wizard.sh > /tmp/icloud-daily-wizard.sh
bash /tmp/icloud-daily-wizard.sh
```

## What GitHub Actions may do

`bootstrap/github_actions.tf` defines three roles. GitHub signs a short-lived token for each workflow run; AWS trusts it through the account's GitHub OpenID Connect provider (`token.actions.githubusercontent.com`) and hands out temporary credentials for one role. No AWS key is stored in GitHub. The provider belongs to another repository's stack; this root only looks it up, because IAM allows one per URL. If that stack ever removes it, `bootstrap` fails at plan time and every role stops working.

Each role trusts exactly one token subject, with an exact match (no wildcards), and a session lasts at most an hour.

| Role | Trusts a token from | May |
|---|---|---|
| `the-lobby-pr-planner` | any pull request in `CraigDevJohnson/the-lobby` | Read what a plan needs (the AWS `ReadOnlyAccess` policy, less the denies below) and read dev state plus the shared Family devices list. Write nothing; plans run with `-lock=false`, so it never touches a lock file. |
| `the-lobby-dev-deployer` | a job that targets the GitHub environment `dev` | Everything the planner may, plus write `the-lobby/dev/*` state; create, change and delete the `site-dev-*` Lambda, log groups, DynamoDB table and IAM role, the hostname's certificate, the `site-dev-*` EventBridge rules and their targets (the daily iCloud update, #103), the `site-dev-*` CloudWatch alarms, which may notify only the account's alerts topic, and the metric filters on the Lambda's log group (#260); change or delete the recorded dev API and exact custom domain; manage their children and tags; and manage the CloudWatch Logs delivery that carries the API's access log. |
| `the-lobby-prod-deployer` | a job that targets the GitHub environment `production` | The same, for `site-prod-*` and `the-lobby/prod/*`. |

Both deployers are built from one map (`locals.environments`), so a permission added for one is added for both. API Gateway's ARNs carry generated ids rather than names. Each deployer's write allow therefore names only the API id recorded for that environment, every child below that API (integrations, routes, stages and deployments), its exact custom domain and mappings, and tag endpoints embedding those same exact API-tree or domain ARNs. It grants no collection-level API or custom-domain creation. A deployer can therefore delete its own API or custom domain and cannot put one back, so the Deploy workflow refuses a plan that deletes or replaces either, and an administrator makes that change ([Replacing or removing an API or its custom domain](#replacing-or-removing-an-api-or-its-custom-domain)). The dev deployer also has an explicit deny on production's exact API tree, domain tree and tag identities, which wins if another allow is broadened later. This boundary does not depend on resource tags, parent-tag inheritance or `apigateway:Resource/ApiName`; changing or removing a production tag cannot remove it. An automatic dev deploy therefore cannot change production request routing, its tags or its domain before approval. CloudWatch Logs delivery is the other exceptional syntax: turning on an API stage's access logging has API Gateway create a log delivery through account-level APIs that take no resource ARN (`logs:CreateLogDelivery` and the rest of the set AWS documents, including `logs:PutResourcePolicy`), so those are granted on `*`, limited to us-west-2 by an `aws:RequestedRegion` condition. The most that reaches is the account's CloudWatch Logs resource policies in that region, which can only let AWS services write log events. The IAM role it creates can only be handed to Lambda (`iam:PassRole` with `iam:PassedToService = lambda.amazonaws.com`).

`ReadOnlyAccess` stays so that a provider upgrade that adds a read call does not break a plan, but it also reads data: every S3 object, every SecureString (the account's `aws/ssm` key decrypts for anyone reading through SSM), every DynamoDB item, every Lambda's environment variables and every CloudWatch log event. So each of the three roles also carries the inline policy `no-secret-reads`, which denies:

- SecureString and Secrets Manager values, DynamoDB item reads, the account-wide Lambda function list and CloudWatch Logs data, query, live-tail and unmask operations, on everything; CloudWatch Logs metadata reads stay available for OpenTofu's refresh;
- `kms:Decrypt` everywhere except through Lambda, which decrypts a function's environment variables with the caller's own permission. An outright deny would hide them from the role's own environment too: OpenTofu would read the function's environment as empty, keep no variables in state, and send them all again on every apply;
- object reads outside its own state prefix and the exact key `the-lobby/config/admin-emails.json` in the state bucket. Other roots' state and every file under `the-lobby/inputs/` stay private. On the shared list, the policy denies everything except `s3:GetObject`, `s3:GetObjectVersion` and `s3:GetObjectTagging`, which `ReadOnlyAccess` supplies. Keep every version and its tags free of other data.
- the settings (and with them the environment variables) of any Lambda function not named `*-<environment>-*`.

The planner counts as dev, since pull requests only ever plan dev. With the planner role, a pull request's job therefore cannot read production's origin secret, its SecureStrings or its table from AWS. The deny covers AWS only. Each origin secret is also a header value in the Cloudflare zone's ruleset (`bootstrap`), which any Cloudflare token that can read Transform Rules can show, so what a job can read there depends on the token it is given. The planner role is still for this repository's own pull requests only; the workflows must never request a token for a pull request from someone else's copy of the repo (`docs/pipeline.md`).

## Cost control

`bootstrap/budget.tf` creates the budget `the-lobby-monthly`: $5 a month on everything tagged `project = the-lobby`, which every root that makes AWS resources sets through `default_tags`. It emails `budget_email` twice: when the month's spend passes $5, and when the forecast for the month does.

A budget can only filter on a tag that is active as a *cost allocation tag*, and only the organization's management account can activate one. `project` has been active since 2026-09-29. The `Site` tag, which the site's resources also carry, is not active, so a filter on it matches no cost.

The Cabinet backends stay out of this budget, because none of them carries `project = the-lobby`. The soccer backend, for example, carries `project = soccer`.

Budgets and Cost Explorer are global services; the AWS provider sends their calls to us-east-1 by itself, so the root keeps its single us-west-2 provider.

The other cost brake is `reserved_concurrent_executions` in [the site module](modules/site/variables.tf) (ADR 0002). Dev and production each default to ten concurrent executions at 256 MB on arm64. With all slots busy all month, the estimated Lambda compute cost per environment rises from about $43 to about $86 (#432). The $5 alert stays in place.

## What the module does not do yet

- Google as an Access identity provider: a commented placeholder in `modules/site/cloudflare.tf`.
- GitHub Actions workflows: in `.github/`, described in `docs/pipeline.md`. The roles they assume are in `bootstrap`.

## Tests

```sh
cd infra/modules/site
tofu init -backend=false
tofu test

cd ../../bootstrap
tofu init -backend=false
tofu test

cd ../zero-trust
tofu init -backend=false
tofu test
```

The tests mock the providers and run without credentials. The Zero Trust tests check the following behavior.

- Both locations accept DNS over HTTPS only and set the fields provider 5.x needs. Each DNS policy targets a location. Answers expire within 300 seconds.
- Only the kids' block policies show a block page with a reason. The Private Relay block covers Apple's two names without showing the page. It runs before the kids' allows, which precede the remaining kids' policies. The timed allow starts off with a 60-minute duration.
- Enrollment admits the adults by one-time code. The Gateway certificate stays selected, the agent installs it and `inspect_https` controls decryption and both proxies.
- The two app exceptions have no device condition. The named app exception exists only when apps are named. The development policy skips inspection only on macOS and references the private domain list without declaring any entries.
- The Owner's profile matches only `owner_email`, including a tagged address or one that overlaps another adult's address. It defaults to the full tunnel and allows mode switching. Invalid email addresses fail validation.

`task infra:zero-trust:scope` restricts the root to Cloudflare Zero Trust types.

The bootstrap tests check that each role trusts exactly its own GitHub subject, that the planner's own policy holds no write action and reads only dev's state, that each role's inline policies fit the quota and allow only the three required reads on the shared list outside its state, that each deployer's API Gateway writes name its exact API, domain and tag identities, that the dev deployer has an exact production deny, that each deployer names only its own environment's other resources and state, its EventBridge rules, alarms and metric filters included, and that the budget is $5 on the `project` tag. These assertions inspect generated policy JSON; the mocked provider does not simulate AWS authorization or API Gateway service behavior.

`task infra:check` runs all of these. It also runs `infra/inputs_test.sh`, which runs `infra/inputs.sh` against a stand-in for the `aws` command and checks that a pull writes mode 600, prints no file's content and leaves a local file that differs alone without `FORCE=1`, that a push refuses a path outside the four, and that an `aws` call that fails is an error and is not taken for a missing file ([Private input files](#private-input-files)). And it runs `.github/scripts/tofu_test.sh`, which runs the pipeline's `.github/scripts/tofu.sh` against a stand-in for the `tofu` command and checks that a plan is neither saved nor applied, that an apply applies exactly the plan it saved, that it refuses a plan that deletes or replaces the API or the custom domain and still applies one that deletes what sits under them, that a saved plan it cannot read is not applied, that production refuses a different or missing Family devices list revision, and that no private plan details are printed ([Replacing or removing an API or its custom domain](#replacing-or-removing-an-api-or-its-custom-domain)). The same file runs the deploy's `.github/scripts/smoke.sh` against a stand-in for `curl` and checks that each broken answer fails it and that it never prints the API's address.
