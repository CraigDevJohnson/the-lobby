# Inspection, behind inspect_https. Turning TLS decryption on before the
# certificate is trusted on the phones breaks their HTTPS, so the variable
# flips only after the runbook's certificate-trust step (docs/family-
# devices.md). The certificate stays selected either way: Gateway already
# uses the imported one, so clearing the selection while inspection is off
# would only change a live setting for nothing (and Cloudflare refuses to
# unbind a certificate in use, code 2118). With decryption off, the
# selection decrypts nothing.
#
# Dashboard: Zero Trust > Traffic policies > Traffic settings > Proxy and
# inspection.
resource "cloudflare_zero_trust_gateway_settings" "account" {
  account_id = var.cloudflare_account_id

  settings = {
    activity_log = { enabled = true }
    tls_decrypt  = { enabled = var.inspect_https }
    certificate  = { id = cloudflare_zero_trust_gateway_certificate.gateway.id }

    # A device keeps an answer for its record's TTL, so without a cap an
    # allow that has ended (kids_allows.tf) would keep resolving until then.
    # Five minutes; Cloudflare takes 60 to 36,000 seconds. Both locations
    # inherit the account's cap (locations.tf), so the adults' gets it too.
    max_ttl_secs = 300

    # Declared only so its computed version stays out of the plan: Cloudflare
    # bumps it on every write, and an ignored object would carry the old
    # number into the plan ("inconsistent result after apply"). Its one
    # setting stays as the dashboard has it (ignored below).
    extended_email_matching = { enabled = false }

    # The page a blocked site shows on the kids' iPads (#284), which trust
    # the Gateway root through their profile. Only a DNS block policy that
    # asks for it shows it (rule_settings.block_page_enabled in
    # dns_policies.tf); without it Gateway answers 0.0.0.0 and the browser
    # shows its own connection error. No mailto address: the kids' profile
    # blocks adding Mail accounts, so the link would lead nowhere.
    # suppress_footer hides the details at the foot of the page; they stay.
    #
    # Dashboard: Zero Trust > Reusable components > Custom pages > Gateway
    # block page.
    block_page = {
      enabled         = true
      mode            = "customized_block_page"
      name            = "Blocked by the family filter"
      header_text     = "This site is blocked by the family filter."
      footer_text     = "Ask a parent if you need it for school."
      mailto_address  = ""
      mailto_subject  = ""
      suppress_footer = false

      # The redirect mode's two fields, unused here, written as Cloudflare
      # returns them. Left out they plan as a change on every run.
      include_context = false
      target_uri      = ""
    }
  }

  # The provider reads the whole settings object back from the API, so a
  # setting this root does not declare would otherwise plan as a removal
  # on every run. Everything but the five above stays as the dashboard has
  # it. That includes the block page's logo and background colour, which
  # are the page's look and are set in the dashboard: Cloudflare refuses a
  # customised block page without both ("incomplete custom block page
  # settings"), so they cannot be left out of the request.
  lifecycle {
    ignore_changes = [
      settings.antivirus,
      settings.block_page.background_color,
      settings.block_page.logo_path,
      settings.body_scanning,
      settings.browser_isolation,
      settings.custom_certificate,
      settings.extended_email_matching.enabled,
      settings.fips,
      settings.host_selector,
      settings.inspection,
      settings.protocol_detection,
      settings.sandbox,
    ]
  }
}

# The Gateway proxy toggles live with the device settings, not the gateway
# settings. HTTP policies see nothing until both are on. This resource
# cannot be imported. Its first apply sets the proxies and CA installation.
resource "cloudflare_zero_trust_device_settings" "account" {
  account_id = var.cloudflare_account_id

  gateway_proxy_enabled     = var.inspect_https
  gateway_udp_proxy_enabled = var.inspect_https

  # Turning this off removes the agent-installed root from the Mac's
  # System keychain. The iPhones get their certificate from their profile.
  root_certificate_installation_enabled = true

  # Cloudflare answers with the account's other device settings too. Left
  # undeclared they would plan as removals, which the provider sends as
  # nulls and Cloudflare refuses (code 2024), so they stay as they are.
  lifecycle {
    ignore_changes = [
      disable_for_time,
      external_emergency_signal_enabled,
      external_emergency_signal_fingerprint,
      external_emergency_signal_interval,
      external_emergency_signal_url,
      use_zt_virtual_ip,
    ]
  }
}

# Optional, Craig's call (#40, item 8): lock the agent's switch and keep
# enrolled devices from leaving the organisation. Off by default, so the
# account's default device profile is left as the dashboard has it until
# the agent has run clean for a while. Once on, the root owns the profile:
# the provider gives every switch it does not declare its own default
# (allow_mode_switch false, captive_portal 180, tunnel_protocol "" and so
# on) and sends them all, so read the plan against the dashboard's Default
# profile before applying.
resource "cloudflare_zero_trust_device_default_profile" "lock" {
  count = var.lock_client ? 1 : 0

  account_id       = var.cloudflare_account_id
  switch_locked    = true
  allowed_to_leave = false
}
