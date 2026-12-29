# Pipeline

How a change gets from a pull request to `craigdevjohnson.com`. Everything runs in GitHub Actions from the workflow files in `.github/workflows/`; the rules come from the baseline's "How it is run". Terms are defined in [CONTEXT.md](../CONTEXT.md).

## On a pull request

**Tests, always.** The `CI` workflow runs on every pull request, whoever opened it, and again on every push to `main`. It has no secrets, no cloud role, and a read-only token, so it cannot touch an account:

- Go: the tests with the race detector, `go vet`, and a check that every file is formatted with `gofmt`. One of the tests, `internal/app/crosssite_test.go`, sends every `POST`, `PUT`, `PATCH` and `DELETE` route a request from another site and fails unless the route refuses it or is on the test's short list of exceptions.
- Store: `task store:check` makes the same 9,000 calls on the memory store, which the Go tests use, and on the DynamoDB code, against a local stand-in for the table. It fails if an answer differs or if `store.Store` has a method it does not know. It also checks grant changes while the writer or a Foundry Admin saves or publishes a recap. A draft save must let the grant change finish. If the publisher changes in the meantime, the store must check who can still withdraw the card. Add a new method's calls to `.agents/skills/verify-lobby/scripts/storecheck/main.go`.
- Infrastructure: OpenTofu formatting, validation of every root, and the site module's tests, which mock both providers.

`task ci` runs the same checks on a computer, with no credentials.

**Go patch.** The `Security` workflow runs `task go:patch` on pull requests, pushes to `main`, every Monday and on request. It compares the `go` line in `go.mod` with [Go’s stable releases](https://go.dev/dl/?mode=json). It fails if the latest stable patch on that line is newer than the pin. A newer line alone, such as Go 1.28 when the site uses Go 1.27, does not trigger an update.

Dependabot leaves the `go` line to the Owner. When a newer patch is available, run the `go mod edit` command from the check, then `task go:patch` and `task ci`. If the feed is unavailable, retry later. If it no longer lists the selected line, check [Go’s release policy](https://go.dev/doc/devel/release) before choosing a supported line.

**Go vulnerabilities.** The `Security` workflow runs `task vuln` at the same times. It scans the site with [govulncheck](https://pkg.go.dev/golang.org/x/vuln/cmd/govulncheck), using the Go version in `go.mod`. It fails if the site's code can reach a known vulnerability, and it names each `GO-` ID and the version that fixes it. For a finding in the standard library, raise the `go` line. For a finding in a module, update that module. A vulnerable function that the code never calls does not fail the check. A pull request cannot merge while this check fails.

**A plan, for Craig's own branches only.** The `Plan` workflow checks that the repository secret `CLOUDFLARE_API_TOKEN_READ_ONLY` is present before the build or AWS sign-in. A missing secret fails the job. When present, the workflow builds the Lambda zip from the pull request's code, signs in to AWS as the read-only planner role, and runs `tofu plan` for dev. Production is never planned from a pull request: its origin secret and Cloudflare token exist only in the `production` environment, which only the approved deploy job can reach. It changes nothing. The result is a short summary on the run's page: which resources would be created, changed or destroyed, and the totals. The full plan is kept out of the log on purpose: the repository is public, so its logs are public, and the full plan would show the family devices page's addresses.

## On main

A push to `main` (normally a merged pull request) starts the `Deploy` workflow:

1. **Build**, once. After the tests, `task lambda` makes `dist/site.zip`. The job lists every file under `internal/web/dist/assets`, including fonts, in `dist/assets.txt`. It saves both files in one workflow artifact named after the commit.
2. **dev**, with no approval. The job downloads the zip and asset list, assumes the dev deployer role and runs `tofu apply` for `infra/environments/dev`. The smoke test expects `200 ok` at `/healthz` and `403` at the raw API Gateway address. It requires a Family devices audience and checks that `/admin` and a profile download both redirect to Access. It checks that `/` and `/vip` without a Sign-in session cookie each answer `303` with `Cache-Control: no-store` to `/lobby`, then loads the Landing page at `/lobby` and the `/assets/index-*.js` script it names, which must be cacheable for good. Last, it asks for a malformed calendar link as Google Calendar would and expects the site's own `404`. A Cloudflare challenge there would stop every subscribed calendar and leave nothing in the site's log. The smoke test's log names only the site's own hostname. Once the test passes, the job warms Cloudflare's cache.
3. **production**, after approval. The job runs only if dev succeeded and `infra/environments/prod` exists. Once Craig approves, it deploys the same zip with the production role and secret. After the smoke test passes at `craigdevjohnson.com`, the job warms the cache there with the same asset list.

**Cache warm-up.** [warm-assets.sh](../.github/scripts/warm-assets.sh) requests the build's `/assets/` files through Cloudflare one at a time. That uses at most one Lambda slot. Each path appears twice in the log, first without `Origin`, then with `Origin: https://<hostname>`. Cloudflare caches these copies separately.

In a local `verify-lobby` run on the Landing page (then `/`) and `/privacy`, Chrome and WebKit both sent the page's origin for scripts and the stylesheet. Chrome also sent it for both fonts. WebKit omitted it for both fonts.

Each request logs the HTTP status and `cf-cache-status` when available. A `200` with `MISS` is normal for a new file. Any status other than `200` produces a `::warning::`. The script uses `000` when the transfer fails. Cloudflare may have to fetch that file on the next visit. The warm-up allows 20 seconds per request and three minutes in all. A failed warm-up never fails the deploy.

A push that changes only `CHANGELOG.md` starts no deploy: nothing in it reaches the site, so there is nothing to build or approve.

One build, deployed in order: what reaches production is byte for byte what ran on dev. Two deploys of the same environment never overlap; a second run waits for the first to finish and is never cancelled part-way through an apply.

Each deploy job saves its plan and applies exactly that plan. It refuses a plan that would delete or replace the environment's HTTP API or its custom domain, which a changed hostname does: a deployer role may delete those two but cannot create them, so the apply would take the site offline and then fail. The job fails before anything changes, with an error that names the resource, and an administrator makes that change by hand (`infra/README.md`, Replacing or removing an API or its custom domain). The saved plan stays on the runner, is never printed or uploaded, and is deleted when the step ends.

The dev job passes the SHA-256 fingerprint of the S3 list's version ID to production after a successful apply. Production compares the fingerprint in its own saved plan with the dev result from the same run. A missing or different fingerprint stops the job before apply. Start a new Deploy from `main` to test the latest list on dev first.

## What GitHub holds

No AWS keys. Each job signs in to AWS with a short-lived token that GitHub issues for that one run (OIDC), and each AWS role only trusts one kind of job.

| Name | Kind | What it is | Read by |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | environment secret, in `dev` and `production` | The Cloudflare token that may change things (see below) | Deploy dev, Deploy production |
| `CLOUDFLARE_API_TOKEN_READ_ONLY` | secret | A second Cloudflare token with read permissions only | Plan |
| `ORIGIN_SECRET_DEV` | secret | The secret header value Cloudflare adds and the dev site checks | Plan, Deploy dev |
| `ORIGIN_SECRET_PROD` | environment secret, in `production` | The same for production | Deploy production |
| `FOUNDRY_CAMPAIGNS` | secret | Optional [world ID to campaign name map](foundry-backend.md#campaign-names). Both controllers watch the same host, so dev and production share it. | Plan, Deploy dev, Deploy production |
| `KIDS_DOH_URL` | secret | The Kids Gateway location's DNS over HTTPS endpoint, from the Zero Trust root's `kids_doh_url` output (`infra/zero-trust`); shared by both environments | Plan, Deploy dev, Deploy production |
| `ADULTS_DOH_URL` | secret | The Adults location's endpoint, the root's `adults_doh_url` output | Plan, Deploy dev, Deploy production |
| `GATEWAY_ROOT_CA_PEM` | variable | The Gateway root certificate as PEM, the root's `gateway_root_ca_pem` output | Plan, Deploy dev, Deploy production |
| `AWS_PR_PLANNER_ROLE_ARN` | variable | The read-only role; trusts pull requests from this repository only | Plan |
| `AWS_DEV_DEPLOYER_ROLE_ARN` | variable | The role that may change dev; trusts jobs in the `dev` environment only | Deploy dev |
| `AWS_PROD_DEPLOYER_ROLE_ARN` | variable | The role that may change production; trusts jobs in the `production` environment only | Deploy production |

Keep both DNS over HTTPS endpoints in secrets. Anyone who knows an endpoint can resolve through that Gateway location and write into its log. GitHub logs step environments publicly and masks only secret values. The Gateway root certificate is public. These three profile settings serve both environments.

Plan and each Deploy job read the [shared Family devices access list](../infra/README.md#the-family-devices-page) directly from S3 through OpenTofu (ADR 0020). The list never passes through the job environment. The pipeline withholds raw plan, show and apply diagnostics from public logs because providers can quote private data. If a job fails, check its summary and the last resource operation. An apply can fail after changing resources. Inspect the current state with a fresh private plan before retrying. Never upload a saved plan.

Each origin secret lives in three places that must agree: GitHub (`ORIGIN_SECRET_<ENV>`, for the deploy that gives it to the Lambda), the environment's `secrets.auto.tfvars` where one is kept, and `infra/bootstrap`'s `origin_secrets`, from which Cloudflare's header rule gets it (ADR 0008). The last two sit in private input files, `secrets.auto.tfvars` and `bootstrap.auto.tfvars`, which `task infra:inputs:pull` and `task infra:inputs:push` carry between a checkout and the state bucket (ADR 0016, `infra/README.md`). Rotating one means all three, then a `bootstrap` apply and a deploy, and a push of the files that changed.

The `CI` workflow reads none of these. `Plan` reads the read-only token, the dev origin secret and the planner role. Each deploy job reads its own environment's origin secret, token and role. All three jobs also read the profile settings and the optional Foundry campaign map.

The two GitHub environments: `dev` has no reviewers; `production` requires Craig's approval. Only `main` may use `dev` (its deployment branches and tags rule). Without that rule, a branch pushed to this repository could add its own job that names `environment: dev` and get the dev deployer role and `CLOUDFLARE_API_TOKEN` without a merge, and that token can read production's origin secret from the zone's Transform Rule (see below). Both are under Settings, Environments; check the rule with the two commands below. The first prints `null` when any branch or tag may use `dev`; it shows only whether a list is in force, so the second prints the list, which should be exactly `branch main`.

```sh
gh api repos/CraigDevJohnson/the-lobby/environments/dev --jq '.deployment_branch_policy'
gh api repos/CraigDevJohnson/the-lobby/environments/dev/deployment-branch-policies --jq '.branch_policies[] | "\(.type) \(.name)"'
```

The AWS roles and their trust in GitHub are created in OpenTofu; see `infra/README.md`.

## Keeping forks away from the accounts

Anyone can open a pull request from their own copy of the repository. For such a pull request:

- `CI` runs as normal. It never had access to anything.
- `Plan` is skipped. Its job runs only when the pull request's branch lives in this repository (`github.event.pull_request.head.repo.full_name == github.repository`). GitHub also withholds secrets and the OIDC token from fork pull requests, so even without the guard the job would have nothing to sign in with. The planner role's trust names this repository, which keeps every other repository out as well.
- `Deploy` does not run on pull requests at all, only on `main` and by hand.

Dependabot's own pull requests are treated like forks for the plan: GitHub runs them without the repository secrets, so the plan is skipped rather than failing.

## Approving production

When a `Deploy` run reaches the production job, it pauses. GitHub emails Craig and shows a "Review deployments" button at the top of the run. Approve, and the job continues; reject, and the run ends with dev deployed and production untouched. The approval rule is the `production` environment's required-reviewers setting; nobody else can approve.

## Rolling back

For a list change, [restore a previous S3 version and redeploy](../infra/README.md#the-family-devices-page). Before reverting to code that uses the old secrets, follow the same guide to avoid removing the Access applications.

Revert. `git revert` the commit on `main` and push. The pipeline builds the reverted code, deploys dev, and waits for approval for production, like any other change. This leaves a record and keeps `main` in step with what is deployed.

There is no deploying an older commit by hand. Run workflow takes a branch or tag, and the `dev` environment takes only `main`: allowing a tag would let anyone who can push a branch put that tag on unmerged code and deploy it with the dev role and the Cloudflare token. "Run workflow" on `main` still deploys `main` again.

A revert rolls back the infrastructure too, since each commit carries its own OpenTofu. For a code-only problem that is harmless. If the bad change added resources, the revert removes them, which is usually what is wanted, but read the plan summary on the run before approving production.

## Restore the table

A revert cannot recover lost data. The live site keeps its original table. Never point it at the restored table.

1. Use the Owner's `workloads-admin` profile in `us-west-2`. Run `aws dynamodb describe-continuous-backups --table-name <table>` for `site-dev-sessions` or `site-prod-sessions`. Choose a UTC second before the loss within the reported window of up to 35 days.
2. With the Owner's approval, run [`aws dynamodb restore-table-to-point-in-time`](https://docs.aws.amazon.com/cli/latest/reference/dynamodb/restore-table-to-point-in-time.html) with `--source-table-name <table>`, `--restore-date-time YYYY-MM-DDThh:mm:ssZ` and a new `--target-table-name`. Wait for the side table to become `ACTIVE`.
3. Compare only the named items in both tables. Keep keys and values private. For a deleted wish list, use `wish#managed#<id>` or `wish#personal#<generation>#<normalized-email>`. Omit `share_token`, `share_notes` and `share_list_notes` from the copy. Never restore Sign-in sessions, credentials, revoked links or a group's recap (`recap#main`).
4. Get the Owner's approval for the exact items. Copy missing items back with conditional `Put` actions in `TransactWriteItems`. Require `attribute_not_exists(id)` to protect newer edits and purchase marks. For a personal list, add a `ConditionCheck` to the same transaction. The live `member#<normalized-email>` must exist with the same generation and no `removing` flag. Stop if any condition fails.
5. Read back the live items. For a wish list, verify the wishes, purchase marks and sharing in Wish Lists. A restored managed list has no editors until the Owner chooses them again. With the Owner's approval, delete only the side table.

## When an alarm emails you

Production has four CloudWatch alarms (`infra/modules/site/alarms.tf`), and dev has none. Each one emails the Owner through the account's `alerts` topic, once when it fires and once when it clears. An alarm that stays on sends nothing more.

The evidence is in the log group `/aws/lambda/site-prod-server`, which keeps 30 days. Open it in CloudWatch Logs Insights and run the query from the alarm's section.

### Site faults

`site-prod-faults` means that the site answered 3 or more requests with a 5xx within 15 minutes.

```
fields @timestamp, method, path, status, rid | filter msg = "request" and status >= 500 | sort @timestamp desc
```

- `path` says which part of the site failed. The warnings and errors logged near that time say why.
- Faults on the paths of one Cabinet usually mean that its backend, the league or a calendar provider is not answering. The backend may have its own alarm.
- Faults across the site right after a deploy usually mean a bad change. [Roll it back](#rolling-back).

The alarm clears when 15 minutes pass with fewer than 3 faults.

### Lambda errors

`site-prod-lambda-errors` means that the site's Lambda crashed, ran past its 30 seconds or could not start. Such a request writes no request line, so the query for site faults does not show it.

```
fields @timestamp, @message | filter @message like /Task timed out|panic|Runtime|"msg":"start"/ | sort @timestamp desc
```

A line with `"msg":"start"` says which setting stopped the site from starting. If the errors began with a deploy, [roll it back](#rolling-back). The alarm clears after 5 minutes without an error.

### Lambda throttles

`site-prod-lambda-throttles` means that AWS refused to run the site's Lambda because all ten reserved executions were in use. The cap is `reserved_concurrent_executions` in `infra/modules/site/variables.tf`, a cost brake (ADR 0002).

For a refused page, the [Worker](adr/0025-busy-page-at-cloudflare.md) shows **The Lobby is busy** with **Try again**, or **Continue signing in** on `/signin`. The status stays 503. Nothing retries automatically. If Cloudflare bypasses the Worker or the gateway sends a different error, the person sees the original response.

A refused request never reaches the site's log. Look for a 5xx in API Gateway's log group, `/aws/apigateway/site-prod-http`, and compare the times with the request lines in the site's log. Cloudflare's record of requests names them too, for someone who cannot read the logs: a refused request has an origin status of 503, and the requests of the same second show the burst it was part of.

Check what was using the slots when the request arrived.

- Several people opening pages together. A page asks for at most five files at once and sends at most four API reads at once. Uncached files and API reads share the ten slots, and Firefox can have six requests in flight when they overlap (ADR 0003).
- An old tab that still sends a burst of reads, as Minecraft Admin did before #368. Look for the same group of reads every time the tab comes back into view, with no recent page request. Reloading the tab picks up the current scripts.
- A slow Cabinet backend or a scheduled calendar update that still holds a slot when another burst arrives.
- A stranger's scan for files such as `/.env`. The requests come by the hundred in a minute and most answer 404. The cap is doing its work, and nothing needs repair.

The alarm clears after 5 minutes without a throttle. If normal use keeps setting it off, raise the cap.

### Daily runs

`site-prod-daily-runs` means that none of the last 25 hours held both a healthy Google run and a healthy iCloud run. Both start at 16:00 UTC, so after a bad run the email comes at about 18:00 UTC. It can come some hours later if the site was so quiet that some hours have no log lines.

```
fields @timestamp, msg, healthy, stopped, failed, email_failed, skipped, switched_off, members | filter msg in ["soccer: daily Google update", "soccer: daily iCloud update"] | sort @timestamp desc
```

Each run ends with one of these lines, so a day has two. `healthy` is true when `stopped` is empty and both `failed` and `email_failed` are 0.

| What you see | What it means | What usually clears it |
|---|---|---|
| No line for a provider | The run did not start, did not finish, or has no settings. A line that says the update "isn't set up here" means no settings. | Check the rule `site-prod-icloud-daily`, the Lambda errors alarm, and the provider's SecureStrings. |
| `stopped` has text | The soccer backend did not answer, refused the site's signature, redirected a request or returned 503 for two Members in a row. The run also stops for a table outage, a provider's limit, lack of time or Google refusing the site's client. | The next run tries again. A refused client stays refused until the Owner repairs the Google client's SecureStrings. |
| `failed` above 0 | The count includes each game Apple or Google refused. It also includes one failure per Member when the run cannot read their feed or upcoming games, or save their Remembered teams. A warning gives each error. | The next run tries again. A repeated failure keeps the alarm on. |
| `email_failed` above 0 | That many emails to Members did not send. A warning gives the mail server's answer. | The next run sends an email about a stopped update. It does not send one about a moved game again. If every email fails, check the Fastmail login. |

A 503 on either read counts once in `failed`. The run continues after the first. The run resets the count of consecutive 503s when both reads succeed and the site saves any new Team IDs. A 404 for upcoming games counts as success with no games. Other failures and Members who need no reads leave that count alone.

`skipped` and `switched_off` do not make a run unhealthy. A Member's revoked connection does not set off this alarm. The run turns that Member's daily update off, counts it once in `switched_off` and emails the Member (ADR 0022).

The alarm clears at about 17:00 UTC on the day that both runs are healthy again.

### The first deploy with alarms

1. After the change merges, the Owner applies `infra/bootstrap`, which lets the deploy role write alarms and metric filters.
2. The Owner approves the production deploy. Without step 1, that deploy fails when it creates the alarms.

The daily runs alarm fires soon after it is created, because its metric does not count runs from before then. It clears at about 17:00 UTC after the next two healthy runs.

## Which calendar options people use

Craig wants to know how much each calendar option of Let's Plan Soccer is used, so that he can drop one nobody uses (#344). On 2026-12-25 he chose to count for one whole Session before he reads the totals. The counting starts when the change that added it reaches production.

```sh
aws sso login --profile workloads-admin
task soccer:usage                                  # production, the last 30 days
task soccer:usage FROM=2027-01-31 TO=2027-02-28    # both days are counted, in Boise time
task soccer:usage ENV=dev
```

The command only reads. It uses the profile in `AWS_PROFILE`, `workloads-admin` unless set. Any profile that may call `cloudwatch:GetMetricData` works.

For each use, the site writes one line, `soccer: counted`, to its own log. The line has two fields: `option`, from the table below, and `client`. For a fetch, `client` is the kind of calendar app: `google`, `apple`, `outlook` or `other`. For everything else it is `none`. The line holds nothing about who. The log keeps it for 30 days. The metric filter `site-<env>-soccer-counted` (`infra/modules/site/counts.tf`) adds each line to the metric `SoccerCounted` in `Lobby/Site/<env>`, which CloudWatch keeps for 455 days, about 15 months. AWS charges each pair of option and client that gets data as a custom metric, and there are at most 24. The page reports nothing.

| Option | One use |
|---|---|
| `download` | Someone downloaded a calendar file |
| `session-link-made` | Someone made a new Session link |
| `session-link-fetch` | A calendar app fetched a Session link |
| `member-link-fetch` | A calendar app fetched a Member link |
| `google-connect` | A Member connected Google Calendar |
| `google-add` | A Member added games to Google Calendar |
| `google-daily-on` | A Member turned on daily updates for Google Calendar |
| `google-daily-off` | A Member turned off daily updates for Google Calendar |
| `google-disconnect` | A Member disconnected Google Calendar |
| `icloud-connect` | A Member connected iCloud Calendar |
| `icloud-add` | A Member added games to iCloud Calendar |
| `icloud-daily-on` | A Member turned on daily updates for iCloud Calendar |
| `icloud-daily-off` | A Member turned off daily updates for iCloud Calendar |
| `icloud-disconnect` | A Member disconnected iCloud Calendar |
| `teams-remembered` | A Member remembered one or more Teams |
| `team-forgotten` | A Member forgot a Team |
| `team-link-visit` | Someone opened a Team link |
| `next-session-visit` | Someone opened the page from an ended Session's notice |

Not counted:

- Which calendar a downloaded file was for.
- A press of Share these teams. A visit from the link it makes is counted.
- Open Google Calendar and Open Outlook on the web. They send the site nothing.
- Add to Google Calendar and Add to Outlook.com under a Session link. One that works shows as a fetch by that app.
- Which button made a new Session link, Copy Session link or Open in Apple Calendar.
- Another copy of a Session link the page has already made.
- Stop old Member link.
- An add that wrote no game, and any other request that failed.

Before you compare the totals:

- A fetch is not a person. A calendar app fetches the same link again and again.
- The calendar app is told by the name it gives. One the site does not know counts as other.
- Some Team link visits are message apps making a preview of the link.
- Opening the same address again counts again. That includes a reload, a bookmark, and a Member who signs in from a Team link.
- The daily updates themselves are not counted, only turning them on or off.
- A total holds nothing from before the counting reached the site, and CloudWatch keeps it for 455 days.

## Cloudflare tokens

`Plan` takes the dedicated read-only token from the repository secret `CLOUDFLARE_API_TOKEN_READ_ONLY`. If it is missing, restore that secret and rerun the failed Plan job. Only the `Deploy` jobs on `main` use `CLOUDFLARE_API_TOKEN`, an environment secret in `dev` and `production`. These are the pipeline's only long-lived credentials. See the [permissions for each token](../infra/README.md#cloudflare-permissions).

The token that may change the zone can also read its Transform Rule, which holds both origin secrets as header values (ADR 0008), so whoever runs a deploy job could read production's origin secret through it. Limiting `dev` to `main` keeps that reach to code that has merged. If it leaks, roll it in the Cloudflare dashboard and replace the secret in GitHub.

On a developer's computer, `task infra:dev:plan` and `task infra:dev:apply` read the token from the `CLOUDFLARE_API_TOKEN` environment variable, or, if that is not set, from the file named by `CLOUDFLARE_API_TOKEN_FILE` (default `~/.config/craigdevjohnson/cloudflare_api_token`). They need `AWS_PROFILE` set and an `aws sso login` session. The secrets OpenTofu needs come from the gitignored `infra/environments/dev/secrets.auto.tfvars`; copy `secrets.auto.tfvars.example` to start, or fetch the file with `task infra:inputs:pull` where the state bucket holds one (`infra/README.md`).

## Two risks Craig accepted

A Codex Security scan on 2026-11-20 found two places where the pipeline trusts code before Craig has approved it, and proposed a patch for each (#127 and #129). Craig closed both that day and keeps the pipeline as this page describes it. What he accepted, and why:

- **A branch in this repository gets the Plan job's role and secrets.** The `Plan` workflow runs a pull request's own code with the read-only planner role, the read-only Cloudflare token, the dev origin secret, the shared Family devices list in S3 and the two DNS over HTTPS endpoints. Only Craig and the agents working for him can push a branch here, and a fork's pull request or Dependabot's gets none of it (see "Keeping forks away from the accounts"). The role can change nothing, reads dev's state and that one shared object, and is denied secret values, table items and production's settings (`infra/README.md`). The patch would have run a plan only after Craig named a commit in a `/plan` comment, and moved every pipeline secret into a GitHub environment.
- **The dev deploy holds the Cloudflare token before production is approved.** The dev job runs as soon as a change merges, with `CLOUDFLARE_API_TOKEN`. Cloudflare cannot limit that token to one hostname, so merged code could change production's DNS or Access settings, or read production's origin secret from the Transform Rule, without the production approval. Only `main` may use the `dev` environment, so this takes a merged change, and only Craig and the agents working for him merge. The patch would have put both deploys behind one approval. That ends deploying dev on a merge, and with it the check of a change on dev before production takes it.

Both stand only while nobody else can push a branch or merge here. If that changes, look at both again.

## Keeping dependencies current

Every action in the workflows is pinned to a commit, with the release it corresponds to in a comment; Dependabot updates the commit and the comment together. Once a week it checks the actions, the Go modules, the screens' npm packages in `web/` and the OpenTofu providers of every root under `infra/` (`.github/dependabot.yml`). Minor and patch updates arrive as one grouped pull request per ecosystem, each major version as its own pull request, and security fixes grouped together. Version updates wait until a release is seven days old; security fixes do not wait. Minor and patch updates merge on their own once the required checks pass (`.github/workflows/dependabot-auto-merge.yml`); major updates, minor updates of a 0.x dependency, and every GitHub Actions update wait for Craig's review.
