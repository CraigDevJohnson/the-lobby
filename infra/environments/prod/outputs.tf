# The Deploy workflow reads this address for its production smoke test.
output "hostname" {
  description = "The hostname this environment serves."
  value       = module.site.hostname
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
  description = "The audience the server verifies for this hostname's /admin application (ADR 0010)."
  value       = module.site.access_admin_aud
}

output "admin_list_revision" {
  description = "Deploy compares the dev and production list versions within the same run."
  value       = module.site.admin_list_revision
}
