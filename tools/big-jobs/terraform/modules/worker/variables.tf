# tools/big-jobs/terraform/modules/worker/variables.tf - What this module is given.


variable "bucket_arn" {
  description = "The job files bucket."
  type        = string
}

variable "vpc_id" {
  description = "The job network."
  type        = string
}

variable "permissions_boundary" {
  description = "Policy ARN that caps what this role can ever do; null for none."
  type        = string
  default     = null
}
