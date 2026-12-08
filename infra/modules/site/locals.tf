locals {
  name      = "site-${var.environment}"
  base_url  = "https://${var.hostname}"
  hostnames = toset(compact([var.hostname, var.alternate_hostname]))

  # Where Add to Google Calendar's SecureStrings live: client-id,
  # client-secret and token-key (#52).
  google_parameters = "/the-lobby/${var.environment}/google/"

  # Where the Fastmail SMTP login lives, the SecureStrings username and
  # password, and who the site's emails are from: the invite (ADR 0014) and
  # the daily iCloud update's email about a moved game (ADR 0017).
  smtp_parameters = "/the-lobby/${var.environment}/smtp/"
  invite_from     = "The Lobby <lobby@craigdevjohnson.com>"

  # The Tool backends, keyed by the name the Go server uses in its
  # environment (SOCCER_BACKEND_URL, MINECRAFT_BACKEND_SIGNING, ...). Only
  # the connected ones, those with a URL, reach the Lambda and its role.
  backends = {
    SOCCER = {
      url          = var.soccer_backend_url
      function_arn = var.soccer_backend_function_arn
      signing      = var.soccer_backend_signing
    }
    MINECRAFT = {
      url          = var.minecraft_backend_url
      function_arn = var.minecraft_backend_function_arn
      signing      = var.minecraft_backend_signing
    }
    FOUNDRY = {
      url          = var.foundry_backend_url
      function_arn = var.foundry_backend_function_arn
      signing      = var.foundry_backend_signing
    }
  }
  connected_backends = { for tool, backend in local.backends : tool => backend if backend.url != "" }

  # What the connected backends add to the Lambda's environment. The signing
  # override is only passed when set, so the server's own default holds.
  backend_environment = merge({}, [
    for tool, backend in local.connected_backends : merge(
      { "${tool}_BACKEND_URL" = backend.url },
      backend.signing == "" ? {} : { "${tool}_BACKEND_SIGNING" = backend.signing },
    )
  ]...)

  backend_function_arns = [for backend in values(local.connected_backends) : backend.function_arn]

  # Foundry's join page, passed only when set, so the server offers none
  # unless told to.
  join_environment = var.foundry_join_url == "" ? {} : { FOUNDRY_JOIN_URL = var.foundry_join_url }

  # The family devices page (ADR 0010): the /admin application's audience
  # while it exists, and the profile settings that are set. Empty stays out
  # of the environment, which the server reads as not configured yet.
  admin_aud = length(cloudflare_zero_trust_access_application.admin) == 0 ? "" : cloudflare_zero_trust_access_application.admin[0].aud
  devices_environment = { for name, value in {
    ACCESS_ADMIN_AUD    = local.admin_aud
    KIDS_DOH_URL        = var.kids_doh_url
    ADULTS_DOH_URL      = var.adults_doh_url
    GATEWAY_ROOT_CA_PEM = var.gateway_root_ca_pem
  } : name => value if value != "" }

  # What a Gateway location's DNS over HTTPS endpoint looks like, the form
  # internal/profile accepts.
  doh_url_pattern = "^https://[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.cloudflare-gateway\\.com/dns-query$"

  # What a backend's function ARN must look like: this account and region
  # (the boundary grants calls nowhere else, and the server signs for its
  # own region), named *-<environment>-* (the boundary's naming rule), with
  # an optional alias. A numbered version is refused: a Function URL belongs
  # to the function itself or to an alias, never to a version, so a grant on
  # a version would leave every call through the URL refused. An alias name
  # is any qualifier that is not all digits.
  backend_function_arn_pattern = "^arn:aws:lambda:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:function:[A-Za-z0-9_-]*-${var.environment}-[A-Za-z0-9_-]*(:[0-9]*[A-Za-z_-][A-Za-z0-9_-]*)?$"

  # What a backend's URL must look like: a Function URL's root in this
  # region, https://<id>.lambda-url.<region>.on.aws, with or without the
  # trailing slash. The site appends each route to it and a backend's routes
  # start at the root, so a path would put every call on a route the backend
  # doesn't have. The server signs every request for its own region, so a URL
  # served from another region would get a clean plan and a refused call.
  backend_url_pattern = "^https://[a-z0-9-]+\\.lambda-url\\.${data.aws_region.current.region}\\.on\\.aws/?$"
}
