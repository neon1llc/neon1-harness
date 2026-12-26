# tools/big-jobs/terraform/modules/spend-alert/main.tf - Daily spending email. Job machines are the only EC2 this account runs.


resource "aws_budgets_budget" "machines" {
  name         = "neon1-job-machines"
  budget_type  = "COST"
  limit_amount = tostring(var.daily_usd)
  limit_unit   = "USD"
  time_unit    = "DAILY"

  cost_filter {
    name   = "Service"
    values = ["Amazon Elastic Compute Cloud - Compute"]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = var.emails
  }
}
