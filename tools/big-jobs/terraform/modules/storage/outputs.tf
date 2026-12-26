# tools/big-jobs/terraform/modules/storage/outputs.tf - What other parts may use.


output "bucket" {
  description = "Bucket name."
  value       = aws_s3_bucket.jobs.bucket
}

output "bucket_arn" {
  description = "Bucket ARN."
  value       = aws_s3_bucket.jobs.arn
}
