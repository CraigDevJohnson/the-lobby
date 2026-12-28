# The site's Go server. One function, one published version, one alias.

resource "aws_cloudwatch_log_group" "server" {
  name              = "/aws/lambda/${local.name}-server"
  retention_in_days = var.log_retention_days
}

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "server" {
  name                 = "${local.name}-server"
  assume_role_policy   = data.aws_iam_policy_document.lambda_assume.json
  permissions_boundary = var.permissions_boundary_arn
}

# The account and region this environment deploys into, which a Tool
# backend must share: the site permissions boundary grants calls nowhere
# else, and the Go server signs requests for its own region.
data "aws_caller_identity" "current" {}

data "aws_region" "current" {}

data "aws_iam_policy_document" "server" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.server.arn}:*"]
  }

  # Lobby Admin (ADR 0013), daily calendar updates (ADRs 0015 and 0018)
  # and Wish Lists (ADR 0019) need to scan the site table.
  statement {
    sid = "Sessions"
    actions = [
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:Query",
      "dynamodb:Scan",
    ]
    resources = [aws_dynamodb_table.sessions.arn]
  }

  # Add to Google Calendar's client ID, client secret and token key (#52),
  # SecureStrings Craig writes. The account's aws/ssm key decrypts them for
  # any principal reading through SSM, so no KMS grant is needed.
  statement {
    sid       = "GoogleSettings"
    actions   = ["ssm:GetParameters"]
    resources = ["arn:aws:ssm:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:parameter${local.google_parameters}*"]
  }

  # The Fastmail SMTP username and app password for the invite email
  # (ADR 0014) and the daily iCloud update's email about a moved game
  # (ADR 0017), SecureStrings Craig writes, decrypted the same way.
  statement {
    sid       = "InviteEmailSettings"
    actions   = ["ssm:GetParameters"]
    resources = ["arn:aws:ssm:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:parameter${local.smtp_parameters}*"]
  }

  # Wish Lists' buyer key (#466), a SecureString Craig writes, decrypted the
  # same way.
  statement {
    sid       = "WishSettings"
    actions   = ["ssm:GetParameters"]
    resources = ["arn:aws:ssm:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:parameter${local.wish_parameters}*"]
  }

  # Calling the connected Tool backends' Function URLs with signed requests
  # (ADR 0006), within what the site permissions boundary allows. AWS needs
  # lambda:InvokeFunction alongside InvokeFunctionUrl for a Function URL,
  # and the condition keeps it to calls through the URL: without it this
  # same-account grant would also let the site invoke the backend directly.
  dynamic "statement" {
    for_each = length(local.backend_function_arns) > 0 ? { backends = local.backend_function_arns } : {}

    content {
      sid       = "CallToolBackendUrls"
      actions   = ["lambda:InvokeFunctionUrl"]
      resources = statement.value
    }
  }

  dynamic "statement" {
    for_each = length(local.backend_function_arns) > 0 ? { backends = local.backend_function_arns } : {}

    content {
      sid       = "CallToolBackendsThroughUrlsOnly"
      actions   = ["lambda:InvokeFunction"]
      resources = statement.value

      condition {
        test     = "Bool"
        variable = "lambda:InvokedViaFunctionUrl"
        values   = ["true"]
      }
    }
  }
}

resource "aws_iam_role_policy" "server" {
  name   = "${local.name}-server"
  role   = aws_iam_role.server.id
  policy = data.aws_iam_policy_document.server.json
}

resource "aws_lambda_function" "server" {
  function_name = "${local.name}-server"
  role          = aws_iam_role.server.arn

  filename         = var.zip_path
  source_code_hash = filebase64sha256(var.zip_path)
  handler          = "bootstrap"
  runtime          = "provided.al2023"
  architectures    = ["arm64"]

  memory_size = 256
  # Most answers have 8 seconds (internal/app); adding games to Google
  # Calendar has 25, and adding a Member, who is emailed their invite, 20,
  # inside API Gateway's 30. The daily iCloud update (schedule.tf) stops
  # itself at 25 as well, its email about a moved game included (ADR 0017):
  # Lambda runs a scheduled run that times out twice more, so the update has
  # to end by itself inside these 30.
  timeout                        = 30
  reserved_concurrent_executions = var.reserved_concurrent_executions
  publish                        = true

  # The Tool backends' addresses and signing overrides join the site's own
  # settings when a backend is connected (locals.tf), Foundry's join page
  # when it is set, and the family devices page's audience and profile
  # settings when they are (ADR 0010).
  environment {
    variables = merge({
      SITE_ENV           = var.environment
      SITE_BASE_URL      = local.base_url
      ACCESS_TEAM_DOMAIN = var.access_team_domain
      ACCESS_AUD         = cloudflare_zero_trust_access_application.signin.aud
      ORIGIN_SECRET      = var.origin_secret
      SESSIONS_TABLE     = aws_dynamodb_table.sessions.name
      GOOGLE_PARAMETERS  = local.google_parameters
      SMTP_PARAMETERS    = local.smtp_parameters
      INVITE_FROM        = local.invite_from
      WISH_PARAMETERS    = local.wish_parameters
    }, local.backend_environment, local.join_environment, local.devices_environment)
  }

  depends_on = [
    aws_cloudwatch_log_group.server,
    aws_iam_role_policy.server,
  ]
}

resource "aws_lambda_alias" "live" {
  name             = "live"
  function_name    = aws_lambda_function.server.function_name
  function_version = aws_lambda_function.server.version
}
