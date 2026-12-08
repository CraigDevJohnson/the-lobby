locals {
  # Every resource of this site carries this tag (default_tags in
  # providers.tf). The budget and the cost allocation tag key off it.
  site_tag_key   = "Site"
  site_tag_value = "craigdevjohnson.com"

  github_oidc_host = "token.actions.githubusercontent.com"

  # One entry per deployed environment. Both deployer roles and the
  # zone-wide Cloudflare rules are built from this map, so they cannot drift
  # apart. name_prefix must equal local.name in modules/site
  # ("site-<environment>"); state_prefix must equal the directory part of
  # that environment's backend key; hostnames must list every hostname that
  # environment's root serves, because the origin-secret header and the
  # calendar-link setting are added for exactly those hosts (cloudflare.tf)
  # and its deployer may write exactly their API Gateway custom domains
  # (github_actions.tf). Production serves craigdevjohnson.com and
  # next.craigdevjohnson.com from the same site (docs/baseline.md).
  environments = {
    dev = {
      github_environment = "dev"
      name_prefix        = "site-dev"
      state_prefix       = "the-lobby/dev"
      hostnames          = ["dev.craigdevjohnson.com"]
    }
    prod = {
      github_environment = "production"
      name_prefix        = "site-prod"
      state_prefix       = "the-lobby/prod"
      hostnames          = ["craigdevjohnson.com", "next.craigdevjohnson.com"]
    }
  }

  # API Gateway uses generated ids rather than resource names in IAM ARNs.
  # Missing input deliberately names no possible API id, so a new environment
  # starts with no API write authority until an administrator creates it and
  # records its id in bootstrap.auto.tfvars.
  api_gateway_api_ids = {
    for environment in keys(local.environments) :
    environment => lookup(var.api_gateway_api_ids, environment, "not-configured")
  }

  # Where calendar apps fetch Session links (internal/soccer, LinkPrefix).
  calendar_link_path = "/soccer/link/"
}
