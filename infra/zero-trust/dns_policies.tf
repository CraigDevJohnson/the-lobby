# DNS policies, each scoped to one location with the Location selector and
# ordered by precedence (lower runs first). Cloudflare wants every precedence
# unique across all the account's Gateway rules, the HTTP ones included
# (http_policies.tf uses 1000 and 1100). The kids' two allow policies, at
# 300 and 400, are in kids_allows.tf and must run before every kids' policy
# here but the Private Relay block, so a new one here goes above 400. The
# traffic expressions are
# written in the form the API returns, so a plan shows no change on every
# run. Each block, SafeSearch and Restricted Mode decision is logged under
# its location in Zero Trust > Insights > Logs > Gateway > DNS.
#
# The kids' two block policies show the family's block page (settings.tf)
# with a plain reason, so a kid can tell a blocked site from a broken
# network (#284). The adults' block policy does not: their iPhones' real
# filter is the agent, and this root leaves their fallback as it was.

# Kids: no iCloud Private Relay. With Relay on, Safari fetches a site
# through Apple's relay whenever its lookup gets an address, and the block
# page's answer is an address, so Safari opened what the two block policies
# below had blocked (#284). Apple turns Relay off for a network whose
# resolver will not resolve these two names
# (https://developer.apple.com/support/prepare-your-network-for-icloud-private-relay/).
#
# No block page here: its answer is an address too, and Relay would go on.
# It runs before the kids' allows, so allowing icloud.com cannot bring Relay
# back. The kids' profile also turns Relay off on a supervised iPad
# (internal/profile); this is for an iPad the profile cannot hold to it.
# Not proven on a device yet: Apple asks for NXDOMAIN or an empty answer,
# and Gateway answers a block with 0.0.0.0 (docs/family-devices.md).
resource "cloudflare_zero_trust_gateway_policy" "kids_block_private_relay" {
  account_id  = var.cloudflare_account_id
  name        = "Family kids: block iCloud Private Relay"
  description = "The kids' iPads (Kids location): do not resolve Private Relay's two names, so Safari uses the family filter's answers."
  enabled     = true
  action      = "block"
  filters     = ["dns"]
  precedence  = 200
  traffic     = "any(dns.domains[*] in {\"mask.icloud.com\" \"mask-h2.icloud.com\"}) and ${local.location_filter["kids"]}"
}

# Kids: no adult themes or gambling.
resource "cloudflare_zero_trust_gateway_policy" "kids_block_content" {
  account_id  = var.cloudflare_account_id
  name        = "Family kids: block adult themes and gambling"
  description = "The kids' iPads (Kids location): block the Adult Themes and Gambling content categories."
  enabled     = true
  action      = "block"
  filters     = ["dns"]
  precedence  = 500
  traffic     = "any(dns.content_category[*] in {${join(" ", sort([for id in values(local.content_categories_kids) : tostring(id)]))}}) and ${local.location_filter["kids"]}"

  rule_settings = {
    block_page_enabled = true
    block_reason       = "Adult content or gambling"
  }
}

# Kids: no anonymizers (the nearest thing to a VPN or proxy category),
# malware or phishing.
resource "cloudflare_zero_trust_gateway_policy" "kids_block_security" {
  account_id  = var.cloudflare_account_id
  name        = "Family kids: block anonymizers, malware and phishing"
  description = "The kids' iPads (Kids location): block the Anonymizer, Malware and Phishing security categories."
  enabled     = true
  action      = "block"
  filters     = ["dns"]
  precedence  = 2000
  traffic     = "any(dns.security_category[*] in {${join(" ", sort([for id in values(local.security_categories_kids) : tostring(id)]))}}) and ${local.location_filter["kids"]}"

  rule_settings = {
    block_page_enabled = true
    block_reason       = "Unsafe or anonymizing site"
  }
}

# Kids: SafeSearch on every search engine Gateway knows.
resource "cloudflare_zero_trust_gateway_policy" "kids_safesearch" {
  account_id  = var.cloudflare_account_id
  name        = "Family kids: SafeSearch"
  description = "The kids' iPads (Kids location): enforce SafeSearch."
  enabled     = true
  action      = "safesearch"
  filters     = ["dns"]
  precedence  = 3000
  traffic     = local.location_filter["kids"]
}

# Kids: YouTube Restricted Mode.
resource "cloudflare_zero_trust_gateway_policy" "kids_youtube_restricted" {
  account_id  = var.cloudflare_account_id
  name        = "Family kids: YouTube Restricted Mode"
  description = "The kids' iPads (Kids location): enforce YouTube Restricted Mode."
  enabled     = true
  action      = "ytrestricted"
  filters     = ["dns"]
  precedence  = 4000
  traffic     = local.location_filter["kids"]
}

# Adults: malware and phishing only. The phones' real filter is the
# Cloudflare One Agent; this location is their fallback when it is off.
resource "cloudflare_zero_trust_gateway_policy" "adults_block_security" {
  account_id  = var.cloudflare_account_id
  name        = "Family adults: block malware and phishing"
  description = "The adults' iPhones with the agent off (Adults location): block the Malware and Phishing security categories."
  enabled     = true
  action      = "block"
  filters     = ["dns"]
  precedence  = 5000
  traffic     = "any(dns.security_category[*] in {${join(" ", sort([for id in values(local.security_categories_adults) : tostring(id)]))}}) and ${local.location_filter["adults"]}"
}
