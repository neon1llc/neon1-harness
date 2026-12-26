# tools/big-jobs/terraform/modules/network/outputs.tf - What other parts may use.


output "vpc_id" {
  description = "Network ID."
  value       = aws_vpc.jobs.id
}

output "subnets" {
  description = "Subnet ID by zone."
  value       = { for zone, s in aws_subnet.jobs : zone => s.id }
}
