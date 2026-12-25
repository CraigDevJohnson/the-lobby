# Cost control: a $5 monthly ceiling on everything tagged
# project = the-lobby (docs/baseline.md, "How it is run").
#
# Budgets and Cost Explorer are global services; the provider sends these
# calls to us-east-1 on its own, so no second provider is needed.

# A budget can only filter on a tag that is active for cost allocation, which
# the management account decides. There, project has been active since
# 2026-09-29. Site is not active, so a filter on it matches no cost.
# No Tool backend carries project = the-lobby, so this budget leaves them out.

resource "aws_budgets_budget" "monthly" {
  name         = "the-lobby-monthly"
  budget_type  = "COST"
  limit_amount = "5"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # Budgets write a tag filter as "user:<Key>$<Value>".
  cost_filter {
    name   = "TagKeyValue"
    values = [format("user:%s$%s", local.project_tag_key, local.project_tag_value)]
  }

  # Spent more than the limit this month.
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.budget_email]
  }

  # On course to spend more than the limit by month end.
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.budget_email]
  }
}
