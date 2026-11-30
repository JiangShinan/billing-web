variable "account_id" {
  description = "Cloudflare Account ID（32 位小写十六进制）。"
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.account_id))
    error_message = "account_id 必须是 32 位小写十六进制的 Cloudflare Account ID。"
  }
}

variable "name" {
  description = "R2 存储桶名称（账号内唯一）。变更名称会导致替换。"
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$", var.name))
    error_message = "R2 桶名须为 3–63 个字符的小写字母、数字与连字符，且不能首尾为连字符。"
  }
}

variable "location" {
  description = "桶的位置提示，仅在该名称第一次创建时生效。可选：apac、eeur、enam、weur、wnam、oc。"
  type        = string
  default     = "apac"

  validation {
    condition     = contains(["apac", "eeur", "enam", "weur", "wnam", "oc"], var.location)
    error_message = "location 必须是 apac、eeur、enam、weur、wnam 或 oc。"
  }
}

variable "storage_class" {
  description = "新对象的默认存储类型。备份默认 Standard。"
  type        = string
  default     = "Standard"

  validation {
    condition     = contains(["Standard", "InfrequentAccess"], var.storage_class)
    error_message = "storage_class 必须是 Standard 或 InfrequentAccess。"
  }
}

variable "backup_prefix" {
  description = "生命周期删除规则匹配的对象前缀。每日备份应写到此前缀下；其他前缀（如 manual/）不受此规则删除。"
  type        = string
  default     = "backups/"
}

variable "backup_retention_days" {
  description = "每日备份对象保留天数。provider v5 的 max_age 单位是秒，模块内部会换算。PRD：生产 30 天。"
  type        = number
  default     = 30

  validation {
    condition     = var.backup_retention_days >= 1 && var.backup_retention_days <= 3650
    error_message = "backup_retention_days 必须在 1 到 3650 之间。"
  }
}

variable "abort_multipart_days" {
  description = "未完成分片上传的中止天数，换算为秒后写入 abort_multipart_uploads_transition。"
  type        = number
  default     = 7

  validation {
    condition     = var.abort_multipart_days >= 1 && var.abort_multipart_days <= 30
    error_message = "abort_multipart_days 必须在 1 到 30 之间。"
  }
}

