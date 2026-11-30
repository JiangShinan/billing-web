# D1 替换即丢数。lifecycle.prevent_destroy 必须是字面量（Terraform 不允许变量）。
# 如需销毁 preview 数据库，应在单独 PR 中把下一行改为 false，经审批后再 destroy。
resource "cloudflare_d1_database" "this" {
  account_id            = var.account_id
  name                  = var.name
  primary_location_hint = var.primary_location_hint

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [primary_location_hint]
  }
}
