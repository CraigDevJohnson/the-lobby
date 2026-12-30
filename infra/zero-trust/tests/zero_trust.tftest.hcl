# Offline checks on the family Gateway configuration. The provider is
# mocked, so no account is touched and no credentials are needed.

mock_provider "cloudflare" {
  # The account's identity providers, which infra/bootstrap owns: one
  # One-time PIN provider, as the enrollment application requires.
  mock_data "cloudflare_zero_trust_access_identity_providers" {
    defaults = {
      # Every attribute of the element type has to be present in a mock.
      result = [
        {
          id                      = "11111111-2222-3333-4444-555555555555"
          name                    = "One-time PIN"
          type                    = "onetimepin"
          config                  = null
          read_only               = null
          saml_certificate_set    = null
          saml_certificate_set_id = null
          scim_config             = null
        }
      ]
    }
  }

  # Both locations get the same mock id and subdomain; the tests check
  # shapes, not which of the two a value came from.
  mock_resource "cloudflare_zero_trust_dns_location" {
    defaults = {
      id            = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
      doh_subdomain = "mocksubdomain"
    }
  }

  mock_resource "cloudflare_zero_trust_list" {
    defaults = {
      id = "12345678-1234-1234-1234-123456789abc"
    }
  }

  mock_resource "cloudflare_zero_trust_gateway_certificate" {
    defaults = {
      id             = "99999999-8888-7777-6666-555555555555"
      certificate    = "-----BEGIN CERTIFICATE-----\nMOCK\n-----END CERTIFICATE-----\n"
      binding_status = "available"
      in_use         = false
    }
  }
}

variables {
  enrollment_emails      = ["other@example.test", "owner@example.test"]
  do_not_inspect_app_ids = []
  owner_email            = "owner@example.test"
}

run "two_dns_locations_over_https_only" {
  command = plan

  assert {
    condition     = toset([for l in cloudflare_zero_trust_dns_location.location : l.name]) == toset(["Kids", "Adults"])
    error_message = "There must be exactly the Kids and Adults locations."
  }

  assert {
    condition     = alltrue([for l in cloudflare_zero_trust_dns_location.location : l.client_default == false])
    error_message = "Neither location may be the account's default: an existing default is left alone."
  }

  assert {
    condition     = alltrue([for l in cloudflare_zero_trust_dns_location.location : l.endpoints.doh.enabled == true && l.endpoints.doh.require_token == false])
    error_message = "Each location must answer DNS over HTTPS without a token, which is what a device profile can use."
  }

  assert {
    condition     = alltrue([for l in cloudflare_zero_trust_dns_location.location : l.endpoints.dot.enabled == false && l.endpoints.ipv4.enabled == false && l.endpoints.ipv6.enabled == false])
    error_message = "DoT, IPv4 and IPv6 endpoints stay off: a phone on cellular has no fixed source network."
  }

  assert {
    condition     = alltrue([for l in cloudflare_zero_trust_dns_location.location : l.max_ttl.mode == "inherit" && length(l.networks) == 0 && length(l.endpoints.doh.networks) == 0 && length(l.endpoints.dot.networks) == 0 && length(l.endpoints.ipv6.networks) == 0])
    error_message = "networks, max_ttl and each endpoint's networks must be set in the config: provider 5.x cannot create a location while any of them is unknown (Value Conversion Error)."
  }

  assert {
    condition     = output.kids_doh_url == "https://mocksubdomain.cloudflare-gateway.com/dns-query" && output.adults_doh_url == "https://mocksubdomain.cloudflare-gateway.com/dns-query"
    error_message = "The DoH outputs must be https://<doh_subdomain>.cloudflare-gateway.com/dns-query, the form internal/profile accepts."
  }
}

run "dns_policies_are_scoped_to_their_location_and_ordered" {
  command = plan

  assert {
    condition = alltrue([
      for p in [
        cloudflare_zero_trust_gateway_policy.kids_block_content,
        cloudflare_zero_trust_gateway_policy.kids_block_security,
        cloudflare_zero_trust_gateway_policy.kids_safesearch,
        cloudflare_zero_trust_gateway_policy.kids_youtube_restricted,
        cloudflare_zero_trust_gateway_policy.adults_block_security,
        cloudflare_zero_trust_gateway_policy.kids_block_private_relay,
      ] : p.filters == tolist(["dns"]) && p.enabled == true && strcontains(p.traffic, "dns.location in {\"aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\"}")
    ])
    error_message = "Every DNS policy must be a dns filter scoped to a location with the Location selector."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.kids_block_content.action == "block" && startswith(cloudflare_zero_trust_gateway_policy.kids_block_content.traffic, "any(dns.content_category[*] in {2 8}) and ")
    error_message = "The kids content policy must block Adult Themes (2) and Gambling (8)."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.kids_block_security.action == "block" && startswith(cloudflare_zero_trust_gateway_policy.kids_block_security.traffic, "any(dns.security_category[*] in {117 131 68}) and ")
    error_message = "The kids security policy must block Anonymizer (68), Malware (117) and Phishing (131)."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.kids_safesearch.action == "safesearch" && cloudflare_zero_trust_gateway_policy.kids_youtube_restricted.action == "ytrestricted"
    error_message = "The kids location must enforce SafeSearch and YouTube Restricted Mode."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.adults_block_security.action == "block" && startswith(cloudflare_zero_trust_gateway_policy.adults_block_security.traffic, "any(dns.security_category[*] in {117 131}) and ")
    error_message = "The adults policy must block Malware (117) and Phishing (131) only."
  }

  assert {
    condition = length(distinct([
      cloudflare_zero_trust_gateway_policy.kids_block_content.precedence,
      cloudflare_zero_trust_gateway_policy.kids_block_security.precedence,
      cloudflare_zero_trust_gateway_policy.kids_safesearch.precedence,
      cloudflare_zero_trust_gateway_policy.kids_youtube_restricted.precedence,
      cloudflare_zero_trust_gateway_policy.adults_block_security.precedence,
      cloudflare_zero_trust_gateway_policy.kids_allow_list.precedence,
      cloudflare_zero_trust_gateway_policy.kids_allow_for_an_hour.precedence,
      cloudflare_zero_trust_gateway_policy.kids_block_private_relay.precedence,
    ])) == 8
    error_message = "Every DNS policy needs its own explicit precedence."
  }
}

run "the_kids_allows_run_before_every_kids_policy" {
  command = plan

  # An id of its own for Kids, so a policy scoped to Adults fails here.
  override_resource {
    target = cloudflare_zero_trust_dns_location.location["kids"]
    values = {
      id = "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee"
    }
  }

  assert {
    condition     = cloudflare_zero_trust_list.kids_allowed.name == "Kids allowed" && cloudflare_zero_trust_list.kids_allowed.type == "DOMAIN"
    error_message = "The second adult edits a list of domains named Kids allowed, the name the guide gives."
  }

  assert {
    condition = alltrue([
      for p in [
        cloudflare_zero_trust_gateway_policy.kids_allow_list,
        cloudflare_zero_trust_gateway_policy.kids_allow_for_an_hour,
      ] : p.action == "allow" && p.filters == tolist(["dns"]) && endswith(p.traffic, ") and dns.location in {\"bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee\"}")
    ])
    error_message = "Both allow policies must be dns allows scoped to the Kids location."
  }

  assert {
    condition = max(
      cloudflare_zero_trust_gateway_policy.kids_allow_list.precedence,
      cloudflare_zero_trust_gateway_policy.kids_allow_for_an_hour.precedence,
      ) < min(
      cloudflare_zero_trust_gateway_policy.kids_block_content.precedence,
      cloudflare_zero_trust_gateway_policy.kids_block_security.precedence,
      cloudflare_zero_trust_gateway_policy.kids_safesearch.precedence,
      cloudflare_zero_trust_gateway_policy.kids_youtube_restricted.precedence,
    )
    error_message = "Both allow policies must run before every kids' policy: Gateway stops at the first Allow or Block that matches."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.kids_allow_list.enabled == true && startswith(cloudflare_zero_trust_gateway_policy.kids_allow_list.traffic, "any(dns.domains[*] in $12345678-1234-1234-1234-123456789abc) and ")
    error_message = "The list policy must be on and match the domains on the Kids allowed list."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.kids_allow_for_an_hour.enabled == false && cloudflare_zero_trust_gateway_policy.kids_allow_for_an_hour.expiration.duration == 60
    error_message = "The timed policy must start off, with a duration of 60 minutes."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_settings.account.settings.max_ttl_secs == 300
    error_message = "DNS answers must be capped at 300 seconds, so an allow that has ended stops resolving within five minutes."
  }
}

run "kids_block_policies_show_the_family_block_page" {
  command = plan

  assert {
    condition = alltrue([
      for p in [
        cloudflare_zero_trust_gateway_policy.kids_block_content,
        cloudflare_zero_trust_gateway_policy.kids_block_security,
      ] : p.action == "block" && p.rule_settings.block_page_enabled == true && length(trimspace(p.rule_settings.block_reason)) > 0
    ])
    error_message = "Every kids' block policy must enable the block page and give a reason, so a blocked site does not look like a broken network (#284)."
  }

  assert {
    condition = alltrue([
      for p in [
        cloudflare_zero_trust_gateway_policy.kids_safesearch,
        cloudflare_zero_trust_gateway_policy.kids_youtube_restricted,
        cloudflare_zero_trust_gateway_policy.adults_block_security,
      ] : p.rule_settings == null
    ])
    error_message = "Only the kids' block policies carry rule settings: the block page is settable only on a DNS block, and the adults' policy stays as it was."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_settings.account.settings.block_page.enabled == true && cloudflare_zero_trust_gateway_settings.account.settings.block_page.mode == "customized_block_page"
    error_message = "The account's block page must be on, as Cloudflare's own page with the family's text."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_settings.account.settings.block_page.header_text == "This site is blocked by the family filter." && cloudflare_zero_trust_gateway_settings.account.settings.block_page.footer_text == "Ask a parent if you need it for school."
    error_message = "The block page must say who blocked the site and whom to ask."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_settings.account.settings.block_page.mailto_address == ""
    error_message = "The block page must carry no mailto link: the kids' profile blocks adding Mail accounts."
  }
}

run "private_relay_cannot_carry_safari_past_the_kids_filter" {
  command = plan

  # An id of its own for Kids, so a policy scoped to Adults fails here.
  override_resource {
    target = cloudflare_zero_trust_dns_location.location["kids"]
    values = {
      id = "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee"
    }
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.kids_block_private_relay.action == "block" && cloudflare_zero_trust_gateway_policy.kids_block_private_relay.traffic == "any(dns.domains[*] in {\"mask.icloud.com\" \"mask-h2.icloud.com\"}) and dns.location in {\"bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee\"}"
    error_message = "The Kids location must block the two names Apple gives for turning Private Relay off on a network."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.kids_block_private_relay.rule_settings == null
    error_message = "The Private Relay block must not show the block page: the page's answer is an address, and Relay goes on when it gets one."
  }

  assert {
    condition = cloudflare_zero_trust_gateway_policy.kids_block_private_relay.precedence < min(
      cloudflare_zero_trust_gateway_policy.kids_allow_list.precedence,
      cloudflare_zero_trust_gateway_policy.kids_allow_for_an_hour.precedence,
    )
    error_message = "The Private Relay block must run before the kids' allows, so allowing icloud.com cannot bring Relay back."
  }
}

run "only_cloudflares_app_list_is_exempt_by_default" {
  command = plan

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.do_not_inspect_known.action == "off" && cloudflare_zero_trust_gateway_policy.do_not_inspect_known.filters == tolist(["http"]) && cloudflare_zero_trust_gateway_policy.do_not_inspect_known.traffic == "any(app.type.ids[*] in {16})"
    error_message = "The known apps policy must cover Cloudflare's Do Not Inspect application type (16)."
  }

  assert {
    condition     = length(cloudflare_zero_trust_gateway_policy.do_not_inspect_named) == 0
    error_message = "With no apps named, there must be no named apps policy."
  }
}

run "named_apps_get_their_own_do_not_inspect_policy" {
  command = plan

  variables {
    do_not_inspect_app_ids = [1245, 505]
  }

  assert {
    condition     = length(cloudflare_zero_trust_gateway_policy.do_not_inspect_named) == 1 && cloudflare_zero_trust_gateway_policy.do_not_inspect_named[0].action == "off" && cloudflare_zero_trust_gateway_policy.do_not_inspect_named[0].filters == tolist(["http"])
    error_message = "Named apps must get one Do Not Inspect http policy."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.do_not_inspect_named[0].traffic == "any(app.hosts_ids[*] in {1245 505}) or any(app.supports_ids[*] in {1245 505})"
    error_message = "The named policy must match the apps' hostnames and support hostnames by id, as Cloudflare's docs require for Terraform-written Do Not Inspect policies."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.do_not_inspect_named[0].precedence > cloudflare_zero_trust_gateway_policy.do_not_inspect_known.precedence
    error_message = "Cloudflare's app list must run before the household's named apps."
  }
}

run "the_dev_bypass_is_limited_to_macos" {
  command = plan

  # An id of its own for this list, so a policy on Kids allowed fails here.
  override_resource {
    target = cloudflare_zero_trust_list.dev_tls_inspection_bypass
    values = {
      id = "87654321-4321-4321-4321-cba987654321"
    }
  }

  assert {
    condition     = cloudflare_zero_trust_list.dev_tls_inspection_bypass.name == "Dev TLS Inspection Bypass" && cloudflare_zero_trust_list.dev_tls_inspection_bypass.type == "DOMAIN"
    error_message = "The Owner edits a list of domains named Dev TLS Inspection Bypass, the name the guide gives."
  }

  assert {
    condition     = cloudflare_zero_trust_list.dev_tls_inspection_bypass.items == null
    error_message = "The list's domains stay in the dashboard, out of this public repository."
  }

  assert {
    condition = (
      cloudflare_zero_trust_gateway_policy.do_not_inspect_dev.enabled &&
      cloudflare_zero_trust_gateway_policy.do_not_inspect_dev.action == "off" &&
      cloudflare_zero_trust_gateway_policy.do_not_inspect_dev.filters == tolist(["http"]) &&
      cloudflare_zero_trust_gateway_policy.do_not_inspect_dev.precedence == 1
    )
    error_message = "The development bypass must be an enabled HTTP Do Not Inspect policy at precedence 1."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.do_not_inspect_dev.traffic == "any(http.conn.domains[*] in $87654321-4321-4321-4321-cba987654321)"
    error_message = "The development bypass must match the domains on the Dev TLS Inspection Bypass list."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_policy.do_not_inspect_dev.identity == "device.os.type == \"mac\""
    error_message = "The development bypass must cover macOS only, or the iPhones skip inspection on those domains too."
  }
}

run "the_family_do_not_inspect_policies_cover_every_device" {
  command = plan

  variables {
    do_not_inspect_app_ids = [1245]
  }

  # The mock makes up a random word for a field the policy leaves out, so
  # look for the selectors rather than for an empty field.
  assert {
    condition = alltrue([
      for p in [
        cloudflare_zero_trust_gateway_policy.do_not_inspect_known,
        cloudflare_zero_trust_gateway_policy.do_not_inspect_named[0],
      ] : !strcontains(p.identity, "device.") && !strcontains(p.device_posture, "device_posture.")
    ])
    error_message = "The known and named app exceptions must apply on both macOS and iOS."
  }
}

run "the_owners_profile_matches_the_owner_and_can_switch_mode" {
  command = plan

  assert {
    condition     = cloudflare_zero_trust_device_custom_profile.owner.match == "identity.email matches \"${var.owner_email}\""
    error_message = "The profile must match owner_email alone so it covers the Owner's iPhone as well as the Mac."
  }

  assert {
    condition = (
      cloudflare_zero_trust_device_custom_profile.owner.enabled &&
      cloudflare_zero_trust_device_custom_profile.owner.service_mode_v2.mode == "warp" &&
      cloudflare_zero_trust_device_custom_profile.owner.tunnel_protocol == "masque"
    )
    error_message = "The Owner's profile must default to the full tunnel over MASQUE."
  }

  assert {
    condition     = cloudflare_zero_trust_device_custom_profile.owner.switch_locked && cloudflare_zero_trust_device_custom_profile.owner.allow_mode_switch
    error_message = "The Owner must be able to switch to DNS only while the agent stays locked on."
  }
}

run "a_tagged_owner_address_matches_literally" {
  command = plan

  variables {
    enrollment_emails = ["owner+mac@example.test", "other@example.test"]
    owner_email       = "owner+mac@example.test"
  }

  assert {
    condition     = cloudflare_zero_trust_device_custom_profile.owner.match == "identity.email == \"owner+mac@example.test\""
    error_message = "A plus sign in the Owner's address must match a literal plus sign."
  }
}

run "the_owner_profile_cannot_select_another_enrolled_adult" {
  command = plan

  variables {
    enrollment_emails = ["owner@example.test", "coowner@example-test.test"]
  }

  assert {
    condition     = cloudflare_zero_trust_device_custom_profile.owner.match == "identity.email == \"owner@example.test\""
    error_message = "If the dashboard pattern matches another enrolled address, use literal equality."
  }
}

run "the_agent_installs_the_gateway_certificate" {
  command = plan

  assert {
    condition     = cloudflare_zero_trust_device_settings.account.root_certificate_installation_enabled == true
    error_message = "The agent must install the Gateway certificate in the Mac's System keychain."
  }
}

run "enrollment_allows_the_adults_by_one_time_code" {
  command = plan

  assert {
    condition     = cloudflare_zero_trust_access_application.enrollment.type == "warp"
    error_message = "Device enrollment permissions are an Access application of type warp."
  }

  assert {
    condition     = length(cloudflare_zero_trust_access_application.enrollment.policies) == 1 && cloudflare_zero_trust_access_application.enrollment.policies[0].decision == "allow"
    error_message = "The enrollment application must carry exactly one allow policy."
  }

  assert {
    condition     = length(cloudflare_zero_trust_access_application.enrollment.policies[0].include) == length(var.enrollment_emails)
    error_message = "Every enrollment address must appear in the policy."
  }

  assert {
    condition     = cloudflare_zero_trust_access_application.enrollment.allowed_idps == toset(["11111111-2222-3333-4444-555555555555"])
    error_message = "Enrollment must allow exactly the account's One-time PIN identity provider, found through the data source (ADR 0008)."
  }
}

run "inspection_is_off_until_asked" {
  command = plan

  assert {
    condition     = cloudflare_zero_trust_gateway_certificate.gateway.activate == null
    error_message = "activate stays unset: true makes every update ask Cloudflare to activate a certificate Gateway is using, which it refuses (code 2118), and false would deactivate it."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_settings.account.settings.tls_decrypt.enabled == false && cloudflare_zero_trust_gateway_settings.account.settings.certificate.id == "99999999-8888-7777-6666-555555555555"
    error_message = "By default TLS decryption is off, and the Gateway certificate Gateway already uses stays selected."
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_settings.account.settings.activity_log.enabled == true
    error_message = "The Gateway activity log stays on: it is the one log every device writes to."
  }

  assert {
    condition     = cloudflare_zero_trust_device_settings.account.gateway_proxy_enabled == false && cloudflare_zero_trust_device_settings.account.gateway_udp_proxy_enabled == false
    error_message = "By default the Gateway proxy is off on TCP and UDP."
  }

  assert {
    condition     = length(cloudflare_zero_trust_device_default_profile.lock) == 0
    error_message = "By default the device profile is left alone."
  }
}

run "inspection_follows_the_variable" {
  command = plan

  variables {
    inspect_https = true
  }

  assert {
    condition     = cloudflare_zero_trust_gateway_settings.account.settings.tls_decrypt.enabled == true && cloudflare_zero_trust_gateway_settings.account.settings.certificate.id == "99999999-8888-7777-6666-555555555555"
    error_message = "With inspect_https, TLS decryption is on and the Gateway certificate is selected for it."
  }

  assert {
    condition     = cloudflare_zero_trust_device_settings.account.gateway_proxy_enabled == true && cloudflare_zero_trust_device_settings.account.gateway_udp_proxy_enabled == true
    error_message = "With inspect_https, the Gateway proxy is on for TCP and UDP."
  }
}

run "the_client_lock_is_optional" {
  command = plan

  variables {
    lock_client = true
  }

  assert {
    condition     = length(cloudflare_zero_trust_device_default_profile.lock) == 1 && cloudflare_zero_trust_device_default_profile.lock[0].switch_locked == true && cloudflare_zero_trust_device_default_profile.lock[0].allowed_to_leave == false
    error_message = "With lock_client, the default device profile locks the switch and keeps devices in the organisation."
  }
}

run "enrollment_needs_at_least_one_address" {
  command = plan

  variables {
    enrollment_emails = []
  }

  expect_failures = [var.enrollment_emails]
}

run "enrollment_addresses_are_email_addresses" {
  command = plan

  variables {
    enrollment_emails = ["not an address"]
  }

  expect_failures = [var.enrollment_emails]
}

run "the_owner_address_is_an_email_address" {
  command = plan

  variables {
    owner_email = "not an address"
  }

  expect_failures = [var.owner_email]
}

run "app_ids_are_positive_whole_numbers" {
  command = plan

  variables {
    do_not_inspect_app_ids = [0, 12.5]
  }

  expect_failures = [var.do_not_inspect_app_ids]
}
