# What Cloudflare does for this hostname: DNS, and Access on the sign-in
# path. The zone-wide pieces (the X-Origin-Secret header, the calendar-link
# settings, Bot Fight Mode and the One-time PIN identity provider) belong
# to infra/bootstrap, because Cloudflare allows one of each per zone or
# account and every environment shares them (ADR 0008).

data "cloudflare_zone" "site" {
  filter = {
    name = var.cloudflare_zone_name
    account = {
      id = var.cloudflare_account_id
    }
  }
}

# DNS-only records that let ACM check we own the hostname.
resource "cloudflare_dns_record" "acm_validation" {
  for_each = local.hostnames

  zone_id = data.cloudflare_zone.site.id
  name    = trimsuffix(one(aws_acm_certificate.site[each.key].domain_validation_options).resource_record_name, ".")
  type    = one(aws_acm_certificate.site[each.key].domain_validation_options).resource_record_type
  content = trimsuffix(one(aws_acm_certificate.site[each.key].domain_validation_options).resource_record_value, ".")
  ttl     = 60
  proxied = false
  comment = "ACM validation for ${local.name}"
}

# The hostname itself: proxied through Cloudflare to the API Gateway domain.
resource "cloudflare_dns_record" "site" {
  for_each = local.hostnames

  zone_id = data.cloudflare_zone.site.id
  name    = each.key
  type    = "CNAME"
  content = aws_apigatewayv2_domain_name.site[each.key].domain_name_configuration[0].target_domain_name
  ttl     = 1 # automatic; required for proxied records
  proxied = true
  comment = "${local.name}: API Gateway custom domain"
}

# Members sign in by emailed one-time code through the account's One-time
# PIN identity provider, which infra/bootstrap owns; this root only finds
# it. Google comes later, as a second provider there.
data "cloudflare_zero_trust_access_identity_providers" "account" {
  account_id = var.cloudflare_account_id
}

locals {
  otp_identity_provider_ids = [
    for provider in data.cloudflare_zero_trust_access_identity_providers.account.result : provider.id
    if provider.type == "onetimepin"
  ]
}

# Access guards /signin, and the family devices page below. Everything else
# is guarded by the site's own Sign-in session, so Visitors and calendar apps
# never meet Access (ADR 0004). On /signin, Access only proves who someone is:
# it emails a code to any address, and the site starts a Sign-in session only
# for an address with a Member record, so adding a Member on Lobby Admin is
# the whole invite (ADR 0013).
resource "cloudflare_zero_trust_access_application" "signin" {
  account_id = var.cloudflare_account_id
  name       = "${local.name}-signin"
  type       = "self_hosted"
  domain     = "${var.hostname}/signin"
  destinations = var.alternate_hostname == "" ? null : [
    for host in [var.hostname, var.alternate_hostname] : { type = "public", uri = "${host}/signin" }
  ]
  session_duration = "24h"
  allowed_idps     = [one(local.otp_identity_provider_ids)]

  app_launcher_visible = false

  lifecycle {
    precondition {
      condition     = length(local.otp_identity_provider_ids) == 1
      error_message = "The Cloudflare account must have exactly one One-time PIN identity provider, which infra/bootstrap creates (ADR 0008)."
    }
  }

  policies = [
    {
      name       = "Anyone with an emailed code"
      decision   = "allow"
      precedence = 1
      include    = [{ everyone = {} }]
    }
  ]
}

# The family devices page at /admin is the one path outside /signin that
# Access guards (ADR 0010): a second application, for the adults alone, with
# its own list. An application on <hostname>/admin covers that path and
# everything under it, so the profile files are covered too; "/admin/*"
# would cover the files but not the page. It exists only while admin_emails
# names someone; without it the server refuses the page.
resource "cloudflare_zero_trust_access_application" "admin" {
  count = length(var.admin_emails) > 0 ? 1 : 0

  account_id = var.cloudflare_account_id
  name       = "${local.name}-admin"
  type       = "self_hosted"
  domain     = "${var.hostname}/admin"
  destinations = var.alternate_hostname == "" ? null : [
    for host in [var.hostname, var.alternate_hostname] : { type = "public", uri = "${host}/admin" }
  ]
  session_duration = "24h"
  allowed_idps     = [one(local.otp_identity_provider_ids)]

  app_launcher_visible = false

  lifecycle {
    precondition {
      condition     = length(local.otp_identity_provider_ids) == 1
      error_message = "The Cloudflare account must have exactly one One-time PIN identity provider, which infra/bootstrap creates (ADR 0008)."
    }
  }

  policies = [
    {
      name       = "Family adults"
      decision   = "allow"
      precedence = 1
      include    = [for email in var.admin_emails : { email = { email = email } }]
    }
  ]
}
