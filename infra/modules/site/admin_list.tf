data "aws_s3_object" "admin_list" {
  bucket = "craigdevjohnson-tofu-state-793680745829"
  key    = "the-lobby/config/admin-emails.json"
}

locals {
  admin_emails = try(tolist(jsondecode(sensitive(data.aws_s3_object.admin_list.body))), null)
  email_atom   = "[A-Za-z0-9!#$%&'+/=?^_`{|}~-]+"
  domain_label = "[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
  valid_admin_addresses = try(alltrue([for email in local.admin_emails :
    length(email) <= 254 && length(split("@", email)[0]) <= 64 &&
    can(regex("^${local.email_atom}([.]${local.email_atom})*@(${local.domain_label}[.])+[A-Za-z]{2,63}$", email))
  ]), false)

  # OpenTofu can print operands on failure. Expose only fixed messages.
  admin_list_problem = nonsensitive(
    data.aws_s3_object.admin_list.content_type != "application/json" ? "Set Content-Type to application/json." :
    coalesce(data.aws_s3_object.admin_list.version_id, "null") == "null" ? "The object must have a version ID." :
    local.admin_emails == null ? "Provide a JSON array of email addresses." :
    length(local.admin_emails) == 0 ? "The list must contain at least one address." :
    !local.valid_admin_addresses ? "Use plain email addresses." :
    length(distinct([for email in local.admin_emails : lower(email)])) != length(local.admin_emails) ? "Remove duplicate addresses." :
    ""
  )
}
