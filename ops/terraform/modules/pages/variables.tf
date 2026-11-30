variable "account_id" {
  description = "Cloudflare Account ID（32 位小写十六进制）。"
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.account_id))
    error_message = "account_id 必须是 32 位小写十六进制的 Cloudflare Account ID。"
  }
}

variable "project_name" {
  description = "Pages 项目名（小写字母、数字、连字符）。部署由 CI + wrangler/ops/pages-deploy.sh 完成，本模块不配置 Git source，避免与直接上传冲突。"
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]{0,56}[a-z0-9])?$", var.project_name))
    error_message = "Pages 项目名须以小写字母或数字开头和结尾，只含小写字母、数字与连字符，最长 58 个字符。"
  }
}

variable "production_branch" {
  description = "Pages 认定为生产部署的 Git 分支名。即使用直接上传，也用于区分 production / preview。"
  type        = string
  default     = "main"

  validation {
    condition     = length(var.production_branch) > 0
    error_message = "production_branch 不能为空。"
  }
}

variable "custom_domain" {
  description = "可选。绑定到 Pages 项目的自定义域名（FQDN，如 book.example.com）。为空则不创建 cloudflare_pages_domain。DNS CNAME 需在域名接入 Cloudflare 后另行创建，本模块有意不代管 DNS，以免在 zone 未定时校验失败或误改解析。"
  type        = string
  default     = ""

  validation {
    condition     = var.custom_domain == "" || can(regex("^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$", var.custom_domain))
    error_message = "custom_domain 必须为空或为合法 FQDN。"
  }
}
