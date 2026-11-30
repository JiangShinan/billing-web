# =============================================================================
# Backend 先禁用，供 `terraform init -backend=false` 做本地校验。
# 上线前由 Jason 按 docs/adr/0001-terraform-state-存放.md 选定一种，取消对应注释。
# 状态文件不得入库（见 .gitignore）。
# =============================================================================

# terraform {
#   # ---------------------------------------------------------------------------
#   # 方案 A（首选，¥0，状态留在 Jason 自己的 Cloudflare 账号）：R2（S3 兼容）
#   # 引导：用一次性本地配置（或 Dashboard）先建好独立桶 jizhang-tfstate，
#   # 不要把 state 桶放进本 stack，避免鸡生蛋。
#   # 原生 S3 锁文件需要 Terraform >= 1.10（本仓库 required_version 从 1.9 起，
#   # 启用此后端时请在 CI 与本机升级到 1.10+，并把 required_version 提高到 >= 1.10.0）。
#   # 凭证用环境变量 AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY（R2 API token），不要写死。
#   # ---------------------------------------------------------------------------
#   backend "s3" {
#     bucket                      = "jizhang-tfstate"
#     key                         = "preview/terraform.tfstate"
#     region                      = "auto"
#     endpoints                   = { s3 = "https://<ACCOUNT_ID>.r2.cloudflarestorage.com" }
#     skip_credentials_validation = true
#     skip_region_validation      = true
#     skip_requesting_account_id  = true
#     skip_metadata_api_check     = true
#     skip_s3_checksum            = true
#     use_lockfile                = true
#     encrypt                     = true
#   }
# }

# terraform {
#   # ---------------------------------------------------------------------------
#   # 方案 B：HCP Terraform / Terraform Cloud 免费版（内置锁、审计、远程执行）
#   # 需要 Jason 开免费组织。适合不想自己管 state 桶的时候。
#   # ---------------------------------------------------------------------------
#   cloud {
#     organization = "jizhang"
#     workspaces {
#       name = "preview"
#     }
#   }
# }
