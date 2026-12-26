# tools/big-jobs/terraform/modules/spend-alert/versions.tf - The provider this module needs.


terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}
