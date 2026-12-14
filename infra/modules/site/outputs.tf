output "hostname" {
  value = var.hostname
}

output "api_endpoint" {
  description = "API Gateway's own URL, for checking the Lambda without Cloudflare in front."
  value       = aws_apigatewayv2_api.http.api_endpoint
}

output "api_id" {
  description = "Generated HTTP API id that bootstrap pins in the environment deployer's IAM policy."
  value       = aws_apigatewayv2_api.http.id
}

output "custom_domain_target" {
  description = "The API Gateway domain that the Cloudflare CNAME points at."
  value       = aws_apigatewayv2_domain_name.site[var.hostname].domain_name_configuration[0].target_domain_name
}

output "access_aud" {
  description = "The Access application's audience (AUD) tag; the Go server checks it in the cf-access JWT."
  value       = cloudflare_zero_trust_access_application.signin.aud
}

output "access_admin_aud" {
  description = "The audience the server verifies for this hostname's /admin application (ADR 0010)."
  value       = local.admin_aud
}

output "lambda_function_name" {
  value = aws_lambda_function.server.function_name
}

output "lambda_alias_arn" {
  value = aws_lambda_alias.live.arn
}

output "sessions_table_name" {
  value = aws_dynamodb_table.sessions.name
}

output "admin_list_revision" {
  description = "Fingerprint of the S3 version used for this plan's Family devices access list."
  value       = sha256(data.aws_s3_object.admin_list.version_id)
}
