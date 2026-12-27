# Offline checks on the bootstrap root. The provider is mocked, so no
# account is touched and no credentials are needed.

# Policies are built with jsonencode, so they are fully known at plan
# time. The only computed values they use are the OIDC provider ARN and
# the bucket ARN, which get realistic defaults here.
mock_provider "aws" {
  mock_data "aws_iam_openid_connect_provider" {
    defaults = {
      arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"
    }
  }

  mock_resource "aws_s3_bucket" {
    defaults = {
      arn = "arn:aws:s3:::craigdevjohnson-tofu-state-793680745829"
    }
  }

  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::123456789012:role/mock"
    }
  }
}

mock_provider "cloudflare" {
  mock_data "cloudflare_zone" {
    defaults = {
      id = "0123456789abcdef0123456789abcdef"
    }
  }
}

variables {
  budget_email = "budget@example.com"
  api_gateway_api_ids = {
    dev  = "dev0000001"
    prod = "prd0000001"
  }
  origin_secrets = {
    dev  = "test-only-not-a-real-secret-dev-0123456789abcdef"
    prod = "test-only-not-a-real-secret-prod-0123456789abcdef"
  }
}

run "origin_secret_header_is_added_for_every_hostname" {
  command = plan

  assert {
    condition     = cloudflare_ruleset.origin_secret.phase == "http_request_late_transform" && cloudflare_ruleset.origin_secret.kind == "zone"
    error_message = "The header transform must be a zone ruleset in http_request_late_transform."
  }

  assert {
    condition     = [for rule in cloudflare_ruleset.origin_secret.rules : rule.ref] == ["origin_secret_dev", "origin_secret_prod"]
    error_message = "There must be one origin-secret rule per environment (dev and prod), keeping its existing ref."
  }

  assert {
    condition     = cloudflare_ruleset.origin_secret.rules[0].expression == "(http.host in {\"dev.craigdevjohnson.com\"})" && cloudflare_ruleset.origin_secret.rules[1].expression == "(http.host in {\"craigdevjohnson.com\"})"
    error_message = "Dev's rule must add the header on requests to dev.craigdevjohnson.com only, and production's on requests to craigdevjohnson.com only."
  }

  assert {
    condition     = alltrue([for rule in cloudflare_ruleset.origin_secret.rules : rule.action_parameters.headers["X-Origin-Secret"].operation == "set"])
    error_message = "Every rule must set X-Origin-Secret."
  }

  assert {
    condition = nonsensitive(
      cloudflare_ruleset.origin_secret.rules[0].action_parameters.headers["X-Origin-Secret"].value == var.origin_secrets.dev
      && cloudflare_ruleset.origin_secret.rules[1].action_parameters.headers["X-Origin-Secret"].value == var.origin_secrets.prod
    )
    error_message = "Each environment's rule must add that environment's own origin secret, on every one of its hostnames."
  }
}

run "browser_integrity_check_is_off_on_every_hostnames_calendar_links" {
  command = plan

  assert {
    condition     = cloudflare_ruleset.calendar_links.phase == "http_config_settings" && cloudflare_ruleset.calendar_links.kind == "zone"
    error_message = "The calendar link settings must be a zone configuration ruleset (http_config_settings)."
  }

  assert {
    condition     = [for rule in cloudflare_ruleset.calendar_links.rules : rule.ref] == ["calendar_links_bic_off_dev", "calendar_links_bic_off_prod"] && alltrue([for rule in cloudflare_ruleset.calendar_links.rules : rule.action == "set_config" && rule.action_parameters.bic == false])
    error_message = "One rule per environment, keeping its existing ref, must turn Browser Integrity Check off (ADR 0005)."
  }

  assert {
    condition     = cloudflare_ruleset.calendar_links.rules[0].expression == "(http.host in {\"dev.craigdevjohnson.com\"} and starts_with(http.request.uri.path, \"/soccer/link/\"))" && cloudflare_ruleset.calendar_links.rules[1].expression == "(http.host in {\"craigdevjohnson.com\"} and starts_with(http.request.uri.path, \"/soccer/link/\"))"
    error_message = "Dev's rule must match only dev.craigdevjohnson.com/soccer/link/ addresses, and production's only those of craigdevjohnson.com."
  }
}

run "bot_fight_mode_is_off_and_members_sign_in_by_one_time_code" {
  command = plan

  assert {
    condition     = cloudflare_bot_management.zone.fight_mode == false
    error_message = "Bot Fight Mode must be off for the zone (ADR 0005)."
  }

  assert {
    condition     = cloudflare_zero_trust_access_identity_provider.otp.type == "onetimepin"
    error_message = "The one identity provider must be One-time PIN."
  }
}

run "smart_tiered_cache_is_on_for_the_site_zone" {
  command = plan

  assert {
    condition     = cloudflare_tiered_cache.zone.zone_id == data.cloudflare_zone.site.id
    error_message = "Smart Tiered Cache must cover the zone shared by dev and production."
  }

  assert {
    condition     = cloudflare_tiered_cache.zone.value == "on"
    error_message = "Smart Tiered Cache must be on."
  }
}

run "roles_trust_exactly_one_github_subject_each" {
  command = plan

  assert {
    condition     = jsondecode(aws_iam_role.pr_planner.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] == "repo:CraigDevJohnson@42454849/the-lobby@1408231725:pull_request"
    error_message = "The planner must trust only pull requests of CraigDevJohnson/the-lobby."
  }

  assert {
    condition     = jsondecode(aws_iam_role.deployer["dev"].assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] == "repo:CraigDevJohnson@42454849/the-lobby@1408231725:environment:dev"
    error_message = "The dev deployer must trust only the dev GitHub environment."
  }

  assert {
    condition     = jsondecode(aws_iam_role.deployer["prod"].assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] == "repo:CraigDevJohnson@42454849/the-lobby@1408231725:environment:production"
    error_message = "The prod deployer must trust only the production GitHub environment."
  }

  assert {
    condition = alltrue([
      for role in [aws_iam_role.pr_planner, aws_iam_role.deployer["dev"], aws_iam_role.deployer["prod"]] :
      jsondecode(role.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:aud"] == "sts.amazonaws.com"
    ])
    error_message = "Every role must require aud = sts.amazonaws.com."
  }

  assert {
    condition = alltrue([
      for role in [aws_iam_role.pr_planner, aws_iam_role.deployer["dev"], aws_iam_role.deployer["prod"]] :
      length(jsondecode(role.assume_role_policy).Statement) == 1
      && jsondecode(role.assume_role_policy).Statement[0].Action == "sts:AssumeRoleWithWebIdentity"
      && !strcontains(role.assume_role_policy, "StringLike")
      && role.max_session_duration == 3600
    ])
    error_message = "Every role must have one web-identity statement, exact-match conditions and a one-hour session."
  }
}

run "planner_can_only_read" {
  command = plan

  assert {
    condition = alltrue([
      for word in ["Put", "Create", "Delete", "Update"] :
      !strcontains(aws_iam_role_policy.pr_planner_state.policy, word)
    ])
    error_message = "The planner's inline policy must contain no write action."
  }

  assert {
    condition = (
      strcontains(aws_iam_role_policy.pr_planner_state.policy, "/the-lobby/dev/*")
      && !strcontains(aws_iam_role_policy.pr_planner_state.policy, "/the-lobby/*")
    )
    error_message = "The planner must read dev's state, and no other state under the-lobby/."
  }

  assert {
    condition     = length(aws_iam_role_policy.pr_planner_state.policy) + length(aws_iam_role_policy.no_secret_reads["pr-planner"].policy) < 10240
    error_message = "The planner's combined inline policies must fit the 10,240 character quota."
  }

  assert {
    condition     = aws_iam_role_policy_attachment.pr_planner_read_only.policy_arn == "arn:aws:iam::aws:policy/ReadOnlyAccess"
    error_message = "The planner must carry ReadOnlyAccess and nothing broader."
  }
}

run "pipeline_roles_cannot_read_secrets_or_other_environments" {
  command = plan

  assert {
    condition     = toset(keys(aws_iam_role_policy.no_secret_reads)) == toset(["pr-planner", "dev-deployer", "prod-deployer"])
    error_message = "Each of the three pipeline roles must carry the no-secret-reads deny."
  }

  assert {
    condition = alltrue([
      for key, policy in aws_iam_role_policy.no_secret_reads : alltrue([
        for statement in jsondecode(policy.policy).Statement : statement.Effect == "Deny"
      ])
    ])
    error_message = "no-secret-reads must only deny."
  }

  assert {
    condition     = alltrue([for env in ["dev", "prod"] : aws_iam_role_policy_attachment.deployer_read_only[env].policy_arn == "arn:aws:iam::aws:policy/ReadOnlyAccess"])
    error_message = "Both deployers need ReadOnlyAccess for the /admin list."
  }

  # The action lists are pinned whole: dropping one action from any of
  # them would reopen a read (an object version, a function version's
  # environment variables or a log event) with every other check still
  # passing.
  assert {
    condition = alltrue([
      for key, policy in aws_iam_role_policy.no_secret_reads :
      toset(one([for s in jsondecode(policy.policy).Statement : s if s.Sid == "DenySecretAndDataReads"]).Action) == toset([
        "ssm:GetParameter*",
        "secretsmanager:GetSecretValue",
        "secretsmanager:BatchGetSecretValue",
        "dynamodb:GetItem",
        "dynamodb:BatchGetItem",
        "dynamodb:Query",
        "dynamodb:Scan",
        "dynamodb:PartiQLSelect",
        "lambda:ListFunctions",
        "logs:GetLogEvents",
        "logs:FilterLogEvents",
        "logs:GetLogGroupFields",
        "logs:GetLogRecord",
        "logs:ListAnomalies",
        "logs:StartQuery",
        "logs:StopQuery",
        "logs:GetQueryResults",
        "logs:StartLiveTail",
        "logs:StopLiveTail",
        "logs:Unmask",
      ])
    ])
    error_message = "Every pipeline role must be denied SecureString and Secrets Manager values, table items, the function list and CloudWatch log contents."
  }

  assert {
    condition = alltrue([
      for role, policy in aws_iam_role_policy.no_secret_reads :
      one([for s in jsondecode(policy.policy).Statement : s if s.Sid == "DenyOtherStateObjects"]) == {
        Sid    = "DenyOtherStateObjects"
        Effect = "Deny"
        Action = ["s3:GetObject*"]
        NotResource = [
          "arn:aws:s3:::craigdevjohnson-tofu-state-793680745829/the-lobby/${role == "prod-deployer" ? "prod" : "dev"}/*",
          "arn:aws:s3:::craigdevjohnson-tofu-state-793680745829/the-lobby/config/admin-emails.json",
        ]
      }
    ])
    error_message = "Only each role's own state and the exact shared /admin object may escape the object read deny."
  }

  assert {
    condition = alltrue([
      for policy in aws_iam_role_policy.no_secret_reads :
      one([for s in jsondecode(policy.policy).Statement : s if s.Sid == "LimitAdminList"]) == {
        Sid       = "LimitAdminList"
        Effect    = "Deny"
        NotAction = ["s3:GetObject", "s3:GetObjectVersion", "s3:GetObjectTagging"]
        Resource  = ["arn:aws:s3:::craigdevjohnson-tofu-state-793680745829/the-lobby/config/admin-emails.json"]
      }
    ])
    error_message = "All three roles must be denied writes and all but the provider's three reads on the list."
  }

  assert {
    condition = alltrue([
      for key, policy in aws_iam_role_policy.no_secret_reads :
      toset(one([for s in jsondecode(policy.policy).Statement : s if s.Sid == "DenyOtherFunctionSettings"]).Action) == toset([
        "lambda:GetFunction",
        "lambda:GetFunctionConfiguration",
        "lambda:ListVersionsByFunction",
      ])
    ])
    error_message = "Every pipeline role must be denied all three reads that return a function's environment variables, outside its own environment."
  }

  # An outright kms:Decrypt deny would hide a role's own function's
  # environment variables, and every plan would show the function changing.
  assert {
    condition = alltrue([
      for key, policy in aws_iam_role_policy.no_secret_reads : alltrue([
        for statement in jsondecode(policy.policy).Statement :
        !contains(statement.Action, "kms:Decrypt") || statement.Sid == "DenyDecryptExceptThroughLambda"
        if statement.Sid != "LimitAdminList"
      ])
    ])
    error_message = "kms:Decrypt must be denied only by the statement that leaves Lambda's own decryption alone."
  }

  assert {
    condition = alltrue([
      for key, policy in aws_iam_role_policy.no_secret_reads :
      one([for s in jsondecode(policy.policy).Statement : s if s.Sid == "DenyDecryptExceptThroughLambda"]) == {
        Sid       = "DenyDecryptExceptThroughLambda"
        Effect    = "Deny"
        Action    = ["kms:Decrypt"]
        Resource  = ["*"]
        Condition = { StringNotEquals = { "kms:ViaService" = "lambda.us-west-2.amazonaws.com" } }
      }
    ])
    error_message = "Every pipeline role must be denied kms:Decrypt everywhere except through Lambda in us-west-2."
  }

  assert {
    condition = (
      endswith(one(one([for s in jsondecode(aws_iam_role_policy.no_secret_reads["pr-planner"].policy).Statement : s if s.Sid == "DenyOtherFunctionSettings"]).NotResource), ":function:*-dev-*")
      && endswith(one(one([for s in jsondecode(aws_iam_role_policy.no_secret_reads["dev-deployer"].policy).Statement : s if s.Sid == "DenyOtherFunctionSettings"]).NotResource), ":function:*-dev-*")
      && endswith(one(one([for s in jsondecode(aws_iam_role_policy.no_secret_reads["prod-deployer"].policy).Statement : s if s.Sid == "DenyOtherFunctionSettings"]).NotResource), ":function:*-prod-*")
    )
    error_message = "Each role may read the settings (and environment variables) of its own environment's functions only."
  }
}

run "deployers_stay_inside_their_own_environment" {
  command = plan

  assert {
    condition = (
      strcontains(aws_iam_role_policy.deployer_apply["dev"].policy, "site-dev-")
      && !strcontains(aws_iam_role_policy.deployer_apply["dev"].policy, "site-prod-")
      && strcontains(aws_iam_role_policy.deployer_apply["dev"].policy, "/the-lobby/dev/*")
      && !strcontains(aws_iam_role_policy.deployer_apply["dev"].policy, "/the-lobby/prod/")
    )
    error_message = "The dev deployer must reference only site-dev-* resources and the-lobby/dev/* state."
  }

  assert {
    condition = (
      strcontains(aws_iam_role_policy.deployer_apply["prod"].policy, "site-prod-")
      && !strcontains(aws_iam_role_policy.deployer_apply["prod"].policy, "site-dev-")
      && strcontains(aws_iam_role_policy.deployer_apply["prod"].policy, "/the-lobby/prod/*")
      && !strcontains(aws_iam_role_policy.deployer_apply["prod"].policy, "/the-lobby/dev/")
    )
    error_message = "The prod deployer must reference only site-prod-* resources and the-lobby/prod/* state."
  }

  assert {
    condition = anytrue([
      for statement in jsondecode(aws_iam_role_policy.deployer_apply["dev"].policy).Statement :
      try(statement.Condition.StringEquals["iam:PassedToService"], "") == "lambda.amazonaws.com"
      && statement.Action == ["iam:PassRole"]
    ])
    error_message = "PassRole must be limited to Lambda."
  }

  assert {
    condition = alltrue([
      for statement in jsondecode(aws_iam_role_policy.deployer_apply["dev"].policy).Statement :
      statement.Resource != ["*"]
      || statement.Action == ["acm:RequestCertificate"]
      || (statement.Sid == "LogDelivery" && alltrue([
        for action in statement.Action :
        contains([
          "logs:CreateLogDelivery", "logs:GetLogDelivery", "logs:UpdateLogDelivery",
          "logs:DeleteLogDelivery", "logs:ListLogDeliveries", "logs:PutResourcePolicy",
          "logs:DescribeResourcePolicies", "logs:DescribeLogGroups",
        ], action)
      ]))
    ])
    error_message = "Only acm:RequestCertificate and the CloudWatch Logs delivery actions may be granted on every resource."
  }

  assert {
    condition = alltrue([
      for env in keys(aws_iam_role_policy.deployer_apply) :
      alltrue([
        for action in ["logs:CreateLogDelivery", "logs:PutResourcePolicy", "logs:DescribeResourcePolicies", "logs:DescribeLogGroups"] :
        contains(flatten([
          for statement in jsondecode(aws_iam_role_policy.deployer_apply[env].policy).Statement :
          statement.Action if statement.Effect == "Allow"
        ]), action)
      ])
    ])
    error_message = "Each deployer must carry the four actions AWS needs to set up a CloudWatch Logs delivery the first time, or creating an API stage with access logging fails."
  }

  assert {
    condition = alltrue([
      for env in keys(aws_iam_role_policy.deployer_apply) :
      anytrue([
        for statement in jsondecode(aws_iam_role_policy.deployer_apply[env].policy).Statement :
        statement.Sid == "LogDelivery"
        && try(statement.Condition.StringEquals["aws:RequestedRegion"], "") == var.aws_region
      ])
    ])
    error_message = "The log-delivery grant on every resource must be limited to the deployment region."
  }

  assert {
    condition = alltrue([
      for env, settings in local.environments :
      anytrue([
        for statement in jsondecode(aws_iam_role_policy.deployer_apply[env].policy).Statement :
        statement.Sid == "Events"
        && contains(statement.Action, "events:PutRule")
        && contains(statement.Action, "events:PutTargets")
        && statement.Resource == ["arn:aws:events:${var.aws_region}:${var.aws_account_id}:rule/${settings.name_prefix}-*"]
      ])
    ])
    error_message = "Each deployer must be able to manage EventBridge rules named for its own environment, and no others (the daily iCloud update, #103)."
  }

  assert {
    condition = alltrue([
      for env, settings in local.environments :
      [
        for statement in jsondecode(aws_iam_role_policy.deployer_apply[env].policy).Statement : statement
        if contains(["AlarmsNotifyOnlyAlerts", "Alarms", "MetricFilters"], statement.Sid)
        ] == [
        {
          Sid      = "AlarmsNotifyOnlyAlerts"
          Effect   = "Allow"
          Action   = ["cloudwatch:PutMetricAlarm"]
          Resource = ["arn:aws:cloudwatch:us-west-2:793680745829:alarm:${settings.name_prefix}-*"]
          Condition = {
            "ForAllValues:StringEquals" = { "cloudwatch:AlarmActions" = ["arn:aws:sns:us-west-2:793680745829:alerts"] }
          }
        },
        {
          Sid      = "Alarms"
          Effect   = "Allow"
          Action   = ["cloudwatch:DeleteAlarms", "cloudwatch:TagResource", "cloudwatch:UntagResource"]
          Resource = ["arn:aws:cloudwatch:us-west-2:793680745829:alarm:${settings.name_prefix}-*"]
        },
        {
          Sid      = "MetricFilters"
          Effect   = "Allow"
          Action   = ["logs:PutMetricFilter", "logs:DeleteMetricFilter"]
          Resource = ["arn:aws:logs:us-west-2:793680745829:log-group:/aws/lambda/${settings.name_prefix}-*"]
        },
      ]
    ])
    error_message = "Each deployer must be able to manage alarms named for its own environment that notify only the alerts topic, and metric filters on its own Lambda's log group, and no others (#260)."
  }

  assert {
    condition = one([
      for statement in jsondecode(aws_iam_role_policy.deployer_apply["dev"].policy).Statement : statement
      if statement.Sid == "ApiGateway"
      ]) == {
      Sid    = "ApiGateway"
      Effect = "Allow"
      Action = ["apigateway:POST", "apigateway:PUT", "apigateway:PATCH", "apigateway:DELETE"]
      Resource = [
        "arn:aws:apigateway:us-west-2::/apis/dev0000001",
        "arn:aws:apigateway:us-west-2::/apis/dev0000001/*",
        "arn:aws:apigateway:us-west-2::/domainnames/dev.craigdevjohnson.com",
        "arn:aws:apigateway:us-west-2::/domainnames/dev.craigdevjohnson.com/*",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/dev0000001",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/dev0000001/*",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/domainnames/dev.craigdevjohnson.com",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/dev0000001")}",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/dev0000001/")}*",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/domainnames/dev.craigdevjohnson.com")}",
      ]
    }
    error_message = "The dev deployer must write only dev's exact API tree, dev.craigdevjohnson.com's domain tree and corresponding tag resources."
  }

  assert {
    condition = one([
      for statement in jsondecode(aws_iam_role_policy.deployer_apply["prod"].policy).Statement : statement
      if statement.Sid == "ApiGateway"
      ]) == {
      Sid    = "ApiGateway"
      Effect = "Allow"
      Action = ["apigateway:POST", "apigateway:PUT", "apigateway:PATCH", "apigateway:DELETE"]
      Resource = [
        "arn:aws:apigateway:us-west-2::/apis/prd0000001",
        "arn:aws:apigateway:us-west-2::/apis/prd0000001/*",
        "arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com",
        "arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com/*",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/prd0000001",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/prd0000001/*",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/prd0000001")}",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/prd0000001/")}*",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com")}",
      ]
    }
    error_message = "The prod deployer must write only production's exact API tree, the domain tree of craigdevjohnson.com and corresponding tag resources."
  }

  # These assertions inspect the generated IAM document. They do not claim
  # that OpenTofu's mock provider simulates AWS authorization behavior.
  assert {
    condition = (
      aws_iam_role_policy.dev_cannot_change_production_api_gateway.role == aws_iam_role.deployer["dev"].id
      && jsondecode(aws_iam_role_policy.dev_cannot_change_production_api_gateway.policy).Statement == [{
        Sid    = "DenyProductionApiGateway"
        Effect = "Deny"
        Action = ["apigateway:POST", "apigateway:PUT", "apigateway:PATCH", "apigateway:DELETE"]
        Resource = [
          "arn:aws:apigateway:us-west-2::/apis/prd0000001",
          "arn:aws:apigateway:us-west-2::/apis/prd0000001/*",
          "arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com",
          "arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com/*",
          "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/prd0000001",
          "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/prd0000001/*",
          "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com",
          "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/prd0000001")}",
          "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/prd0000001/")}*",
          "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com")}",
        ]
      }]
    )
    error_message = "The dev deployer must be explicitly denied the exact production API, both production domains and corresponding tag resources."
  }

  assert {
    condition = alltrue([
      for env in keys(aws_iam_role_policy.deployer_apply) :
      length(aws_iam_role_policy.deployer_apply[env].policy)
      + length(aws_iam_role_policy.no_secret_reads["${env}-deployer"].policy)
      + (env == "dev" ? length(aws_iam_role_policy.dev_cannot_change_production_api_gateway.policy) : 0) < 10240
    ])
    error_message = "A role's inline policies may hold 10,240 characters in all."
  }
}

run "missing_api_ids_fail_closed" {
  command = plan

  variables {
    api_gateway_api_ids = {}
  }

  assert {
    condition = (
      one([
        for statement in jsondecode(aws_iam_role_policy.deployer_apply["dev"].policy).Statement : statement
        if statement.Sid == "ApiGateway"
        ]).Resource == [
        "arn:aws:apigateway:us-west-2::/apis/not-configured",
        "arn:aws:apigateway:us-west-2::/apis/not-configured/*",
        "arn:aws:apigateway:us-west-2::/domainnames/dev.craigdevjohnson.com",
        "arn:aws:apigateway:us-west-2::/domainnames/dev.craigdevjohnson.com/*",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/not-configured",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/not-configured/*",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/domainnames/dev.craigdevjohnson.com",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/not-configured")}",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/not-configured/")}*",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/domainnames/dev.craigdevjohnson.com")}",
      ]
      && one([
        for statement in jsondecode(aws_iam_role_policy.deployer_apply["prod"].policy).Statement : statement
        if statement.Sid == "ApiGateway"
        ]).Resource == [
        "arn:aws:apigateway:us-west-2::/apis/not-configured",
        "arn:aws:apigateway:us-west-2::/apis/not-configured/*",
        "arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com",
        "arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com/*",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/not-configured",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/apis/not-configured/*",
        "arn:aws:apigateway:us-west-2::/tags/arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/not-configured")}",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/apis/not-configured/")}*",
        "arn:aws:apigateway:us-west-2::/tags/${urlencode("arn:aws:apigateway:us-west-2::/domainnames/craigdevjohnson.com")}",
      ]
    )
    error_message = "An environment with no recorded API id must receive no write grant matching a generated API id."
  }
}

run "unrecorded_replacement_api_ids_fail_closed" {
  command = plan

  assert {
    condition = alltrue([
      for environment, replacement_id in {
        dev  = "new0000001"
        prod = "new0000002"
        } : alltrue([
          for resource in one([
            for statement in jsondecode(aws_iam_role_policy.deployer_apply[environment].policy).Statement : statement
            if statement.Sid == "ApiGateway"
          ]).Resource : !strcontains(resource, replacement_id)
      ])
    ])
    error_message = "A replacement API id must receive no write grant until an administrator records that exact id."
  }
}

run "budget_is_five_dollars_on_the_project_tag" {
  command = plan

  assert {
    condition     = aws_budgets_budget.monthly.limit_amount == "5" && aws_budgets_budget.monthly.limit_unit == "USD"
    error_message = "The budget limit must be 5 USD."
  }

  assert {
    condition     = aws_budgets_budget.monthly.budget_type == "COST" && aws_budgets_budget.monthly.time_unit == "MONTHLY"
    error_message = "The budget must be a monthly cost budget."
  }

  assert {
    condition = anytrue([
      for filter in aws_budgets_budget.monthly.cost_filter :
      filter.name == "TagKeyValue" && filter.values == tolist(["user:project$the-lobby"])
    ])
    error_message = "The budget must filter on the project = the-lobby tag alone, which billing reads. Site is not active for cost allocation."
  }

  assert {
    condition     = toset([for n in aws_budgets_budget.monthly.notification : n.notification_type]) == toset(["ACTUAL", "FORECASTED"])
    error_message = "The budget must alert on both actual and forecasted spend."
  }

  assert {
    condition = alltrue([
      for n in aws_budgets_budget.monthly.notification :
      n.threshold == 100 && n.threshold_type == "PERCENTAGE" && n.comparison_operator == "GREATER_THAN" && n.subscriber_email_addresses == toset([var.budget_email])
    ])
    error_message = "Both alerts must fire above 100% and go to budget_email."
  }

}

run "deployers_can_only_create_bounded_roles" {
  command = plan

  assert {
    condition = alltrue([
      for env in keys(aws_iam_role_policy.deployer_apply) :
      strcontains(aws_iam_role_policy.deployer_apply[env].policy, "iam:PermissionsBoundary")
      && strcontains(aws_iam_role_policy.deployer_apply[env].policy, "iam:DeleteRolePermissionsBoundary")
    ])
    error_message = "Each deployer must create roles only with the site boundary, and must be denied removing it."
  }

  assert {
    condition = alltrue([
      for env, policy in aws_iam_policy.site_boundary :
      policy.name == "the-lobby-site-boundary-${env}"
      && !strcontains(policy.policy, "\"*\"")
      && strcontains(policy.policy, "site-${env}-")
      && !strcontains(policy.policy, env == "dev" ? "site-prod-" : "site-dev-")
    ])
    error_message = "Each environment's boundary must name only that environment's resources and never allow everything."
  }
}
