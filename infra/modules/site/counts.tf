# How often each calendar option of Let's Plan Soccer is used (#344). The site
# writes one line for each use (internal/soccer/counted.go), and a Go test there
# fails when the line stops matching this filter. `task soccer:usage` prints the
# totals, which CloudWatch keeps for 455 days. See "Which calendar options
# people use" in docs/pipeline.md.
#
# The line has two fields, each with a short fixed list of values, so the metric
# has at most 24 combinations and holds nothing about who. AWS allows no default
# value beside dimensions: an option nobody used has no data, not a 0.
# https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/MonitoringLogData.html
resource "aws_cloudwatch_log_metric_filter" "soccer_counted" {
  name           = "${local.name}-soccer-counted"
  log_group_name = aws_cloudwatch_log_group.server.name
  pattern        = "{ $.msg = \"soccer: counted\" }"

  metric_transformation {
    name      = "SoccerCounted"
    namespace = "Lobby/Site/${var.environment}"
    value     = "1"
    dimensions = {
      option = "$.option"
      client = "$.client"
    }
  }
}
