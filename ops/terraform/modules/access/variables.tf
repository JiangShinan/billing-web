variable "account_id" {
  description = "Cloudflare Account ID（32 位小写十六进制）。与 zone_id 互斥，本模块使用账号级 Access 应用。"
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.account_id))
    error_message = "account_id 必须是 32 位小写十六进制的 Cloudflare Account ID。"
  }
}

variable "application_name" {
  description = "Access 应用显示名称。"
  type        = string

  validation {
    condition     = length(var.application_name) > 0
    error_message = "application_name 不能为空。"
  }
}

variable "protected_uris" {
  description = "要保护的公共 URI 列表（不含协议），例如 api.example.com 或 example.com/api。第一项同时写入 self-hosted 的 domain 字段。必须至少一项。"
  type        = list(string)

  validation {
    condition     = length(var.protected_uris) > 0 && alltrue([for u in var.protected_uris : length(trimspace(u)) > 0])
    error_message = "protected_uris 必须至少包含一个非空 URI（不含 https://）。"
  }
}

variable "allowed_emails" {
  description = "允许通过 Access 的精确邮箱列表（通常只有 Jason 的邮箱）。计划中应可见，故不标记 sensitive。"
  type        = list(string)

  validation {
    condition = length(var.allowed_emails) > 0 && alltrue([
      for e in var.allowed_emails : can(regex("^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$", e))
    ])
    error_message = "allowed_emails 必须是非空的邮箱地址列表。"
  }
}

variable "session_duration" {
  description = "Access 会话时长，Go duration 格式。PRD FR-9.1 要求 30 天，默认 720h。"
  type        = string
  default     = "720h"

  validation {
    condition     = can(regex("^[0-9]+(ns|us|ms|s|m|h)$", var.session_duration))
    error_message = "session_duration 必须是 Go duration，例如 720h 或 30m。"
  }
}

variable "policy_name" {
  description = "内联 allow 策略的名称。"
  type        = string
  default     = "allow-listed-emails-only"
}

variable "app_launcher_visible" {
  description = "是否在 Access App Launcher 中显示。单用户应用默认隐藏。"
  type        = bool
  default     = false
}
