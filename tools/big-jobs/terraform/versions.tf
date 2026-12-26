# tools/big-jobs/terraform/versions.tf - Terraform and provider versions, remote state, and the AWS provider.
# Usage: terraform -chdir=tools/big-jobs/terraform init -backend-config=bucket=<state bucket>


# The state bucket is named at init, so no account detail lives here
terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  backend "s3" {
    key          = "harness/jobs/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true
  }
}


# Credentials come from AWS_PROFILE; any account but the expected one is refused
provider "aws" {
  region              = "us-east-1"
  allowed_account_ids = [var.expected_account_id]

  default_tags {
    tags = {
      Project   = "neon1-jobs"
      ManagedBy = "terraform"
    }
  }
}
