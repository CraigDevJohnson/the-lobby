# Three objects taken over from the Zero Trust dashboard (#407). The list
# and policy exempt development tools on the Mac from HTTPS inspection.
# The device profile covers both the Owner's Mac and iPhone.
# Import all three by hand before planning (infra/README.md, #455).
# OpenTofu 1.13's mock provider cannot run tests with import blocks.

# Like Kids allowed, the domains stay private and editable in the dashboard.
resource "cloudflare_zero_trust_list" "dev_tls_inspection_bypass" {
  account_id  = var.cloudflare_account_id
  name        = "Dev TLS Inspection Bypass"
  description = "Hosts used by CLI/dev tools, GUI-spawned MCP servers and apps (Roblox, Steam, Minecraft) that do not trust the Gateway CA. Bare domains match all subdomains."
  type        = "DOMAIN"

  lifecycle {
    ignore_changes = [items]
  }
}

# Cloudflare takes device selectors in identity through the API.
# https://developers.cloudflare.com/cloudflare-one/traffic-controls/device-attributes/
resource "cloudflare_zero_trust_gateway_policy" "do_not_inspect_dev" {
  account_id  = var.cloudflare_account_id
  name        = "Do Not Inspect dev and non-keychain apps"
  description = "Bypass TLS decryption for CLI/dev tools, GUI-spawned MCP servers and apps (Roblox, Steam, Minecraft) that do not use the macOS keychain. List: Dev TLS Inspection Bypass."
  enabled     = true
  action      = "off"
  filters     = ["http"]
  precedence  = 1
  traffic     = "any(http.conn.domains[*] in ${"$"}${cloudflare_zero_trust_list.dev_tls_inspection_bypass.id})"
  identity    = "device.os.type == \"mac\""
}

locals {
  # The dashboard used a regex. Keep it on import only when the address
  # matches itself and its dots and unanchored ends cannot select another
  # enrolled adult. Use literal equality for tags and other punctuation.
  owner_email_operator = (
    can(regex("^[a-zA-Z0-9_.@-]+$", var.owner_email)) &&
    alltrue([for email in var.enrollment_emails : email == var.owner_email || !can(regex(var.owner_email, email))])
  ) ? "matches" : "=="

  owner_email_literal = replace(replace(var.owner_email, "\\", "\\\\"), "\"", "\\\"")
}

# Leave profile_type at its default, warp. Changing it replaces the profile.
resource "cloudflare_zero_trust_device_custom_profile" "owner" {
  account_id  = var.cloudflare_account_id
  name        = "Craig's Profile"
  description = ""
  enabled     = true
  match       = "identity.email ${local.owner_email_operator} \"${local.owner_email_literal}\""
  precedence  = 1000

  service_mode_v2 = { mode = "warp" }
  tunnel_protocol = "masque"

  switch_locked     = true
  allow_mode_switch = true
  allowed_to_leave  = true
  allow_updates     = true
  auto_connect      = 180
  captive_portal    = 180
  lan_allow_minutes = 5

  disable_auto_fallback                   = false
  dns_search_suffixes                     = []
  enable_device_credential_authentication = false
  enable_netbt                            = false
  exclude_office_ips                      = false
  register_interface_ip_with_dns          = true
  sccm_vpn_boundary_support               = false
  uninstall_protection                    = false

  # Preserve the dashboard's Split Tunnel defaults and private mailto link.
  # The support address differs from owner_email and defaults to empty in
  # the provider. The provider only reads fallback_domains.
  lifecycle {
    ignore_changes = [exclude, include, support_url]
  }
}
