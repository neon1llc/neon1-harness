# tools/big-jobs/terraform/modules/storage/variables.tf - What this module is given.


variable "account_id" {
  description = "The account these names and limits belong to (12 digits)."
  type        = string
}

variable "keep_days" {
  description = "Days a job's files are kept."
  type        = number
}
