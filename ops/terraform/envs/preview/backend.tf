# =============================================================================
# 默认：不配置远程 backend，使用本地 state（且不得入库）。
# 本阶段凭证未到位，请只用 `terraform init -backend=false` 做校验，不要 apply 到真实账号。
#
# 远程 state（方案 A，首选）：Cloudflare R2，S3 兼容，use_lockfile = true（需 Terraform >= 1.10；
# 本仓库 box / CI 现为 1.17.2）。配置示例与切换命令见同目录 backend.r2.hcl.example。
# 决策见 docs/adr/0010-terraform-state-存放.md。
#
# 方案 B（备选）：HCP Terraform / Terraform Cloud 免费版，见 ADR-0010。
# =============================================================================

# 启用 R2 backend 时取消下面三行注释，并配合 backend.r2.hcl：
# terraform {
#   backend "s3" {}
# }

# terraform {
#   cloud {
#     organization = "jizhang"
#     workspaces {
#       name = "preview"
#     }
#   }
# }
