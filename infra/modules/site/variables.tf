variable "environment" {
  description = "Which environment this is: dev or prod."
  type        = string

  validation {
    condition     = contains(["dev", "prod"], var.environment)
    error_message = "environment must be \"dev\" or \"prod\"."
  }
}

variable "hostname" {
  description = "The site's hostname for this environment, for example dev.craigdevjohnson.com."
  type        = string
}

variable "cloudflare_account_id" {
  description = "Cloudflare account that owns the zone and the Zero Trust organisation."
  type        = string
}

variable "cloudflare_zone_name" {
  description = "The Cloudflare zone the hostname lives in, for example craigdevjohnson.com."
  type        = string
}

variable "access_team_domain" {
  description = "The Zero Trust team domain, for example https://<team>.cloudflareaccess.com. The Go server uses it to verify Access tokens."
  type        = string

  validation {
    condition     = startswith(var.access_team_domain, "https://") && endswith(var.access_team_domain, ".cloudflareaccess.com")
    error_message = "access_team_domain must look like https://<team>.cloudflareaccess.com."
  }
}

variable "origin_secret" {
  description = "Secret the Go server expects in the X-Origin-Secret header, so nothing reaches the site around Cloudflare (ADR 0005). Cloudflare adds it for this hostname through infra/bootstrap (origin_secrets); both must hold the same value."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.origin_secret) >= 32
    error_message = "origin_secret must be at least 32 characters; generate one with: openssl rand -hex 32"
  }
}

variable "permissions_boundary_arn" {
  description = "Permissions boundary for the Lambda role, created by infra/bootstrap. Deploys from CI can only create roles that carry it."
  type        = string
  default     = null
}

variable "zip_path" {
  description = "Path to the zip holding the Go server binary, named bootstrap."
  type        = string
}

variable "reserved_concurrent_executions" {
  description = "Maximum concurrent executions of the site's Lambda in this environment, the cost brake from ADR 0002."
  type        = number
  default     = 10
}

variable "log_retention_days" {
  description = "How long CloudWatch keeps Lambda and API Gateway logs."
  type        = number
  default     = 30
}

variable "alert_topic_arn" {
  description = "The SNS topic the site's alarms notify (alarms.tf). Empty makes no alarm and no metric filter."
  type        = string
  default     = ""

  validation {
    condition     = var.alert_topic_arn == "" || can(regex("^arn:aws:sns:[a-z0-9-]+:[0-9]{12}:[A-Za-z0-9_-]+$", var.alert_topic_arn))
    error_message = "alert_topic_arn must be an SNS topic's ARN, arn:aws:sns:<region>:<account>:<name>, or empty."
  }
}

variable "sessions_table_deletion_protection" {
  description = "Protect the site table holding Members, Sign-in sessions, soccer records, Connected calendars and wish lists from deletion."
  type        = bool
  default     = true
}

# The Tool backends the site calls with signed requests (ADR 0006). Each
# Tool takes three settings, named after the environment variables the Go
# server reads. Empty means unset: the Lambda then gets no *_BACKEND_URL
# and the page says the Tool is unavailable. The URL is the backend's
# Function URL and the ARN the Lambda behind it, which the site role is
# allowed to invoke. That Lambda must be in this account and region and
# named *-<environment>-*, which is all the site permissions boundary lets
# the role call, and the URL must be a Function URL in this region, the
# only region the server signs for (locals.tf, backend_function_arn_pattern
# and backend_url_pattern). The signing
# override is "lambda" (always sign) or "off" (never); left empty, the
# server signs everywhere but a developer's computer, which is what a
# deployed site wants.

variable "soccer_backend_url" {
  description = "The Let's Plan Soccer backend's Function URL (the soccer repo), passed to the Lambda as SOCCER_BACKEND_URL. Empty leaves the Tool unconnected."
  type        = string
  default     = ""

  validation {
    condition     = var.soccer_backend_url == "" || can(regex(local.backend_url_pattern, var.soccer_backend_url))
    error_message = "soccer_backend_url must be the backend's Function URL in this region, https://<id>.lambda-url.<region>.on.aws/, or empty; the site signs its requests for its own region only."
  }
}

variable "soccer_backend_function_arn" {
  description = "The Lambda behind soccer_backend_url, which the site role may invoke through its Function URL (lambda:InvokeFunctionUrl, and InvokeFunction only via the URL). In this account and region, named soccer-<environment>-*, as the site permissions boundary requires; the function itself or an alias, never a numbered version, because a Function URL belongs to one of those. Set together with soccer_backend_url."
  type        = string
  default     = ""

  validation {
    condition     = (var.soccer_backend_url == "") == (var.soccer_backend_function_arn == "")
    error_message = "soccer_backend_function_arn and soccer_backend_url are set together or not at all: the site must be allowed to call the backend it is given."
  }

  validation {
    condition     = var.soccer_backend_function_arn == "" || can(regex(local.backend_function_arn_pattern, var.soccer_backend_function_arn))
    error_message = "soccer_backend_function_arn must be a Lambda function or alias ARN in this account and region, named <tool>-${var.environment}-*, not a numbered version: the site permissions boundary lets the site call nothing else, and a Function URL never belongs to a version."
  }
}

variable "soccer_backend_signing" {
  description = "SOCCER_BACKEND_SIGNING override: lambda always signs requests to the backend, off never does. Empty passes nothing, and the server signs everywhere but a developer's computer."
  type        = string
  default     = ""

  validation {
    condition     = contains(["", "lambda", "off"], var.soccer_backend_signing)
    error_message = "soccer_backend_signing must be \"lambda\", \"off\", or empty."
  }
}

variable "minecraft_backend_url" {
  description = "The Minecraft Launcher backend's Function URL (the minecraft repo's launcher), passed to the Lambda as MINECRAFT_BACKEND_URL. Empty leaves the Tool unconnected."
  type        = string
  default     = ""

  validation {
    condition     = var.minecraft_backend_url == "" || can(regex(local.backend_url_pattern, var.minecraft_backend_url))
    error_message = "minecraft_backend_url must be the backend's Function URL in this region, https://<id>.lambda-url.<region>.on.aws/, or empty; the site signs its requests for its own region only."
  }
}

variable "minecraft_backend_function_arn" {
  description = "The Lambda behind minecraft_backend_url, which the site role may invoke through its Function URL (lambda:InvokeFunctionUrl, and InvokeFunction only via the URL). In this account and region, named <prefix>-<environment>-launcher, as the site permissions boundary requires; the function itself or an alias, never a numbered version, because a Function URL belongs to one of those. Set together with minecraft_backend_url."
  type        = string
  default     = ""

  validation {
    condition     = (var.minecraft_backend_url == "") == (var.minecraft_backend_function_arn == "")
    error_message = "minecraft_backend_function_arn and minecraft_backend_url are set together or not at all: the site must be allowed to call the backend it is given."
  }

  validation {
    condition     = var.minecraft_backend_function_arn == "" || can(regex(local.backend_function_arn_pattern, var.minecraft_backend_function_arn))
    error_message = "minecraft_backend_function_arn must be a Lambda function or alias ARN in this account and region, named <tool>-${var.environment}-*, not a numbered version: the site permissions boundary lets the site call nothing else, and a Function URL never belongs to a version."
  }
}

variable "minecraft_backend_signing" {
  description = "MINECRAFT_BACKEND_SIGNING override: lambda always signs requests to the backend, off never does. Empty passes nothing, and the server signs everywhere but a developer's computer."
  type        = string
  default     = ""

  validation {
    condition     = contains(["", "lambda", "off"], var.minecraft_backend_signing)
    error_message = "minecraft_backend_signing must be \"lambda\", \"off\", or empty."
  }
}

variable "foundry_backend_url" {
  description = "The Foundry backend's Function URL (the foundry repo's controller), passed to the Lambda as FOUNDRY_BACKEND_URL. Empty leaves the Tool unconnected."
  type        = string
  default     = ""

  validation {
    condition     = var.foundry_backend_url == "" || can(regex(local.backend_url_pattern, var.foundry_backend_url))
    error_message = "foundry_backend_url must be the backend's Function URL in this region, https://<id>.lambda-url.<region>.on.aws/, or empty; the site signs its requests for its own region only."
  }
}

variable "foundry_backend_function_arn" {
  description = "The Lambda behind foundry_backend_url, which the site role may invoke through its Function URL (lambda:InvokeFunctionUrl, and InvokeFunction only via the URL). In this account and region, named foundry-<environment>-controller, as the site permissions boundary requires; the function itself or an alias, never a numbered version, because a Function URL belongs to one of those. Set together with foundry_backend_url."
  type        = string
  default     = ""

  validation {
    condition     = (var.foundry_backend_url == "") == (var.foundry_backend_function_arn == "")
    error_message = "foundry_backend_function_arn and foundry_backend_url are set together or not at all: the site must be allowed to call the backend it is given."
  }

  validation {
    condition     = var.foundry_backend_function_arn == "" || can(regex(local.backend_function_arn_pattern, var.foundry_backend_function_arn))
    error_message = "foundry_backend_function_arn must be a Lambda function or alias ARN in this account and region, named <tool>-${var.environment}-*, not a numbered version: the site permissions boundary lets the site call nothing else, and a Function URL never belongs to a version."
  }

  validation {
    condition     = var.foundry_backend_function_arn == "" || can(regex(":function:foundry-${var.environment}-controller(:[^:]+)?$", var.foundry_backend_function_arn))
    error_message = "foundry_backend_function_arn must name this environment's Foundry controller, foundry-${var.environment}-controller, or an alias of it: the site is allowed to call only this ARN, so any other function would refuse every request foundry_backend_url sends."
  }
}

variable "foundry_join_url" {
  description = "Foundry's join page, passed to the Lambda as FOUNDRY_JOIN_URL: the same address as the foundry repo's local.foundry_join_url. When Foundry's status can't be checked, a Member with the foundry grant is still given it. Empty offers none."
  type        = string
  default     = ""

  # The site refuses to start on any other shape, as the controller does
  # with its own join page setting, so a plan refuses it first.
  validation {
    condition     = var.foundry_join_url == "" || (can(regex("^https://[A-Za-z0-9.-]+(:[1-9][0-9]{0,4})?/join$", var.foundry_join_url)) && try(tonumber(regex(":([0-9]+)/join$", var.foundry_join_url)[0]) <= 65535, true))
    error_message = "foundry_join_url must be exactly https://host[:port]/join, with no credentials, query or fragment, or empty."
  }
}

variable "foundry_campaigns" {
  description = "Optional JSON object mapping private Foundry world IDs to campaign names for Members with Foundry access."
  type        = string
  sensitive   = true
  default     = ""

  # jsondecode keeps only the last value for each key. A flat string map
  # has exactly two JSON strings per entry, counting escaped quotes correctly.
  validation {
    condition = var.foundry_campaigns == "" || try(
      contains(range(1, 17), length(keys(jsondecode(var.foundry_campaigns)))) &&
      length(regexall("\"([^\"\\\\]|\\\\.)*\"", var.foundry_campaigns)) == 2 * length(jsondecode(var.foundry_campaigns)) &&
      # jsondecode replaces lone UTF-16 surrogates. Skip literal backslashes
      # and complete pairs, then reject any half the server would refuse.
      length(regexall("(?i)\\\\ud[89a-f]", replace(
        replace(var.foundry_campaigns, "\\\\", " "),
        "/(?i)\\\\ud[89ab]..\\\\ud[c-f]../", " "
      ))) == 0 &&
      alltrue([for id, name in jsondecode(var.foundry_campaigns) :
        can(regex("^[a-z0-9][a-z0-9-]{0,63}$", id)) && name == tostring(name) &&
        can(regex("^.{1,60}$", trimspace(name))) && !can(regex("[\\p{Cc}\\p{Zl}\\p{Zp}]", name))
      ]), false
    )
    error_message = "foundry_campaigns must be empty or a JSON object with 1 to 16 distinct world IDs and a single-line name of 1 to 60 characters for each."
  }
}

variable "foundry_backend_signing" {
  description = "FOUNDRY_BACKEND_SIGNING override: lambda always signs requests to the backend, off never does. Empty passes nothing, and the server signs everywhere but a developer's computer."
  type        = string
  default     = ""

  validation {
    condition     = contains(["", "lambda", "off"], var.foundry_backend_signing)
    error_message = "foundry_backend_signing must be \"lambda\", \"off\", or empty."
  }
}

variable "kids_doh_url" {
  description = "The Kids Gateway location's DNS over HTTPS endpoint, the Zero Trust root's kids_doh_url output (GitHub secret KIDS_DOH_URL), passed to the Lambda as KIDS_DOH_URL for the kids profile. Empty means not configured yet."
  type        = string
  default     = ""

  validation {
    condition     = var.kids_doh_url == "" || can(regex(local.doh_url_pattern, var.kids_doh_url))
    error_message = "kids_doh_url must be https://<subdomain>.cloudflare-gateway.com/dns-query, a Gateway location's DNS over HTTPS endpoint, or empty."
  }
}

variable "adults_doh_url" {
  description = "The Adults Gateway location's DNS over HTTPS endpoint, the Zero Trust root's adults_doh_url output (GitHub secret ADULTS_DOH_URL), passed to the Lambda as ADULTS_DOH_URL for the adult profile. Empty means not configured yet."
  type        = string
  default     = ""

  validation {
    condition     = var.adults_doh_url == "" || can(regex(local.doh_url_pattern, var.adults_doh_url))
    error_message = "adults_doh_url must be https://<subdomain>.cloudflare-gateway.com/dns-query, a Gateway location's DNS over HTTPS endpoint, or empty."
  }
}

variable "gateway_root_ca_pem" {
  description = "The account's Gateway root certificate as PEM, the Zero Trust root's gateway_root_ca_pem output (GitHub variable GATEWAY_ROOT_CA_PEM), passed to the Lambda as GATEWAY_ROOT_CA_PEM for the adult profile. Empty means not configured yet."
  type        = string
  default     = ""

  validation {
    condition     = var.gateway_root_ca_pem == "" || (can(regex("^-----BEGIN CERTIFICATE-----\\s[A-Za-z0-9+/=\\s]+-----END CERTIFICATE-----\\s*$", var.gateway_root_ca_pem)) && length(regexall("BEGIN CERTIFICATE", var.gateway_root_ca_pem)) == 1)
    error_message = "gateway_root_ca_pem must be exactly one PEM certificate, -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----, or empty."
  }

  # Lambda caps a function's whole environment at 4 KB. The site's other
  # settings take about 1 KB and a Gateway root certificate 1 to 2 KB, so
  # anything bigger than this is not that certificate.
  validation {
    condition     = length(var.gateway_root_ca_pem) <= 2560
    error_message = "gateway_root_ca_pem is longer than a Gateway root certificate (over 2.5 KB); Lambda caps the whole environment at 4 KB."
  }
}
