# The Deploy workflow reads this address for its production smoke test.
output "hostname" {
  description = "The hostname this environment serves."
  value       = module.site.hostname
}

output "alternate_hostname" {
  description = "The production compatibility address for links already in use."
  value       = var.alternate_hostname
}

output "api_endpoint" {
  description = "API Gateway's own URL."
  value       = module.site.api_endpoint
}

output "api_id" {
  description = "Generated HTTP API id to record in bootstrap's api_gateway_api_ids."
  value       = module.site.api_id
}

output "custom_domain_target" {
  description = "The API Gateway domain the Cloudflare CNAME points at."
  value       = module.site.custom_domain_target
}

output "access_aud" {
  description = "Access application AUD tag."
  value       = module.site.access_aud
}

output "lambda_function_name" {
  value = module.site.lambda_function_name
}

output "sessions_table_name" {
  value = module.site.sessions_table_name
}

output "access_admin_aud" {
  description = "The family devices page's Access application audience (ADR 0010); empty while there is no application, which the smoke test reads to know what /admin should answer."
  value       = module.site.access_admin_aud
}
