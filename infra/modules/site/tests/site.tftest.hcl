# Offline checks on the module. Both providers are mocked, so no account is
# touched and no credentials are needed.

# The providers validate some values at plan time (ARNs, hex ids, policy
# JSON), so those computed attributes get realistic defaults.
mock_provider "aws" {
  mock_data "aws_s3_object" {
    defaults = {
      body         = "[\"one@example.test\", \"two+family@example.test\"]"
      content_type = "application/json"
      version_id   = "test-version"
    }
  }

  mock_data "aws_iam_policy_document" {
    defaults = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  mock_data "aws_caller_identity" {
    defaults = {
      account_id = "123456789012"
    }
  }

  mock_data "aws_region" {
    defaults = {
      region = "us-west-2"
      name   = "us-west-2"
    }
  }

  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::123456789012:role/mock"
    }
  }

  mock_resource "aws_cloudwatch_log_group" {
    defaults = {
      arn = "arn:aws:logs:us-west-2:123456789012:log-group:mock"
    }
  }

  mock_resource "aws_dynamodb_table" {
    defaults = {
      arn = "arn:aws:dynamodb:us-west-2:123456789012:table/mock"
    }
  }

  mock_resource "aws_lambda_function" {
    defaults = {
      arn        = "arn:aws:lambda:us-west-2:123456789012:function:mock"
      invoke_arn = "arn:aws:apigateway:us-west-2:lambda:path/2015-03-31/functions/arn:aws:lambda:us-west-2:123456789012:function:mock/invocations"
      version    = "1"
    }
  }

  mock_resource "aws_lambda_alias" {
    defaults = {
      arn        = "arn:aws:lambda:us-west-2:123456789012:function:mock:live"
      invoke_arn = "arn:aws:apigateway:us-west-2:lambda:path/2015-03-31/functions/arn:aws:lambda:us-west-2:123456789012:function:mock:live/invocations"
    }
  }

  mock_resource "aws_cloudwatch_event_rule" {
    defaults = {
      arn = "arn:aws:events:us-west-2:123456789012:rule/mock"
    }
  }

  mock_resource "aws_apigatewayv2_api" {
    defaults = {
      execution_arn = "arn:aws:execute-api:us-west-2:123456789012:mockapi"
      api_endpoint  = "https://mockapi.execute-api.us-west-2.amazonaws.com"
    }
  }

  mock_resource "aws_acm_certificate" {
    defaults = {
      arn = "arn:aws:acm:us-west-2:123456789012:certificate/mock"
      domain_validation_options = [{
        domain_name           = "dev.craigdevjohnson.com"
        resource_record_name  = "_mock.dev.craigdevjohnson.com."
        resource_record_type  = "CNAME"
        resource_record_value = "_mock.acm-validations.aws."
      }]
    }
  }
}

mock_provider "cloudflare" {
  mock_data "cloudflare_zone" {
    defaults = {
      id = "0123456789abcdef0123456789abcdef"
    }
  }

  # Each application's audience is computed; the Lambda environment tests
  # need a known value.
  mock_resource "cloudflare_zero_trust_access_application" {
    defaults = {
      aud = "mock-aud"
    }
  }

  # The account's identity providers, which infra/bootstrap owns: one
  # One-time PIN provider, as the Access application requires.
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
}

variables {
  environment           = "dev"
  hostname              = "dev.craigdevjohnson.com"
  cloudflare_account_id = "0123456789abcdef0123456789abcdef"
  cloudflare_zone_name  = "craigdevjohnson.com"
  access_team_domain    = "https://example.cloudflareaccess.com"
  origin_secret         = "test-only-not-a-real-secret-0123456789abcdef"
  zip_path              = "tests/fixtures/site.zip"
}

# The API's access log sits in front of the site, so it is the one log the
# site's own loggedPath can't clean. A calendar link's token travels in the
# path and a Member link's secret would too, so the format must name neither
# the path nor the query string, and nothing from the request's body or
# headers beyond the user agent (#28). The requestId stays, so that a line
# here can be read with the site's request log, which carries it as rid.
run "access_log_records_no_path_or_query" {
  command = plan

  assert {
    condition     = !contains(keys(jsondecode(aws_apigatewayv2_stage.default.access_log_settings[0].format)), "path")
    error_message = "The access log format must not record the path: it would carry a calendar link's token (#28)."
  }

  assert {
    condition = length([
      for value in values(jsondecode(aws_apigatewayv2_stage.default.access_log_settings[0].format)) : value
      if can(regex("\\$context\\.(path|queryString|domainName|identity\\.(sourceIp|clientCert))|\\$context\\.authorizer|\\$input\\.|\\$request\\.", value))
    ]) == 0
    error_message = "The access log format must record no path, query string, source address, authorizer claims or request content."
  }

  assert {
    condition     = jsondecode(aws_apigatewayv2_stage.default.access_log_settings[0].format).requestId == "$context.requestId"
    error_message = "The access log must keep requestId, the key that joins it to the site's request log."
  }
}

run "access_app_guards_only_the_signin_path" {
  command = plan

  assert {
    condition     = cloudflare_zero_trust_access_application.signin.domain == "dev.craigdevjohnson.com/signin"
    error_message = "The Access application must be scoped to <hostname>/signin, nothing wider."
  }

  assert {
    condition     = cloudflare_zero_trust_access_application.signin.session_duration == "24h"
    error_message = "Access session duration must be 24h."
  }

  assert {
    condition     = length(cloudflare_zero_trust_access_application.signin.policies) == 1 && cloudflare_zero_trust_access_application.signin.policies[0].decision == "allow"
    error_message = "The Access application must carry exactly one allow policy."
  }

  # Access emails a code to any address; the site's Member check decides who
  # gets a Sign-in session (ADR 0013).
  assert {
    condition     = length(cloudflare_zero_trust_access_application.signin.policies[0].include) == 1 && alltrue([for rule in cloudflare_zero_trust_access_application.signin.policies[0].include : rule.everyone != null])
    error_message = "The sign-in policy must let anyone with an emailed code through, and nothing else, so adding a Member is the whole invite (ADR 0013)."
  }
}

run "access_app_allows_only_the_one_time_pin_provider" {
  command = plan

  assert {
    condition     = length(cloudflare_zero_trust_access_application.signin.allowed_idps) == 1 && contains(cloudflare_zero_trust_access_application.signin.allowed_idps, "11111111-2222-3333-4444-555555555555")
    error_message = "The Access application must allow exactly the account's One-time PIN identity provider, found through the data source (ADR 0008)."
  }
}

run "the_family_devices_page_has_its_own_access_application" {
  command = plan

  assert {
    condition = (
      data.aws_s3_object.admin_list.bucket == "craigdevjohnson-tofu-state-793680745829" &&
      data.aws_s3_object.admin_list.key == "the-lobby/config/admin-emails.json" &&
      output.admin_list_revision == sha256("test-version") &&
      length(cloudflare_zero_trust_access_application.admin) == 1 &&
      [for rule in cloudflare_zero_trust_access_application.admin[0].policies[0].include : rule.email.email] == ["one@example.test", "two+family@example.test"]
    )
    error_message = "The dev application must use exactly the addresses in the shared list."
  }

  assert {
    condition     = length(setintersection(keys(aws_lambda_function.server.environment[0].variables), ["KIDS_DOH_URL", "ADULTS_DOH_URL", "GATEWAY_ROOT_CA_PEM"])) == 0
    error_message = "Unset profile settings must stay out of the Lambda environment."
  }

  assert {
    condition     = cloudflare_zero_trust_access_application.admin[0].domain == "dev.craigdevjohnson.com/admin" && cloudflare_zero_trust_access_application.admin[0].type == "self_hosted"
    error_message = "The /admin application must be scoped to <hostname>/admin, which covers the page and the files under it."
  }

  assert {
    condition     = cloudflare_zero_trust_access_application.admin[0].session_duration == "24h" && cloudflare_zero_trust_access_application.admin[0].app_launcher_visible == false
    error_message = "The /admin application's session is 24h and it stays out of the App Launcher."
  }

  assert {
    condition     = length(cloudflare_zero_trust_access_application.admin[0].policies) == 1 && cloudflare_zero_trust_access_application.admin[0].policies[0].decision == "allow" && length(cloudflare_zero_trust_access_application.admin[0].policies[0].include) == 2 && alltrue([for rule in cloudflare_zero_trust_access_application.admin[0].policies[0].include : rule.everyone == null && rule.email != null])
    error_message = "The /admin application must carry exactly one allow policy naming every admin address and nobody else: the sign-in application's everyone rule must never reach it."
  }

  assert {
    condition     = cloudflare_zero_trust_access_application.admin[0].allowed_idps == toset(["11111111-2222-3333-4444-555555555555"])
    error_message = "The /admin application must allow exactly the account's One-time PIN identity provider (ADR 0008)."
  }

  assert {
    condition     = cloudflare_zero_trust_access_application.signin.domain == "dev.craigdevjohnson.com/signin" && length(cloudflare_zero_trust_access_application.signin.policies[0].include) == 1
    error_message = "The sign-in application must still cover only /signin with its one everyone rule."
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["ACCESS_ADMIN_AUD"] == cloudflare_zero_trust_access_application.admin[0].aud && output.access_admin_aud == cloudflare_zero_trust_access_application.admin[0].aud
    error_message = "The /admin application's audience must reach the Lambda as ACCESS_ADMIN_AUD and the root as access_admin_aud."
  }
}

run "an_updated_list_replaces_all_previous_rules" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "[\"new@example.test\"]", content_type = "application/json", version_id = "v2" }
  }

  assert {
    condition     = output.admin_list_revision == sha256("v2") && [for rule in cloudflare_zero_trust_access_application.admin[0].policies[0].include : rule.email.email] == ["new@example.test"]
    error_message = "A change to the list must leave only the new addresses."
  }
}

run "reject_malformed_admin_list" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "[\"private@example.test\",", content_type = "application/json", version_id = "v2" }
  }

  expect_failures = [cloudflare_zero_trust_access_application.admin]
}

run "reject_empty_admin_list" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "[]", content_type = "application/json", version_id = "v2" }
  }

  expect_failures = [cloudflare_zero_trust_access_application.admin]
}

run "reject_object_admin_list" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "{\"0\":\"private@example.test\"}", content_type = "application/json", version_id = "v2" }
  }

  expect_failures = [cloudflare_zero_trust_access_application.admin]
}

run "reject_mixed_admin_list" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "[\"private@example.test\", null, 42]", content_type = "application/json", version_id = "v2" }
  }

  expect_failures = [cloudflare_zero_trust_access_application.admin]
}

run "reject_duplicate_admin_list" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "[\"private@example.test\", \"Private@example.test\"]", content_type = "application/json", version_id = "v2" }
  }

  expect_failures = [cloudflare_zero_trust_access_application.admin]
}

run "reject_null_admin_list" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "null", content_type = "application/json", version_id = "v2" }
  }

  expect_failures = [cloudflare_zero_trust_access_application.admin]
}

run "reject_invalid_admin_list" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "[\"private@example.test\", \"second@-invalid.test\"]", content_type = "application/json", version_id = "v2" }
  }

  expect_failures = [cloudflare_zero_trust_access_application.admin]
}

run "reject_wrong_type_admin_list" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "[\"private@example.test\"]", content_type = "text/plain", version_id = "v2" }
  }

  expect_failures = [cloudflare_zero_trust_access_application.admin]
}

run "reject_unversioned_admin_list" {
  command = plan

  override_data {
    target = data.aws_s3_object.admin_list
    values = { body = "[\"private@example.test\"]", content_type = "application/json", version_id = "null" }
  }

  expect_failures = [cloudflare_zero_trust_access_application.admin]
}

run "the_profile_settings_reach_the_lambda_when_set" {
  command = plan

  variables {
    kids_doh_url        = "https://kids1234.cloudflare-gateway.com/dns-query"
    adults_doh_url      = "https://adults567.cloudflare-gateway.com/dns-query"
    gateway_root_ca_pem = "-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIBATAKBggqhkjOPQQDAjAaMRgwFgYDVQQDEw9UZXN0IEdhdGV3\n-----END CERTIFICATE-----\n"
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["KIDS_DOH_URL"] == "https://kids1234.cloudflare-gateway.com/dns-query" && aws_lambda_function.server.environment[0].variables["ADULTS_DOH_URL"] == "https://adults567.cloudflare-gateway.com/dns-query"
    error_message = "The two DNS over HTTPS endpoints must reach the Lambda as KIDS_DOH_URL and ADULTS_DOH_URL."
  }

  assert {
    condition     = startswith(aws_lambda_function.server.environment[0].variables["GATEWAY_ROOT_CA_PEM"], "-----BEGIN CERTIFICATE-----")
    error_message = "The Gateway root certificate must reach the Lambda as GATEWAY_ROOT_CA_PEM."
  }
}

run "a_doh_url_must_be_a_gateway_endpoint" {
  command = plan

  variables {
    kids_doh_url   = "https://dns.google/dns-query"
    adults_doh_url = "http://adults567.cloudflare-gateway.com/dns-query"
  }

  expect_failures = [var.kids_doh_url, var.adults_doh_url]
}

run "the_gateway_certificate_must_be_one_pem_certificate" {
  command = plan

  variables {
    gateway_root_ca_pem = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n"
  }

  expect_failures = [var.gateway_root_ca_pem]
}

run "the_gateway_certificate_must_be_pem_at_all" {
  command = plan

  variables {
    gateway_root_ca_pem = "not a certificate"
  }

  expect_failures = [var.gateway_root_ca_pem]
}

run "an_oversized_certificate_is_refused" {
  command = plan

  variables {
    gateway_root_ca_pem = "-----BEGIN CERTIFICATE-----\n${join("", [for i in range(60) : "QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFB\n"])}-----END CERTIFICATE-----\n"
  }

  expect_failures = [var.gateway_root_ca_pem]
}

run "lambda_has_a_concurrency_cap" {
  command = plan

  assert {
    condition     = aws_lambda_function.server.reserved_concurrent_executions == 10
    error_message = "The Lambda must carry the default concurrency cap of 10 (ADR 0002)."
  }

  assert {
    condition     = aws_lambda_function.server.runtime == "provided.al2023" && contains(aws_lambda_function.server.architectures, "arm64")
    error_message = "The Lambda must run the Go binary on provided.al2023, arm64."
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["SITE_BASE_URL"] == "https://dev.craigdevjohnson.com"
    error_message = "SITE_BASE_URL must be https://<hostname>."
  }
}

run "lambda_concurrency_cap_is_a_variable" {
  command = plan

  variables {
    reserved_concurrent_executions = 2
  }

  assert {
    condition     = aws_lambda_function.server.reserved_concurrent_executions == 2
    error_message = "reserved_concurrent_executions must come from the variable."
  }
}

run "hostname_is_a_proxied_cname" {
  command = plan

  assert {
    condition     = cloudflare_dns_record.site[var.hostname].proxied && cloudflare_dns_record.site[var.hostname].type == "CNAME"
    error_message = "The hostname must be a proxied CNAME."
  }

  assert {
    condition     = cloudflare_dns_record.acm_validation["dev.craigdevjohnson.com"].proxied == false && cloudflare_dns_record.acm_validation["dev.craigdevjohnson.com"].name == "_mock.dev.craigdevjohnson.com"
    error_message = "ACM validation records must be DNS only, with the trailing dot trimmed."
  }
}

run "site_table_uses_expires_at_ttl" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.sessions.ttl[0].attribute_name == "expires_at" && aws_dynamodb_table.sessions.ttl[0].enabled == true
    error_message = "Sign-in sessions must expire through the expires_at TTL attribute."
  }

  assert {
    condition     = aws_dynamodb_table.sessions.billing_mode == "PAY_PER_REQUEST" && aws_dynamodb_table.sessions.hash_key == "id"
    error_message = "The site table must be on-demand with hash key id."
  }
}

run "site_table_is_protected_by_default" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.sessions.point_in_time_recovery[0].enabled
    error_message = "The site table must have point-in-time recovery enabled."
  }

  assert {
    condition     = aws_dynamodb_table.sessions.point_in_time_recovery[0].recovery_period_in_days == 35
    error_message = "The site table must keep 35 days of recovery history."
  }

  assert {
    condition     = aws_dynamodb_table.sessions.deletion_protection_enabled
    error_message = "The site table must have deletion protection enabled by default."
  }
}

run "the_site_reads_only_its_own_google_settings" {
  command = plan

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["GOOGLE_PARAMETERS"] == "/the-lobby/dev/google/"
    error_message = "The Lambda must be told where Add to Google Calendar's settings live."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "GoogleSettings"]).actions == toset(["ssm:GetParameters"]) && one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "GoogleSettings"]).resources == toset(["arn:aws:ssm:us-west-2:123456789012:parameter/the-lobby/dev/google/*"])
    error_message = "The site role may read only this environment's Google settings."
  }

  assert {
    condition     = aws_lambda_function.server.timeout == 30
    error_message = "Adding games to Google Calendar needs the Lambda's 30 seconds."
  }
}

# Lobby Admin emails a new Member their invite through Fastmail with the
# SMTP login under this environment's own path (ADR 0014).
run "the_site_reads_only_its_own_smtp_login" {
  command = plan

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["SMTP_PARAMETERS"] == "/the-lobby/dev/smtp/"
    error_message = "The Lambda must be told where the invite email's SMTP login lives."
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["INVITE_FROM"] == "The Lobby <lobby@craigdevjohnson.com>"
    error_message = "The invite must come from The Lobby's own address."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "InviteEmailSettings"]).actions == toset(["ssm:GetParameters"]) && one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "InviteEmailSettings"]).resources == toset(["arn:aws:ssm:us-west-2:123456789012:parameter/the-lobby/dev/smtp/*"])
    error_message = "The site role may read only this environment's SMTP login."
  }
}

run "the_site_reads_only_its_own_wish_settings" {
  command = plan

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["WISH_PARAMETERS"] == "/the-lobby/dev/wish/"
    error_message = "The Lambda must be told where Wish Lists' settings live."
  }

  assert {
    condition     = !contains(keys(aws_lambda_function.server.environment[0].variables), "WISH_BUYER_KEY")
    error_message = "The module must never pass WISH_BUYER_KEY directly to the Lambda."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "WishSettings"]).actions == toset(["ssm:GetParameters"]) && one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "WishSettings"]).resources == toset(["arn:aws:ssm:us-west-2:123456789012:parameter/the-lobby/dev/wish/*"])
    error_message = "The site role may read only this environment's Wish Lists settings."
  }
}

run "production_reads_only_its_own_wish_settings" {
  command = plan

  variables {
    environment = "prod"
    hostname    = "craigdevjohnson.com"
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["WISH_PARAMETERS"] == "/the-lobby/prod/wish/"
    error_message = "Production's Lambda must be told where production's Wish Lists settings live."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "WishSettings"]).actions == toset(["ssm:GetParameters"]) && one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "WishSettings"]).resources == toset(["arn:aws:ssm:us-west-2:123456789012:parameter/the-lobby/prod/wish/*"])
    error_message = "Production's site role may read only production's Wish Lists settings."
  }
}

# Lobby Admin lists the Members and their Sign-in sessions by reading the
# table whole (ADR 0013), and still reaches no other table.
run "the_site_reads_its_own_table_whole" {
  command = plan

  assert {
    condition     = one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "Sessions"]).actions == toset(["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:Scan"]) && one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "Sessions"]).resources == toset([aws_dynamodb_table.sessions.arn])
    error_message = "The site role may read and write its own table, scans included, and no other."
  }
}

run "tool_backends_are_unconnected_by_default" {
  command = plan

  assert {
    condition     = !contains(keys(aws_lambda_function.server.environment[0].variables), "SOCCER_BACKEND_URL") && !contains(keys(aws_lambda_function.server.environment[0].variables), "MINECRAFT_BACKEND_URL") && !contains(keys(aws_lambda_function.server.environment[0].variables), "FOUNDRY_BACKEND_URL")
    error_message = "With no backend set, the Lambda must get no *_BACKEND_URL; the page then says the Tool is unavailable."
  }

  assert {
    condition     = !contains(keys(aws_lambda_function.server.environment[0].variables), "SOCCER_BACKEND_SIGNING") && !contains(keys(aws_lambda_function.server.environment[0].variables), "MINECRAFT_BACKEND_SIGNING") && !contains(keys(aws_lambda_function.server.environment[0].variables), "FOUNDRY_BACKEND_SIGNING")
    error_message = "With no backend set, the Lambda must get no *_BACKEND_SIGNING either."
  }

  assert {
    condition     = length([for s in data.aws_iam_policy_document.server.statement : s if startswith(s.sid, "CallToolBackend")]) == 0
    error_message = "With no backend set, the site role must get no lambda:Invoke* grant."
  }
}

run "connected_backends_reach_the_lambda_and_its_role" {
  command = plan

  variables {
    soccer_backend_url             = "https://soccer0123456789abcdef.lambda-url.us-west-2.on.aws/"
    soccer_backend_function_arn    = "arn:aws:lambda:us-west-2:123456789012:function:soccer-dev-server"
    minecraft_backend_url          = "https://minecraft0123456789abcd.lambda-url.us-west-2.on.aws/"
    minecraft_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:minecraft-family-dev-launcher"
    minecraft_backend_signing      = "lambda"
    foundry_backend_url            = "https://foundry0123456789abcdef.lambda-url.us-west-2.on.aws/"
    foundry_backend_function_arn   = "arn:aws:lambda:us-west-2:123456789012:function:foundry-dev-controller"
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["SOCCER_BACKEND_URL"] == "https://soccer0123456789abcdef.lambda-url.us-west-2.on.aws/" && aws_lambda_function.server.environment[0].variables["MINECRAFT_BACKEND_URL"] == "https://minecraft0123456789abcd.lambda-url.us-west-2.on.aws/" && aws_lambda_function.server.environment[0].variables["FOUNDRY_BACKEND_URL"] == "https://foundry0123456789abcdef.lambda-url.us-west-2.on.aws/"
    error_message = "Each connected backend's URL must reach the Lambda as <TOOL>_BACKEND_URL."
  }

  assert {
    condition     = !contains(keys(aws_lambda_function.server.environment[0].variables), "SOCCER_BACKEND_SIGNING") && aws_lambda_function.server.environment[0].variables["MINECRAFT_BACKEND_SIGNING"] == "lambda" && !contains(keys(aws_lambda_function.server.environment[0].variables), "FOUNDRY_BACKEND_SIGNING")
    error_message = "A signing override must reach the Lambda only when set."
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["SITE_BASE_URL"] == "https://dev.craigdevjohnson.com"
    error_message = "The site's own settings must survive the merge with the backends'."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "CallToolBackendUrls"]).actions == toset(["lambda:InvokeFunctionUrl"])
    error_message = "The site role must be allowed lambda:InvokeFunctionUrl on the backends (ADR 0006)."
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "CallToolBackendsThroughUrlsOnly"]).actions == toset(["lambda:InvokeFunction"])
    error_message = "The site role must be allowed lambda:InvokeFunction on the backends, which a Function URL also needs."
  }

  assert {
    condition     = anytrue([for c in one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "CallToolBackendsThroughUrlsOnly"]).condition : c.test == "Bool" && c.variable == "lambda:InvokedViaFunctionUrl" && length(c.values) == 1 && contains(c.values, "true")])
    error_message = "lambda:InvokeFunction must be limited to calls through the Function URL, or the site could invoke a backend directly."
  }

  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.server.statement : s.resources == toset(["arn:aws:lambda:us-west-2:123456789012:function:soccer-dev-server", "arn:aws:lambda:us-west-2:123456789012:function:minecraft-family-dev-launcher", "arn:aws:lambda:us-west-2:123456789012:function:foundry-dev-controller"]) if startswith(s.sid, "CallToolBackend")])
    error_message = "Both grants must name exactly the connected backends' function ARNs."
  }
}

run "a_backend_url_needs_its_function_arn" {
  command = plan

  variables {
    soccer_backend_url = "https://soccer0123456789abcdef.lambda-url.us-west-2.on.aws/"
  }

  expect_failures = [var.soccer_backend_function_arn]
}

run "a_backend_must_belong_to_this_environment" {
  command = plan

  variables {
    minecraft_backend_url          = "https://minecraft0123456789abcd.lambda-url.us-west-2.on.aws/"
    minecraft_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:minecraft-family-prod-launcher"
  }

  expect_failures = [var.minecraft_backend_function_arn]
}

run "the_foundry_backend_must_belong_to_this_environment" {
  command = plan

  variables {
    foundry_backend_url          = "https://foundry0123456789abcdef.lambda-url.us-west-2.on.aws/"
    foundry_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:foundry-prod-controller"
  }

  expect_failures = [var.foundry_backend_function_arn]
}

run "the_foundry_backend_must_be_the_controller" {
  command = plan

  variables {
    foundry_backend_url          = "https://foundry0123456789abcdef.lambda-url.us-west-2.on.aws/"
    foundry_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:soccer-dev-server"
  }

  expect_failures = [var.foundry_backend_function_arn]
}

run "a_foundry_controller_alias_is_accepted" {
  command = plan

  variables {
    foundry_backend_url          = "https://foundry0123456789abcdef.lambda-url.us-west-2.on.aws/"
    foundry_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:foundry-dev-controller:live"
  }

  assert {
    condition     = contains(one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "CallToolBackendUrls"]).resources, "arn:aws:lambda:us-west-2:123456789012:function:foundry-dev-controller:live")
    error_message = "An alias of the Foundry controller must be accepted and granted."
  }
}

run "no_foundry_campaigns_by_default" {
  command = plan

  assert {
    condition     = !contains(keys(aws_lambda_function.server.environment[0].variables), "FOUNDRY_CAMPAIGNS")
    error_message = "Without a map the Lambda must get no FOUNDRY_CAMPAIGNS."
  }
}

run "foundry_campaigns_reach_the_lambda" {
  command = plan

  variables {
    foundry_campaigns = jsonencode({ test-world = "The Test Campaign", other = "A \"Quoted\" Name" })
    foundry_join_url  = "https://foundry.example.net/join"
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["FOUNDRY_CAMPAIGNS"] == var.foundry_campaigns && aws_lambda_function.server.environment[0].variables["FOUNDRY_JOIN_URL"] == var.foundry_join_url
    error_message = "The campaign map and the join link must both reach the Lambda."
  }
}

run "foundry_campaigns_reject_invalid_json" {
  command = plan

  variables {
    foundry_campaigns = "{"
  }

  expect_failures = [var.foundry_campaigns]
}

run "foundry_campaigns_reject_arrays" {
  command = plan

  variables {
    foundry_campaigns = jsonencode(["An invented name"])
  }

  expect_failures = [var.foundry_campaigns]
}

run "foundry_campaigns_reject_bad_ids" {
  command = plan

  variables {
    foundry_campaigns = jsonencode({ "-invalid" = "An invented name" })
  }

  expect_failures = [var.foundry_campaigns]
}

run "foundry_campaigns_reject_non_string_names" {
  command = plan

  variables {
    foundry_campaigns = jsonencode({ test-world = 12 })
  }

  expect_failures = [var.foundry_campaigns]
}

run "foundry_campaigns_reject_duplicate_ids" {
  command = plan

  variables {
    foundry_campaigns = "{\"test-world\":\"One\",\"test-world\":\"Two\"}"
  }

  expect_failures = [var.foundry_campaigns]
}

run "foundry_campaigns_accept_paired_surrogates_and_literal_backslashes" {
  command = plan

  variables {
    foundry_campaigns = <<-JSON
      {"pair":"\uD83D\udc09","literal":"\\ud800"}
    JSON
  }
}

run "foundry_campaigns_reject_unpaired_surrogates" {
  command = plan

  variables {
    foundry_campaigns = <<-JSON
      {"test-world":"\ud800"}
    JSON
  }

  expect_failures = [var.foundry_campaigns]
}

run "no_foundry_join_page_by_default" {
  command = plan

  assert {
    condition     = !contains(keys(aws_lambda_function.server.environment[0].variables), "FOUNDRY_JOIN_URL")
    error_message = "With no join page set, the Lambda must get no FOUNDRY_JOIN_URL."
  }
}

run "the_foundry_join_page_reaches_the_lambda" {
  command = plan

  variables {
    foundry_join_url = "https://foundry.example.net:30000/join"
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["FOUNDRY_JOIN_URL"] == "https://foundry.example.net:30000/join"
    error_message = "A set join page must reach the Lambda as FOUNDRY_JOIN_URL."
  }

  assert {
    condition     = aws_lambda_function.server.environment[0].variables["SITE_ENV"] == "dev"
    error_message = "The site's own settings must survive the merge with the join page."
  }
}

run "the_foundry_join_page_is_exactly_the_join_page" {
  command = plan

  variables {
    foundry_join_url = "https://foundry.example.net:30000/join?world=x"
  }

  expect_failures = [var.foundry_join_url]
}

run "the_foundry_join_page_needs_a_real_port" {
  command = plan

  variables {
    foundry_join_url = "https://foundry.example.net:99999/join"
  }

  expect_failures = [var.foundry_join_url]
}

run "the_foundry_join_page_is_https" {
  command = plan

  variables {
    foundry_join_url = "http://foundry.example.net:30000/join"
  }

  expect_failures = [var.foundry_join_url]
}

run "a_backend_must_be_in_this_account_and_region" {
  command = plan

  variables {
    soccer_backend_url          = "https://soccer0123456789abcdef.lambda-url.us-west-2.on.aws/"
    soccer_backend_function_arn = "arn:aws:lambda:us-east-1:123456789012:function:soccer-dev-server"
  }

  expect_failures = [var.soccer_backend_function_arn]
}

run "a_backend_must_be_the_function_or_an_alias_not_a_version" {
  command = plan

  variables {
    soccer_backend_url          = "https://soccer0123456789abcdef.lambda-url.us-west-2.on.aws/"
    soccer_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:soccer-dev-server:42"
  }

  expect_failures = [var.soccer_backend_function_arn]
}

run "a_backend_alias_is_granted" {
  command = plan

  variables {
    soccer_backend_url          = "https://soccer0123456789abcdef.lambda-url.us-west-2.on.aws/"
    soccer_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:soccer-dev-server:live"
  }

  assert {
    condition     = one([for s in data.aws_iam_policy_document.server.statement : s if s.sid == "CallToolBackendUrls"]).resources == toset(["arn:aws:lambda:us-west-2:123456789012:function:soccer-dev-server:live"])
    error_message = "An alias ARN must be accepted and granted, since a Function URL may belong to an alias."
  }
}

run "a_backend_url_must_be_a_function_url_in_this_region" {
  command = plan

  variables {
    minecraft_backend_url          = "https://minecraft0123456789abcd.lambda-url.us-east-1.on.aws/"
    minecraft_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:minecraft-family-dev-launcher"
  }

  expect_failures = [var.minecraft_backend_url]
}

run "a_backend_url_must_be_a_function_url_at_all" {
  command = plan

  variables {
    soccer_backend_url          = "https://soccer.example.com/"
    soccer_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:soccer-dev-server"
  }

  expect_failures = [var.soccer_backend_url]
}

# The site appends each route to the URL, which would land inside a query or
# fragment.
run "a_backend_url_has_no_query" {
  command = plan

  variables {
    foundry_backend_url          = "https://foundry0123456789abcdef.lambda-url.us-west-2.on.aws/?stage=x"
    foundry_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:foundry-dev-controller"
  }

  expect_failures = [var.foundry_backend_url]
}

run "a_backend_url_has_no_fragment" {
  command = plan

  variables {
    soccer_backend_url          = "https://soccer0123456789abcdef.lambda-url.us-west-2.on.aws/#x"
    soccer_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:soccer-dev-server"
  }

  expect_failures = [var.soccer_backend_url]
}

# A backend's routes start at its Function URL's root, so a path would put
# every call on a route the backend doesn't have.
run "a_backend_url_has_no_path" {
  command = plan

  variables {
    foundry_backend_url          = "https://foundry0123456789abcdef.lambda-url.us-west-2.on.aws/stage"
    foundry_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:foundry-dev-controller"
  }

  expect_failures = [var.foundry_backend_url]
}

run "a_backend_url_without_its_trailing_slash_is_accepted" {
  command = plan

  variables {
    minecraft_backend_url          = "https://minecraft0123456789abcd.lambda-url.us-west-2.on.aws"
    minecraft_backend_function_arn = "arn:aws:lambda:us-west-2:123456789012:function:minecraft-family-dev-launcher"
  }
}

run "a_signing_override_is_lambda_or_off" {
  command = plan

  variables {
    soccer_backend_signing = "always"
  }

  expect_failures = [var.soccer_backend_signing]
}

# The daily iCloud update (ADR 0015): one rule starts the Lambda's live alias
# once a day with the input the server looks for, and only that rule may.
run "the_daily_icloud_update_runs_once_a_day" {
  command = plan

  assert {
    condition     = aws_cloudwatch_event_rule.icloud_daily.name == "site-dev-icloud-daily" && aws_cloudwatch_event_rule.icloud_daily.schedule_expression == "cron(0 16 * * ? *)"
    error_message = "The rule must be named site-<environment>-icloud-daily, a name the deploy role may manage, and run at 16:00 UTC every day."
  }

  assert {
    condition     = aws_cloudwatch_event_target.icloud_daily.rule == "site-dev-icloud-daily" && aws_cloudwatch_event_target.icloud_daily.arn == aws_lambda_alias.live.arn && jsondecode(aws_cloudwatch_event_target.icloud_daily.input) == { task = "icloud-daily" }
    error_message = "The rule's target must be the Lambda's live alias, with exactly the input the server reads as the daily iCloud update."
  }

  assert {
    condition     = aws_cloudwatch_event_target.google_daily.rule == "site-dev-icloud-daily" && aws_cloudwatch_event_target.google_daily.arn == aws_lambda_alias.live.arn && jsondecode(aws_cloudwatch_event_target.google_daily.input) == { task = "google-daily" }
    error_message = "Google must have its own invocation of the live alias on the daily calendar rule."
  }

  assert {
    condition     = aws_lambda_permission.icloud_daily.principal == "events.amazonaws.com" && aws_lambda_permission.icloud_daily.qualifier == "live" && aws_lambda_permission.icloud_daily.source_arn == aws_cloudwatch_event_rule.icloud_daily.arn
    error_message = "EventBridge may invoke the live alias for this one rule and nothing else."
  }
}

run "no_alarm_without_an_alerts_topic" {
  command = plan

  assert {
    condition = length(concat(
      aws_cloudwatch_log_metric_filter.faults,
      aws_cloudwatch_log_metric_filter.healthy_daily_runs,
      aws_cloudwatch_metric_alarm.faults,
      aws_cloudwatch_metric_alarm.lambda_errors,
      aws_cloudwatch_metric_alarm.lambda_throttles,
      aws_cloudwatch_metric_alarm.daily_runs,
    )) == 0
    error_message = "An environment that sets no alerts topic, as dev does not, must have no alarm and no metric filter for one (#260)."
  }
}

run "every_environment_counts_the_soccer_options" {
  command = plan

  assert {
    condition = (
      aws_cloudwatch_log_metric_filter.soccer_counted.name == "site-dev-soccer-counted" &&
      aws_cloudwatch_log_metric_filter.soccer_counted.log_group_name == "/aws/lambda/site-dev-server" &&
      aws_cloudwatch_log_metric_filter.soccer_counted.pattern == "{ $.msg = \"soccer: counted\" }"
    )
    error_message = "The filter must read the count lines in the site Lambda's log, with or without an alerts topic (#344)."
  }

  assert {
    condition = (
      aws_cloudwatch_log_metric_filter.soccer_counted.metric_transformation[0].namespace == "Lobby/Site/dev" &&
      aws_cloudwatch_log_metric_filter.soccer_counted.metric_transformation[0].name == "SoccerCounted" &&
      aws_cloudwatch_log_metric_filter.soccer_counted.metric_transformation[0].value == "1" &&
      aws_cloudwatch_log_metric_filter.soccer_counted.metric_transformation[0].default_value == null &&
      aws_cloudwatch_log_metric_filter.soccer_counted.metric_transformation[0].dimensions == tomap({ option = "$.option", client = "$.client" })
    )
    error_message = "Each count line must add 1 to SoccerCounted, split by option and calendar app and nothing else. AWS refuses a default value beside dimensions."
  }
}

run "production_alarms_email_the_owner" {
  command = plan

  variables {
    environment     = "prod"
    hostname        = "craigdevjohnson.com"
    alert_topic_arn = "arn:aws:sns:us-west-2:123456789012:alerts"
  }

  assert {
    condition = {
      for alarm in concat(
        aws_cloudwatch_metric_alarm.faults,
        aws_cloudwatch_metric_alarm.lambda_errors,
        aws_cloudwatch_metric_alarm.lambda_throttles,
        aws_cloudwatch_metric_alarm.daily_runs,
      ) :
      alarm.alarm_name => "${alarm.namespace} ${alarm.metric_name}: ${alarm.statistic} ${alarm.comparison_operator} ${alarm.threshold} in ${alarm.evaluation_periods} x ${alarm.period}s, missing ${alarm.treat_missing_data}"
      } == {
      site-prod-faults           = "Lobby/Site/prod Faults: Sum GreaterThanOrEqualToThreshold 3 in 1 x 900s, missing notBreaching"
      site-prod-lambda-errors    = "AWS/Lambda Errors: Sum GreaterThanOrEqualToThreshold 1 in 1 x 300s, missing notBreaching"
      site-prod-lambda-throttles = "AWS/Lambda Throttles: Sum GreaterThanOrEqualToThreshold 1 in 1 x 300s, missing notBreaching"
      site-prod-daily-runs       = "Lobby/Site/prod HealthyDailyRuns: Sum LessThanThreshold 2 in 25 x 3600s, missing breaching"
    }
    error_message = "Production must have exactly these four alarms, with these thresholds and this handling of missing data (#260)."
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.daily_runs[0].datapoints_to_alarm == 25
    error_message = "The daily alarm must need all 25 hours without two healthy runs, so one good hour a day keeps it quiet."
  }

  assert {
    condition     = alltrue([for alarm in [aws_cloudwatch_metric_alarm.lambda_errors[0], aws_cloudwatch_metric_alarm.lambda_throttles[0]] : alarm.dimensions == tomap({ FunctionName = "site-prod-server" })])
    error_message = "The two Lambda alarms must watch the site's own function."
  }

  assert {
    condition = alltrue([
      for alarm in concat(
        aws_cloudwatch_metric_alarm.faults,
        aws_cloudwatch_metric_alarm.lambda_errors,
        aws_cloudwatch_metric_alarm.lambda_throttles,
        aws_cloudwatch_metric_alarm.daily_runs,
      ) :
      alarm.alarm_actions == toset([var.alert_topic_arn]) && alarm.ok_actions == toset([var.alert_topic_arn])
    ])
    error_message = "Every alarm must notify the alerts topic when it fires and when it clears."
  }

  # Each description says: See "<section>" in docs/pipeline.md.
  assert {
    condition = alltrue([
      for alarm in concat(
        aws_cloudwatch_metric_alarm.faults,
        aws_cloudwatch_metric_alarm.lambda_errors,
        aws_cloudwatch_metric_alarm.lambda_throttles,
        aws_cloudwatch_metric_alarm.daily_runs,
      ) :
      strcontains(file("../../../docs/pipeline.md"), "\n### ${regex("See \"([^\"]+)\" in docs/pipeline\\.md\\.$", alarm.alarm_description)[0]}\n")
    ])
    error_message = "Every alarm's description must end with the name of its section in docs/pipeline.md, and that section must exist."
  }

  assert {
    condition = {
      for filter in concat(aws_cloudwatch_log_metric_filter.faults, aws_cloudwatch_log_metric_filter.healthy_daily_runs) :
      filter.name => [filter.log_group_name, filter.pattern, filter.metric_transformation[0].value, filter.metric_transformation[0].default_value]
      } == {
      site-prod-faults             = ["/aws/lambda/site-prod-server", "{ ($.msg = \"request\") && ($.status >= 500) }", "1", "0"]
      site-prod-healthy-daily-runs = ["/aws/lambda/site-prod-server", "{ ($.msg = \"soccer: daily Google update\" || $.msg = \"soccer: daily iCloud update\") && ($.healthy IS TRUE) }", "1", "0"]
    }
    error_message = "The two metric filters must count 5xx request lines and healthy daily runs in the site Lambda's log, and report 0 when other lines arrive."
  }
}

run "the_alerts_topic_must_be_an_sns_topic" {
  command = plan

  variables {
    alert_topic_arn = "arn:aws:sqs:us-west-2:123456789012:alerts"
  }

  expect_failures = [var.alert_topic_arn]
}

run "production_routes_and_access_use_only_the_apex" {
  command = plan

  variables {
    environment = "prod"
    hostname    = "craigdevjohnson.com"
  }

  assert {
    condition = (
      keys(cloudflare_workers_route.busy) == ["craigdevjohnson.com"] &&
      cloudflare_workers_route.busy["craigdevjohnson.com"].pattern == "craigdevjohnson.com/*" &&
      cloudflare_workers_route.busy["craigdevjohnson.com"].script == "site-prod-busy-page" &&
      keys(terraform_data.busy_quota) == ["craigdevjohnson.com"] &&
      alltrue([for route in values(cloudflare_workers_route.bypass) : startswith(route.pattern, "craigdevjohnson.com/") && route.script == null])
    )
    error_message = "Only the apex may use the production Worker and its bypass routes."
  }

  assert {
    condition = (
      [for rule in cloudflare_zero_trust_access_application.admin[0].policies[0].include : rule.email.email] == ["one@example.test", "two+family@example.test"] &&
      aws_lambda_function.server.environment[0].variables["ACCESS_ADMIN_AUD"] == cloudflare_zero_trust_access_application.admin[0].aud
    )
    error_message = "Production must use the same addresses and its own /admin audience."
  }

  assert {
    condition = (
      toset(keys(aws_apigatewayv2_api_mapping.site)) == toset(["craigdevjohnson.com"]) &&
      toset(keys(cloudflare_dns_record.site)) == toset(["craigdevjohnson.com"])
    )
    error_message = "Only the production apex must route to the live HTTP API."
  }

  assert {
    condition = (
      toset([for destination in cloudflare_zero_trust_access_application.signin.destinations : destination.uri]) == toset(["craigdevjohnson.com/signin"]) &&
      toset([for destination in cloudflare_zero_trust_access_application.admin[0].destinations : destination.uri]) == toset(["craigdevjohnson.com/admin"])
    )
    error_message = "The path-scoped Access applications must cover only the production apex."
  }

  assert {
    condition = (
      aws_lambda_function.server.environment[0].variables["SITE_BASE_URL"] == "https://craigdevjohnson.com" &&
      !contains(keys(aws_lambda_function.server.environment[0].variables), "SITE_ALTERNATE_HOSTNAME")
    )
    error_message = "The Lambda must use the apex as its only public address."
  }
}

run "refusals_on_dev" {
  command = plan

  assert {
    condition = (
      cloudflare_workers_script.busy.script_name == "site-dev-busy-page" &&
      cloudflare_workers_script.busy.main_module == "worker.js" &&
      cloudflare_workers_script.busy.content == file("../../../edge/busy-page/worker.js") &&
      !cloudflare_workers_script.busy.logpush && !cloudflare_workers_script.busy.observability.enabled &&
      !cloudflare_workers_script_subdomain.busy.enabled && !cloudflare_workers_script_subdomain.busy.previews_enabled
    )
    error_message = "Ship the checked ES module only on site routes, with no logs, preview URLs or workers.dev hostname."
  }

  assert {
    condition = (
      keys(cloudflare_workers_route.busy) == ["dev.craigdevjohnson.com"] &&
      cloudflare_workers_route.busy["dev.craigdevjohnson.com"].pattern == "dev.craigdevjohnson.com/*" &&
      cloudflare_workers_route.busy["dev.craigdevjohnson.com"].script == "site-dev-busy-page" &&
      toset(keys(terraform_data.busy_quota)) == toset(keys(cloudflare_workers_route.busy))
    )
    error_message = "Only dev should use the dev Worker and set its quota policy."
  }

  assert {
    condition = alltrue([for r in values(cloudflare_workers_route.bypass) :
      r.script == null && startswith(r.pattern, "dev.craigdevjohnson.com/") && endswith(r.pattern, "*") && length(regexall("[*?]", r.pattern)) == 1
    ])
    error_message = "Use host-specific bypass routes with no script. Query patterns or middle wildcards are not valid."
  }

  assert {
    condition = alltrue([for address in [
      "/api/me?x=1", "/assets/site.js", "/healthz", "/signout?confirm=yes", "/cdn-cgi/access/login",
      "/admin/profiles/test.mobileconfig", "/soccer/link/test.ics", "/soccer/link/member/test.ics",
      "/soccer/google/callback", "/favicon.ico", "/favicon.svg", "/apple-touch-icon.png",
      "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/manifest.webmanifest",
    ] : anytrue([for r in values(cloudflare_workers_route.bypass) : startswith("dev.craigdevjohnson.com${address}", trimsuffix(r.pattern, "*"))])])
    error_message = "Each non-page URL must have a more-specific route that bypasses the Worker."
  }

  assert {
    condition = toset([for r in values(cloudflare_workers_route.bypass) : r.pattern]) == toset([
      for prefix in jsondecode(file("../../../edge/busy-page/bypass.json")) : "dev.craigdevjohnson.com${prefix}*"
    ])
    error_message = "The deployed bypasses must be the prefixes checked against the page catalog."
  }
}
