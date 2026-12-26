# tools/big-jobs/terraform/modules/shutoff/outputs.tf - What other parts may use.


output "role_arn" {
  description = "Role the schedule uses."
  value       = aws_iam_role.stop.arn
}
