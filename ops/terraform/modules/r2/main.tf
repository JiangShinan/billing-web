locals {
  # cloudflare_r2_bucket_lifecycle.max_age 单位为秒（见 provider 文档与 issue #6350）。
  backup_retention_seconds = var.backup_retention_days * 24 * 60 * 60
  abort_multipart_seconds  = var.abort_multipart_days * 24 * 60 * 60
}

resource "cloudflare_r2_bucket" "this" {
  account_id    = var.account_id
  name          = var.name
  location      = var.location
  storage_class = var.storage_class

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [location]
  }
}

resource "cloudflare_r2_bucket_lifecycle" "this" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.this.name

  rules = [
    {
      id      = "expire-daily-backups"
      enabled = true
      conditions = {
        prefix = var.backup_prefix
      }
      delete_objects_transition = {
        condition = {
          type    = "Age"
          max_age = local.backup_retention_seconds
        }
      }
    },
    {
      id      = "abort-incomplete-multipart"
      enabled = true
      conditions = {
        prefix = ""
      }
      abort_multipart_uploads_transition = {
        condition = {
          type    = "Age"
          max_age = local.abort_multipart_seconds
        }
      }
    },
  ]
}
