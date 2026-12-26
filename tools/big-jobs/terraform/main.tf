# tools/big-jobs/terraform/main.tf - Big jobs on short-lived machines: the parts, and what the n1 command reads.
# Nothing here costs money while no job runs.


# Each role's ceiling comes from neon1-aws-core by parameter name; none until that is applied
data "aws_ssm_parameter" "boundary" {
  for_each = { for role, name in { worker = var.worker_boundary_parameter, stop = var.stop_boundary_parameter } : role => name if name != null }

  name = each.value
}

module "storage" {
  source = "./modules/storage"

  account_id = var.expected_account_id
  keep_days  = var.keep_days
}

module "network" {
  source = "./modules/network"
}

module "worker" {
  source = "./modules/worker"

  bucket_arn           = module.storage.bucket_arn
  vpc_id               = module.network.vpc_id
  permissions_boundary = try(data.aws_ssm_parameter.boundary["worker"].insecure_value, null)
}

module "shutoff" {
  source = "./modules/shutoff"

  account_id           = var.expected_account_id
  permissions_boundary = try(data.aws_ssm_parameter.boundary["stop"].insecure_value, null)
}

module "spend_alert" {
  source = "./modules/spend-alert"

  daily_usd = var.daily_alert_usd
  emails    = var.alert_emails
}


# The command reads this, so it holds no account detail
resource "aws_ssm_parameter" "config" {
  name = "/neon1-harness/jobs/config"
  type = "String"
  value = jsonencode({
    bucket   = module.storage.bucket
    template = module.worker.launch_template
    stopRole = module.shutoff.role_arn
    subnets  = module.network.subnets
  })
}
