output "id" {
  description = "D1 数据库 UUID，供 Worker 绑定与 wrangler d1 命令使用。"
  value       = cloudflare_d1_database.this.id
}

output "name" {
  description = "D1 数据库名称。"
  value       = cloudflare_d1_database.this.name
}

output "uuid" {
  description = "D1 数据库 UUID（与 id 同值，兼容读取 uuid 字段的工具）。"
  value       = cloudflare_d1_database.this.uuid
}
