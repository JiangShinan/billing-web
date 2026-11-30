# 认证：使用环境变量 CLOUDFLARE_API_TOKEN（由 GitHub Secret CLOUDFLARE_API_TOKEN_TF 注入）。
# 不要把 token 写入 tfvars 或 provider 块后提交。
# 如需本地显式传入，可临时：terraform plan -var="cloudflare_api_token=$CLOUDFLARE_API_TOKEN"
provider "cloudflare" {
  api_token = var.cloudflare_api_token
}
