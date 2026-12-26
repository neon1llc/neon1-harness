# tools/big-jobs/terraform/modules/shutoff/main.tf - Ends a machine from outside, should it never shut itself down.


data "aws_iam_policy_document" "assume_scheduler" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [var.account_id]
    }
  }
}

resource "aws_iam_role" "stop" {
  name                 = "neon1-job-stop"
  assume_role_policy   = data.aws_iam_policy_document.assume_scheduler.json
  permissions_boundary = var.permissions_boundary
}

data "aws_iam_policy_document" "stop" {
  statement {
    actions   = ["ec2:TerminateInstances"]
    resources = ["arn:aws:ec2:us-east-1:${var.account_id}:instance/*"]

    condition {
      test     = "StringEquals"
      variable = "aws:ResourceTag/neon1:job"
      values   = ["true"]
    }
  }
}

resource "aws_iam_role_policy" "stop" {
  name   = "end-job-machines"
  role   = aws_iam_role.stop.id
  policy = data.aws_iam_policy_document.stop.json
}
