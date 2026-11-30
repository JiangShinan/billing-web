output "name" {
  description = "Pages 项目名称，供 wrangler pages deploy --project-name 使用。"
  value       = cloudflare_pages_project.this.name
}

output "id" {
  description = "Pages 项目 ID。"
  value       = cloudflare_pages_project.this.id
}

output "subdomain" {
  description = "默认 *.pages.dev 主机名。"
  value       = "${cloudflare_pages_project.this.name}.pages.dev"
}

output "custom_domain" {
  description = "已申请绑定的自定义域名（未配置则为空）。"
  value       = var.custom_domain
}
