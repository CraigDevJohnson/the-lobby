# Four alarms on the account's alerts topic, which emails the Owner (#260):
# the site answers 5xx, its Lambda fails, its Lambda is throttled, or a daily
# calendar run falls short. An environment has them only when it sets
# alert_topic_arn, which production does and dev does not. Each description
# names its section in docs/pipeline.md.

locals {
  alarm_count = var.alert_topic_arn == "" ? 0 : 1
}

# The line that requestLogger writes for every request (internal/app). A
# panic is in it too, as a 500. The default of 0 makes a period with other log
# lines and no match a real zero.
resource "aws_cloudwatch_log_metric_filter" "faults" {
  count = local.alarm_count

  name           = "${local.name}-faults"
  log_group_name = aws_cloudwatch_log_group.server.name
  pattern        = "{ ($.msg = \"request\") && ($.status >= 500) }"

  metric_transformation {
    name          = "Faults"
    namespace     = "Lobby/Site/${var.environment}"
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_metric_alarm" "faults" {
  count = local.alarm_count

  alarm_name          = "${local.name}-faults"
  alarm_description   = "The Lobby answered 3 or more requests with a 5xx within 15 minutes. See \"Site faults\" in docs/pipeline.md."
  namespace           = aws_cloudwatch_log_metric_filter.faults[0].metric_transformation[0].namespace
  metric_name         = aws_cloudwatch_log_metric_filter.faults[0].metric_transformation[0].name
  statistic           = "Sum"
  period              = 900
  evaluation_periods  = 1
  threshold           = 3
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alert_topic_arn]
  ok_actions          = [var.alert_topic_arn]
}

# A crash or a timeout. The request that hit it has no request line, so the
# faults alarm cannot see it.
resource "aws_cloudwatch_metric_alarm" "lambda_errors" {
  count = local.alarm_count

  alarm_name          = "${local.name}-lambda-errors"
  alarm_description   = "The Lobby's Lambda crashed or timed out. See \"Lambda errors\" in docs/pipeline.md."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.server.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alert_topic_arn]
  ok_actions          = [var.alert_topic_arn]
}

resource "aws_cloudwatch_metric_alarm" "lambda_throttles" {
  count = local.alarm_count

  alarm_name          = "${local.name}-lambda-throttles"
  alarm_description   = "AWS refused to run The Lobby's Lambda because its concurrency cap was reached. See \"Lambda throttles\" in docs/pipeline.md."
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  dimensions          = { FunctionName = aws_lambda_function.server.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alert_topic_arn]
  ok_actions          = [var.alert_topic_arn]
}

# The summary line that ends each daily run. The run decides whether it was
# healthy (internal/soccer/daily.go), because a filter pattern has no
# documented match for the empty "stopped" of a finished run. A Go test there
# fails when either message stops matching this pattern.
resource "aws_cloudwatch_log_metric_filter" "healthy_daily_runs" {
  count = local.alarm_count

  name           = "${local.name}-healthy-daily-runs"
  log_group_name = aws_cloudwatch_log_group.server.name
  pattern        = "{ ($.msg = \"soccer: daily Google update\" || $.msg = \"soccer: daily iCloud update\") && ($.healthy IS TRUE) }"

  metric_transformation {
    name          = "HealthyDailyRuns"
    namespace     = "Lobby/Site/${var.environment}"
    value         = "1"
    default_value = "0"
  }
}

# ALARM means that none of the last 25 hours held two healthy runs. Both runs
# start at 16:00 UTC (schedule.tf) and end within that hour, so a good day has
# one hour with two. A run that never started writes no line, so missing data
# is breaching.
#
# The window is 25 hours, not 24, because CloudWatch evaluates an alarm that
# spans more than a day once an hour, on whole hours. A shorter one slides by
# the minute, and a run that starts a little later than the day before would
# send an ALARM and then an OK.
# https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation.html
resource "aws_cloudwatch_metric_alarm" "daily_runs" {
  count = local.alarm_count

  alarm_name          = "${local.name}-daily-runs"
  alarm_description   = "The Google and iCloud calendar updates did not both finish cleanly in the last day: a run stopped early, a game or an email failed, or a run never started. See \"Daily runs\" in docs/pipeline.md."
  namespace           = aws_cloudwatch_log_metric_filter.healthy_daily_runs[0].metric_transformation[0].namespace
  metric_name         = aws_cloudwatch_log_metric_filter.healthy_daily_runs[0].metric_transformation[0].name
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 25
  datapoints_to_alarm = 25
  threshold           = 2
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [var.alert_topic_arn]
  ok_actions          = [var.alert_topic_arn]
}
