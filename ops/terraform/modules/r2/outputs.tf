output "name" {
  description = "R2 存储桶名称。"
  value       = cloudflare_r2_bucket.this.name
}

output "id" {
  description = "R2 存储桶 ID（与名称相同）。"
  value       = cloudflare_r2_bucket.this.id
}

output "backup_prefix" {
  description = "受 生命周期删除规则约束的备份前缀。"
  value       = var.backup_prefix
}

output "backup_retention_days" {
  description = "每日备份保留天数。"
  value       = var.backup_retention_days
}

output "backup_retention_seconds" {
  description = "写入生命周期规则的 max_age（秒）。"
  value       = local.backup_retention_seconds
}
