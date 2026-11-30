module "d1" {
  source = "../../modules/d1"

  account_id            = var.account_id
  name                  = var.d1_name
  primary_location_hint = var.location
}

module "r2" {
  source = "../../modules/r2"

  account_id             = var.account_id
  name                   = var.r2_bucket_name
  location               = var.location
  backup_prefix          = var.backup_prefix
  backup_retention_days  = var.backup_retention_days
}

module "pages" {
  source = "../../modules/pages"

  account_id        = var.account_id
  project_name      = var.pages_project_name
  production_branch = var.production_branch
  custom_domain     = var.custom_domain
}

module "access" {
  source = "../../modules/access"

  account_id        = var.account_id
  application_name  = var.access_application_name
  protected_uris    = var.protected_uris
  allowed_emails    = var.allowed_emails
  session_duration  = var.session_duration
}
