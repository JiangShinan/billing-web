output "pages_project_name" {
  description = "Pages 项目名，供 CI / ops/pages-deploy.sh 使用。"
  value       = module.pages.name
}

output "pages_subdomain" {
  description = "默认 pages.dev 主机名。"
  value       = module.pages.subdomain
}

output "pages_custom_domain" {
  description = "已申请的自定义域名（可能为空）。"
  value       = module.pages.custom_domain
}

output "d1_id" {
  description = "D1 数据库 UUID。"
  value       = module.d1.id
}

output "d1_name" {
  description = "D1 数据库名称。"
  value       = module.d1.name
}

output "r2_bucket_name" {
  description = "备份 R2 桶名。"
  value       = module.r2.name
}

output "r2_backup_prefix" {
  description = "每日备份前缀。"
  value       = module.r2.backup_prefix
}

output "r2_backup_retention_days" {
  description = "每日备份保留天数。"
  value       = module.r2.backup_retention_days
}

output "access_application_id" {
  description = "Access 应用 ID。"
  value       = module.access.id
}

output "access_aud" {
  description = "Access audience，供 Worker 校验 JWT。非密钥，但属于内部标识。"
  value       = module.access.aud
}
