# Non-secret settings for production. Committed; CI and developers both
# pass it with -var-file=prod.tfvars.
#
# The origin secret and optional profile settings come from GitHub
# through TF_VAR_* or from secrets.auto.tfvars on a computer.
# The site module reads the /admin list from S3 (ADR 0020).
# Set the Cloudflare token through CLOUDFLARE_API_TOKEN.

cloudflare_account_id = "ada2e308f4d17f259887ed31aa91cdf3"
access_team_domain    = "https://craigdevjohnson.cloudflareaccess.com"

# From infra/bootstrap (output site_permissions_boundary_arns, key prod).
permissions_boundary_arn = "arn:aws:iam::793680745829:policy/the-lobby-site-boundary-prod"

# The account's alerts topic, which emails the Owner. The site's alarms notify
# it (docs/pipeline.md, "When an alarm emails you"). Dev has no alarms.
alert_topic_arn = "arn:aws:sns:us-west-2:793680745829:alerts"

# The Tool backends the site calls with signed requests (ADR 0006), as in
# dev.tfvars: each backend's Function URL and the ARN of the Lambda behind
# it, named *-prod-* because the production site's permissions boundary
# lets it call nothing else. Until a production backend is deployed its
# lines stay commented out and its page says the backend is unavailable.
# The soccer and Minecraft production backends were deployed on 2026-10-12:
# soccer from soccer main 6a21823 (`task infra:apply ENV=prod`), the
# Launcher from minecraft main 267afd4 (`launcher.sites`, runbook step 4).

soccer_backend_url          = "https://rqhfmqtc6kqdpb3kf2op2nu6ha0mkddl.lambda-url.us-west-2.on.aws/"
soccer_backend_function_arn = "arn:aws:lambda:us-west-2:793680745829:function:soccer-prod-server"

minecraft_backend_url          = "https://6h27nvacivfdvfb7fgsfnkxtka0zetmn.lambda-url.us-west-2.on.aws/"
minecraft_backend_function_arn = "arn:aws:lambda:us-west-2:793680745829:function:minecraft-family-prod-launcher"

# The Foundry backend, the foundry repo's foundry-prod-controller, deployed on
# 2026-10-14 by that repo's Deploy workflow (foundry main 33e7518): the prod
# entries of its controller_urls and controller_function_arns outputs.

foundry_backend_url          = "https://ybrkwn533dyxbyye6367mkwfoq0odifn.lambda-url.us-west-2.on.aws/"
foundry_backend_function_arn = "arn:aws:lambda:us-west-2:793680745829:function:foundry-prod-controller"

# Foundry's join page, the foundry repo's local.foundry_join_url. A Member
# with the foundry grant is given it when Foundry's status can't be checked,
# so it is offered only once the backend above is connected.
foundry_join_url = "https://foundry.craigdevjohnson.com/join"
