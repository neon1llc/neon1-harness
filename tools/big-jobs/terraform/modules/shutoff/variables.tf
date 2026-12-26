# tools/big-jobs/terraform/modules/shutoff/variables.tf - What this module is given.


variable "account_id" {
  description = "The account these names and limits belong to (12 digits)."
  type        = string
}

variable "permissions_boundary" {
  description = "Policy ARN that caps what this role can ever do; null for none."
  type        = string
  default     = null
}
