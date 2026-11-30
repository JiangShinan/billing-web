# v5：应用级策略必须写在 cloudflare_zero_trust_access_application.policies 内联字段中，
# 不能再使用带 application_id 的独立 cloudflare_access_policy（会在 apply 时被摘掉并垃圾回收）。
resource "cloudflare_zero_trust_access_application" "this" {
  account_id                 = var.account_id
  name                       = var.application_name
  type                       = "self_hosted"
  domain                     = var.protected_uris[0]
  session_duration           = var.session_duration
  app_launcher_visible       = var.app_launcher_visible
  auto_redirect_to_identity  = false
  http_only_cookie_attribute = true
  same_site_cookie_attribute = "lax"
  destinations = [
    for uri in var.protected_uris : {
      type = "public"
      uri  = uri
    }
  ]

  policies = [
    {
      name       = var.policy_name
      decision   = "allow"
      precedence = 1
      include = [
        for email in var.allowed_emails : {
          email = {
            email = email
          }
        }
      ]
    }
  ]
}
