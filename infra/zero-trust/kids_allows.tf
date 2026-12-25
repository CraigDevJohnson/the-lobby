# A site the kids need, allowed by the second adult without the Owner
# editing this root (#285): for good through a list, or for an hour through
# a policy that turns itself off. The list's items and the timed policy's
# domain, switch and expiry live in the Zero Trust dashboard, where the
# second adult edits them (docs/family-devices.md, Allow a site for the
# kids). That is a deliberate exception to ADR 0009's "declared in
# OpenTofu": this file makes the pieces once, and every later plan leaves
# those parts as the dashboard has them.
#
# A member who can edit the timed policy can also widen its expression, up
# to allowing everything. That is an adult's call.
#
# Gateway stops at the first Allow or Block policy that matches, and both
# of these run before every kids' policy in dns_policies.tf. So an allowed
# domain also skips the malware and phishing block, SafeSearch and YouTube
# Restricted Mode, which is why the guide says not to allow a search engine
# or YouTube here.

# The domains allowed for good. It starts empty.
#
# The second adult's role: a resource-scoped one on this list ("Individual
# Gateway lists", Beta) and another on the timed policy below. If the
# account does not offer it, the fallback for the list is the account-level
# "Zero Trust Account Lists Admin". Whoever makes that choice records it
# here. Neither role may read Gateway logs, because the adults' logs show
# full URLs.
#
# Role chosen: not yet; the invite waits for the first apply.
resource "cloudflare_zero_trust_list" "kids_allowed" {
  account_id  = var.cloudflare_account_id
  name        = "Kids allowed"
  description = "Sites the kids' iPads may always open. Add a domain such as example.com; its subdomains come with it."
  type        = "DOMAIN"

  lifecycle {
    ignore_changes = [items]
  }
}

# Kids: allow what is on the list. A list is written into an expression as
# $ and its id. The other expressions in this root are in the form the API
# returns; for this one, the first plan after the apply shows whether the
# API stores the id in another form (without its dashes, for example). If
# that plan shows a change here, write the id the way the API has it.
resource "cloudflare_zero_trust_gateway_policy" "kids_allow_list" {
  account_id  = var.cloudflare_account_id
  name        = "Family kids: allow the Kids allowed list"
  description = "The kids' iPads (Kids location): allow the domains on the Kids allowed list, before every kids' block."
  enabled     = true
  action      = "allow"
  filters     = ["dns"]
  precedence  = 300
  traffic     = "any(dns.domains[*] in ${"$"}${cloudflare_zero_trust_list.kids_allowed.id}) and ${local.location_filter["kids"]}"
}

# Kids: allow one domain for an hour. It starts off, with example.com as a
# placeholder that the second adult overwrites. When the time passes,
# Gateway turns the policy off by itself and it stays off until someone
# turns it on again. The timer is an absolute end time, not time spent on:
# turning the policy off and on again does not stretch it. Reset policy
# duration in the dashboard starts a new hour from duration, in minutes.
#
# The provider wants expires_at whenever expiration is set, and whether the
# API takes one in the past is not documented. An hour from the plan is in
# the future at create, does nothing while the policy is off, and is
# ignored after that.
resource "cloudflare_zero_trust_gateway_policy" "kids_allow_for_an_hour" {
  account_id  = var.cloudflare_account_id
  name        = "Kids: allow for an hour"
  description = "The kids' iPads (Kids location): allow one domain for 60 minutes. Put the domain in, then reset the policy duration. It turns itself off."
  enabled     = false
  action      = "allow"
  filters     = ["dns"]
  precedence  = 400
  traffic     = "any(dns.domains[*] == \"example.com\") and ${local.location_filter["kids"]}"

  expiration = {
    duration   = 60
    expires_at = timeadd(plantimestamp(), "1h")
  }

  lifecycle {
    ignore_changes = [traffic, enabled, expiration]
  }
}
