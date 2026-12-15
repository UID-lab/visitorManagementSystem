variable "origin_ami_id" {
  description = "Pin the running AMI for an existing origin. Leave null to discover the latest Ubuntu image for a new origin."
  type        = string
  default     = null
  validation {
    condition     = var.origin_ami_id == null || can(regex("^ami-[0-9a-f]{17}$", var.origin_ami_id))
    error_message = "Use a valid EC2 AMI ID."
  }
}

variable "origin_availability_zone" {
  description = "Availability zone of the existing origin subnet in Mumbai."
  type        = string
  default     = null
  validation {
    condition     = var.origin_availability_zone == null || can(regex("^ap-south-1[a-z]$", var.origin_availability_zone))
    error_message = "Use an ap-south-1 availability zone."
  }
}

variable "origin_subnet_cidr" {
  description = "IPv4 CIDR of the existing origin subnet. Null retains the original allocation from vpc_cidr."
  type        = string
  default     = null
  validation {
    condition     = var.origin_subnet_cidr == null || can(cidrnetmask(var.origin_subnet_cidr))
    error_message = "Use an IPv4 subnet CIDR."
  }
}

variable "rds_availability_zones" {
  description = "Existing database subnet zones in Terraform index order, [0] then [1]."
  type        = list(string)
  default     = null
  validation {
    condition = var.rds_availability_zones == null ? true : (
      length(distinct(var.rds_availability_zones)) == 2 && length(var.rds_availability_zones) == 2 &&
      alltrue([for zone in var.rds_availability_zones : can(regex("^ap-south-1[a-z]$", zone))])
    )
    error_message = "Provide exactly two distinct ap-south-1 zones in existing subnet index order."
  }
}

variable "rds_subnet_cidrs" {
  description = "Existing IPv4 database subnet CIDRs in Terraform index order, [0] then [1]."
  type        = list(string)
  default     = null
  validation {
    condition = var.rds_subnet_cidrs == null ? true : (
      length(distinct(var.rds_subnet_cidrs)) == 2 && length(var.rds_subnet_cidrs) == 2 &&
      alltrue([for cidr in var.rds_subnet_cidrs : can(cidrnetmask(cidr))])
    )
    error_message = "Provide exactly two distinct IPv4 CIDRs in existing subnet index order."
  }
}

variable "ses_delivery_options" {
  description = "Explicit delivery options returned by SES for an existing configuration set. Leave null if SES returns no options."
  type = object({
    tls_policy           = optional(string)
    max_delivery_seconds = optional(number)
    sending_pool_name    = optional(string)
  })
  default = null
  validation {
    condition = var.ses_delivery_options == null ? true : (
      (var.ses_delivery_options.tls_policy == null ? true : contains(["REQUIRE", "OPTIONAL"], var.ses_delivery_options.tls_policy)) &&
      (var.ses_delivery_options.max_delivery_seconds == null ? true : (
        var.ses_delivery_options.max_delivery_seconds >= 300 &&
        var.ses_delivery_options.max_delivery_seconds <= 50400 &&
        floor(var.ses_delivery_options.max_delivery_seconds) == var.ses_delivery_options.max_delivery_seconds
      )) &&
      (var.ses_delivery_options.sending_pool_name == null ? true : length(trimspace(var.ses_delivery_options.sending_pool_name)) > 0) &&
      (var.ses_delivery_options.tls_policy != null || var.ses_delivery_options.max_delivery_seconds != null || var.ses_delivery_options.sending_pool_name != null)
    )
    error_message = "Provide at least one supported SES delivery option. If present, the timeout must be an integer from 300 to 50400 seconds."
  }
}
