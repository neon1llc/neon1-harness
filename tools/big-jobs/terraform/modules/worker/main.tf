# tools/big-jobs/terraform/modules/worker/main.tf - The machine: its role, closed network rules, and launch template. It reads and writes job files and nothing else.


data "aws_iam_policy_document" "assume_ec2" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "worker" {
  name                 = "neon1-job-worker"
  assume_role_policy   = data.aws_iam_policy_document.assume_ec2.json
  permissions_boundary = var.permissions_boundary
}

data "aws_iam_policy_document" "worker" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject"]
    resources = ["${var.bucket_arn}/jobs/*"]
  }

  statement {
    actions   = ["s3:ListBucket"]
    resources = [var.bucket_arn]

    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["jobs/*"]
    }
  }
}

resource "aws_iam_role_policy" "worker" {
  name   = "job-files"
  role   = aws_iam_role.worker.id
  policy = data.aws_iam_policy_document.worker.json
}

resource "aws_iam_instance_profile" "worker" {
  name = aws_iam_role.worker.name
  role = aws_iam_role.worker.name
}


# Nothing can connect in
resource "aws_security_group" "worker" {
  name        = "neon1-job-worker"
  description = "Job machines: outbound only"
  vpc_id      = var.vpc_id

  # Jobs install packages from mirrors whose addresses change
  # trivy:ignore:AVD-AWS-0104
  egress {
    description = "Downloads and job files"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# A shutdown from inside ends the machine and its disk
resource "aws_launch_template" "job" {
  name                                 = "neon1-job"
  update_default_version               = true
  image_id                             = "resolve:ssm:/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
  instance_initiated_shutdown_behavior = "terminate"
  vpc_security_group_ids               = [aws_security_group.worker.id]

  iam_instance_profile {
    name = aws_iam_instance_profile.worker.name
  }

  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  tag_specifications {
    resource_type = "instance"
    tags          = { "neon1:job" = "true", Project = "neon1-jobs" }
  }

  tag_specifications {
    resource_type = "volume"
    tags          = { "neon1:job" = "true", Project = "neon1-jobs" }
  }
}
