module "site" {
  source = "../../modules/site"

  environment              = var.environment
  hostname                 = var.hostname
  alternate_hostname       = var.alternate_hostname
  cloudflare_account_id    = var.cloudflare_account_id
  cloudflare_zone_name     = var.cloudflare_zone_name
  access_team_domain       = var.access_team_domain
  origin_secret            = var.origin_secret
  zip_path                 = var.site_zip_path
  permissions_boundary_arn = var.permissions_boundary_arn

  soccer_backend_url             = var.soccer_backend_url
  soccer_backend_function_arn    = var.soccer_backend_function_arn
  soccer_backend_signing         = var.soccer_backend_signing
  minecraft_backend_url          = var.minecraft_backend_url
  minecraft_backend_function_arn = var.minecraft_backend_function_arn
  minecraft_backend_signing      = var.minecraft_backend_signing
  foundry_backend_url            = var.foundry_backend_url
  foundry_backend_function_arn   = var.foundry_backend_function_arn
  foundry_backend_signing        = var.foundry_backend_signing
  foundry_join_url               = var.foundry_join_url

  admin_emails        = var.admin_emails
  kids_doh_url        = var.kids_doh_url
  adults_doh_url      = var.adults_doh_url
  gateway_root_ca_pem = var.gateway_root_ca_pem
}

moved {
  from = module.site.aws_acm_certificate.site
  to   = module.site.aws_acm_certificate.site["next.craigdevjohnson.com"]
}

moved {
  from = module.site.aws_acm_certificate_validation.site
  to   = module.site.aws_acm_certificate_validation.site["next.craigdevjohnson.com"]
}

moved {
  from = module.site.aws_apigatewayv2_domain_name.site
  to   = module.site.aws_apigatewayv2_domain_name.site["next.craigdevjohnson.com"]
}

moved {
  from = module.site.aws_apigatewayv2_api_mapping.site
  to   = module.site.aws_apigatewayv2_api_mapping.site["next.craigdevjohnson.com"]
}

moved {
  from = module.site.cloudflare_dns_record.site
  to   = module.site.cloudflare_dns_record.site["next.craigdevjohnson.com"]
}
