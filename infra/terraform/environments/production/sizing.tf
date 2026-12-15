variable "origin_instance_type" {
  description = "EC2 instance type, subject to benchmark and budget approval."
  type        = string
  default     = "t4g.large"
}

variable "origin_architecture" {
  description = "Ubuntu AMI architecture. Match the selected EC2 type and GitHub PRODUCTION_ARCH."
  type        = string
  default     = "arm64"

  validation {
    condition     = contains(["arm64", "amd64"], var.origin_architecture)
    error_message = "Select arm64 or amd64."
  }
}

variable "origin_ebs_size_gib" {
  type    = number
  default = 50

  validation {
    condition     = var.origin_ebs_size_gib >= 20 && floor(var.origin_ebs_size_gib) == var.origin_ebs_size_gib
    error_message = "Supply a whole number of GiB, at least 20."
  }
}

variable "rds_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "rds_storage_gib" {
  type    = number
  default = 50

  validation {
    condition     = var.rds_storage_gib >= 20 && floor(var.rds_storage_gib) == var.rds_storage_gib
    error_message = "Supply a whole number of GiB, at least 20."
  }
}

variable "rds_max_storage_gib" {
  type    = number
  default = 200

  validation {
    condition     = var.rds_max_storage_gib >= ceil(var.rds_storage_gib * 1.1) && floor(var.rds_max_storage_gib) == var.rds_max_storage_gib
    error_message = "The autoscale maximum must be a whole number and at least 10% above initial storage."
  }
}

variable "rds_backup_retention_days" {
  type    = number
  default = 14

  validation {
    condition     = var.rds_backup_retention_days >= 7 && var.rds_backup_retention_days <= 35 && floor(var.rds_backup_retention_days) == var.rds_backup_retention_days
    error_message = "Production backup retention must be 7–35 days."
  }
}

variable "release_timeout_seconds" {
  description = "SSM release or rollback script timeout. Must fit the GitHub polling window."
  type        = number
  default     = 420

  validation {
    condition     = var.release_timeout_seconds >= 300 && var.release_timeout_seconds <= 840 && floor(var.release_timeout_seconds) == var.release_timeout_seconds
    error_message = "Choose 300–840 seconds."
  }
}

data "aws_ec2_instance_type" "origin" {
  instance_type = var.origin_instance_type
}
