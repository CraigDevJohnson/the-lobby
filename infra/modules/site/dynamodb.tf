# The site table holds Members, Sign-in sessions, soccer records (Remembered
# teams and Member links), Connected calendars and wish lists. Sign-in sessions
# and the item holding a wish list's holds expire by TTL, which only cleans up:
# the site stops counting a hold at its end, whatever the table has removed.

resource "aws_dynamodb_table" "sessions" {
  name         = "${local.name}-sessions"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"

  attribute {
    name = "id"
    type = "S"
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }

  point_in_time_recovery {
    enabled                 = true
    recovery_period_in_days = 35
  }

  deletion_protection_enabled = var.sessions_table_deletion_protection
}
