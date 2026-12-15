variable "deployment_mode" {
  description = "Use bootstrap until approved DNS, HTTPS and the live database are ready."
  type        = string
  default     = "bootstrap"

  validation {
    condition     = contains(["bootstrap", "live"], var.deployment_mode)
    error_message = "Choose bootstrap or live."
  }
}

variable "bootstrap_allow_public_https_egress" {
  description = "Operator-approved temporary public TCP/443 egress. This option is valid only in bootstrap mode."
  type        = bool
  nullable    = false
  default     = false

  validation {
    condition     = !var.bootstrap_allow_public_https_egress || var.deployment_mode == "bootstrap"
    error_message = "Disable bootstrap_allow_public_https_egress before entering live mode."
  }
}

variable "bootstrap_tester_cidrs" {
  description = "Approved public IPv4 tester networks. Empty permits SSM testing only."
  type        = set(string)
  default     = []

  validation {
    condition = length(var.bootstrap_tester_cidrs) <= 20 && alltrue([
      for cidr in var.bootstrap_tester_cidrs : try(
        can(cidrnetmask(cidr)) &&
        cidr == "${cidrhost(cidr, 0)}/${tonumber(split("/", cidr)[1])}" &&
        tonumber(split("/", cidr)[1]) >= 24,
        false
      )
    ])
    error_message = "Provide at most 20 canonical IPv4 networks of /24 or more specific."
  }
}

resource "aws_secretsmanager_secret" "runtime" {
  for_each                = toset(["bootstrap", "live"])
  name                    = "hatsoff/production/${each.key}/runtime"
  kms_key_id              = local.legacy_storage_key_arn
  recovery_window_in_days = 30
  lifecycle { prevent_destroy = true }
}

output "runtime_secret_arns" {
  value = { for mode, secret in aws_secretsmanager_secret.runtime : mode => secret.arn }
}

output "ecr_repository_urls" {
  value = { for name, repo in aws_ecr_repository.image : name => repo.repository_url }
}

output "deployment_mode" {
  value = var.deployment_mode
}
