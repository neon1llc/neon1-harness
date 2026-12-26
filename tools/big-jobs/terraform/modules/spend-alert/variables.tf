# tools/big-jobs/terraform/modules/spend-alert/variables.tf - What this module is given.


variable "daily_usd" {
  description = "Daily EC2 spend that sends an email."
  type        = number
}

variable "emails" {
  description = "Who gets the email."
  type        = list(string)
}
