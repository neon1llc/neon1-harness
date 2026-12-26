# tools/big-jobs/terraform/modules/worker/outputs.tf - What other parts may use.


output "launch_template" {
  description = "Launch template name."
  value       = aws_launch_template.job.name
}
