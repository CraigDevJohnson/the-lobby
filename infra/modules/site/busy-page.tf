locals {
  # A page query needs the wildcard, even at /. More specific routes
  # without a script keep the other site traffic out of Workers.
  busy_bypass = toset(jsondecode(file("${path.module}/../../../edge/busy-page/bypass.json")))
}

resource "cloudflare_workers_script" "busy" {
  account_id         = var.cloudflare_account_id
  script_name        = "${local.name}-busy-page"
  main_module        = "worker.js"
  content            = file("${path.module}/../../../edge/busy-page/worker.js")
  compatibility_date = "2026-12-01"
  logpush            = false
  observability = {
    enabled             = false
    redact_query_string = true
    logs                = { enabled = false, invocation_logs = false, persist = false }
    traces              = { enabled = false, persist = false }
  }
}

resource "cloudflare_workers_script_subdomain" "busy" {
  account_id       = var.cloudflare_account_id
  script_name      = cloudflare_workers_script.busy.script_name
  enabled          = false
  previews_enabled = false
}

resource "cloudflare_workers_route" "bypass" {
  for_each = toset([for pair in setproduct(local.hostnames, local.busy_bypass) : join("", pair)])

  zone_id = data.cloudflare_zone.site.id
  pattern = "${each.value}*"
}

resource "cloudflare_workers_route" "busy" {
  for_each = local.hostnames

  zone_id = data.cloudflare_zone.site.id
  pattern = "${each.key}/*"
  script  = cloudflare_workers_script.busy.script_name

  depends_on = [cloudflare_workers_route.bypass, cloudflare_workers_script_subdomain.busy]
}

# The v5.30.0 provider does not expose request_limit_fail_open.
resource "terraform_data" "busy_quota" {
  for_each = cloudflare_workers_route.busy

  triggers_replace = filesha256("${path.module}/worker-quota.sh")

  lifecycle {
    replace_triggered_by = [cloudflare_workers_route.busy[each.key]]
  }

  provisioner "local-exec" {
    working_dir = path.module
    command     = "bash worker-quota.sh"
    environment = {
      ZONE_ID       = each.value.zone_id
      ROUTE_ID      = each.value.id
      ROUTE_PATTERN = each.value.pattern
      ROUTE_SCRIPT  = each.value.script
    }
  }
}
