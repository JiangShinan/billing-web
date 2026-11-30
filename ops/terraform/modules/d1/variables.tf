variable "account_id" {
  description = "Cloudflare Account ID（32 位小写十六进制）。"
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.account_id))
    error_message = "account_id 必须是 32 位小写十六进制的 Cloudflare Account ID。"
  }
}

variable "name" {
  description = "D1 数据库名称。变更名称会导致资源替换并丢失全部数据，生产禁止改名。"
  type        = string

  validation {
    condition     = can(regex("^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$", var.name))
    error_message = "D1 名称须以字母或数字开头，只含字母、数字、下划线或连字符，最长 63 个字符。"
  }
}

variable "primary_location_hint" {
  description = "D1 主库位置提示。仅在首次创建时生效。可选：wnam、enam、weur、eeur、apac、oc。"
  type        = string
  default     = "apac"

  validation {
    condition     = contains(["wnam", "enam", "weur", "eeur", "apac", "oc"], var.primary_location_hint)
    error_message = "primary_location_hint 必须是 wnam、enam、weur、eeur、apac 或 oc。"
  }
}

