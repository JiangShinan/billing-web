variable "cloudflare_api_token" {
  description = "Cloudflare API Token，仅用于本地覆盖。CI 与常规操作请用环境变量 CLOUDFLARE_API_TOKEN，切勿写入 tfvars 后提交。"
  type        = string
  sensitive   = true
  default     = null
  nullable    = true
}

variable "account_id" {
  description = "Cloudflare Account ID（32 位小写十六进制）。"
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.account_id))
    error_message = "account_id 必须是 32 位小写十六进制的 Cloudflare Account ID。"
  }
}

variable "environment" {
  description = "部署环境标识，只能是 prod 或 preview。"
  type        = string

  validation {
    condition     = contains(["prod", "preview"], var.environment)
    error_message = "environment 必须是 prod 或 preview。"
  }
}

variable "pages_project_name" {
  description = "Cloudflare Pages 项目名称。"
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]{0,56}[a-z0-9])?$", var.pages_project_name))
    error_message = "pages_project_name 须为合法 Pages 项目名（小写字母、数字、连字符）。"
  }
}

variable "production_branch" {
  description = "Pages 生产分支，默认 main。"
  type        = string
  default     = "main"
}

variable "custom_domain" {
  description = "可选自定义域名（FQDN）。preview 环境通常留空，只用 *.pages.dev。"
  type        = string
  default     = ""
}

variable "d1_name" {
  description = "D1 数据库名称。生产禁止改名（替换会丢数）。"
  type        = string
}

variable "r2_bucket_name" {
  description = "存放每日 JSON 备份的 R2 桶名（账号内唯一）。"
  type        = string
}

variable "backup_retention_days" {
  description = "R2 中 backups/ 前缀对象的保留天数。"
  type        = number
}

variable "backup_prefix" {
  description = "每日备份对象前缀，须以 / 结尾以便生命周期规则精确匹配。"
  type        = string
  default     = "backups/"
}

variable "location" {
  description = "D1 / R2 位置提示，面向上海用户默认 apac。"
  type        = string
  default     = "apac"
}

variable "allowed_emails" {
  description = "Cloudflare Access 放行的精确邮箱列表。"
  type        = list(string)

  validation {
    condition = length(var.allowed_emails) > 0 && alltrue([
      for e in var.allowed_emails : can(regex("^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$", e))
    ])
    error_message = "allowed_emails 必须是非空的邮箱地址列表。"
  }
}

variable "access_application_name" {
  description = "Access 应用显示名称。"
  type        = string
}

variable "protected_uris" {
  description = "Access 保护的公共 URI（不含协议）。建议 API 主机或 path，例如 api.example.com 或 example.com/api；同时应覆盖 *.pages.dev 后门路径。详见 docs/adr/0012-access-访问策略.md。"
  type        = list(string)
}

variable "session_duration" {
  description = "Access 会话时长。PRD 要求 30 天。"
  type        = string
  default     = "720h"
}
