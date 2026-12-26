# tools/big-jobs/terraform/modules/network/variables.tf - What this module is given.


variable "cidr" {
  description = "Address range of the network."
  type        = string
  default     = "10.98.0.0/24"
}
