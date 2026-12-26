# tools/big-jobs/terraform/variables.tf - The account, and who hears about machine spending.


# Checked by the provider
variable "expected_account_id" {
  description = "The only AWS account this stack may change (12 digits)."
  type        = string
}

variable "alert_emails" {
  description = "Who gets the machine-spending email."
  type        = list(string)
}

variable "daily_alert_usd" {
  description = "Daily EC2 spend that sends an email."
  type        = number
  default     = 2
}

# Untouched inputs and results are removed after this long, should a run fail to clean up
variable "keep_days" {
  description = "Days a job's files are kept."
  type        = number
  default     = 3
}

# Published by neon1-aws-core's tools stack
variable "worker_boundary_parameter" {
  description = "SSM parameter holding the permissions boundary ARN for the machine role."
  type        = string
  default     = "/neon1-aws-core/tools/worker_boundary_arn"
}

variable "stop_boundary_parameter" {
  description = "SSM parameter holding the permissions boundary ARN for the shutoff role."
  type        = string
  default     = "/neon1-aws-core/tools/stop_boundary_arn"
}
