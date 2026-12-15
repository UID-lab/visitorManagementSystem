variable "preserve_existing_customer_encryption" {
  description = "Keep the historical customer-managed key assignments for EC2, RDS, Secrets Manager and release storage. Set this before planning against state that already uses those assignments."
  type        = bool
  default     = false
}

locals {
  legacy_storage_key_arn = var.preserve_existing_customer_encryption ? aws_kms_key.data.arn : null
  kms_encrypted_buckets  = var.preserve_existing_customer_encryption ? toset(["documents", "releases"]) : toset(["documents"])
  s3_encryption          = { for bucket in keys(local.buckets) : bucket => contains(local.kms_encrypted_buckets, bucket) ? "aws:kms" : "AES256" }
}

output "documents_kms_key_arn" {
  value = aws_kms_key.data.arn
}
