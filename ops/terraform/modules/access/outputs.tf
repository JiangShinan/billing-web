output "id" {
  description = "Access 应用 ID。"
  value       = cloudflare_zero_trust_access_application.this.id
}

output "aud" {
  description = "Access 应用 audience（AUD）。Worker 校验 Cf-Access-Jwt-Assertion 时使用。"
  value       = cloudflare_zero_trust_access_application.this.aud
}

output "name" {
  description = "Access 应用名称。"
  value       = cloudflare_zero_trust_access_application.this.name
}

output "domain" {
  description = "Access 应用主 domain。"
  value       = cloudflare_zero_trust_access_application.this.domain
}
