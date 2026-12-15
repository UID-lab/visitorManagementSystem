terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.100.0"
    }
  }
  backend "s3" {}
}

variable "origin_https_egress_cidrs" {
  description = "Approved IPv4 destination networks for the origin's HTTPS dependencies."
  type        = set(string)
  nullable    = false
  default     = []

  validation {
    condition = (
      (length(var.origin_https_egress_cidrs) > 0 ||
      (var.deployment_mode == "bootstrap" && var.bootstrap_allow_public_https_egress)) &&
      length(var.origin_https_egress_cidrs) <= (var.bootstrap_allow_public_https_egress ? 49 : 50) &&
      alltrue([
        for cidr in var.origin_https_egress_cidrs : try(
          can(cidrnetmask(cidr)) &&
          cidr == "${cidrhost(cidr, 0)}/${tonumber(split("/", cidr)[1])}" &&
          tonumber(split("/", cidr)[1]) >= 16,
          false
        )
      ])
    )
    error_message = "Provide at least one canonical IPv4 HTTPS CIDR of /16 or more specific, unless bootstrap public HTTPS egress is approved. The maximum is 50 CIDRs, or 49 when the public bootstrap rule is enabled."
  }
}

variable "vpc_cidr" { type = string }
variable "ses_domain" {
  description = "Approved email domain, independent of the website domain."
  type        = string
  default     = ""
}
variable "ses_sender_email" {
  description = "Approved SES envelope sender. Leave empty until company email approval."
  type        = string
  default     = ""
}
variable "alert_email" { type = string }
variable "github_oidc_provider_arn" { type = string }
variable "owner" { type = string }
variable "cost_center" { type = string }

provider "aws" {
  region = local.region
  default_tags {
    tags = { Project = "hatsoff-vms", Environment = "production", Owner = var.owner, ManagedBy = "Terraform", CostCenter = var.cost_center }
  }
}
data "aws_caller_identity" "current" {}
data "aws_availability_zones" "available" { state = "available" }
data "aws_ssm_parameter" "ubuntu" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/${var.origin_architecture}/hvm/ebs-gp3/ami-id"
}
data "aws_partition" "current" {}
locals {
  name                = "hatsoff-blr-production"
  region              = "ap-south-1"
  github_oidc_subject = "repo:UID-lab@230391551/visitorManagementSystem@1486781935"
  origin_is_burstable = can(regex("^t[0-9][a-z0-9]*[.]", var.origin_instance_type))
  buckets = {
    documents = "${local.name}-docs-${data.aws_caller_identity.current.account_id}-${local.region}"
    releases  = "${local.name}-releases-${data.aws_caller_identity.current.account_id}-${local.region}"
  }
}

resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true
  lifecycle { prevent_destroy = true }
}
resource "aws_internet_gateway" "main" { vpc_id = aws_vpc.main.id }
resource "aws_subnet" "origin" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = var.origin_subnet_cidr == null ? cidrsubnet(var.vpc_cidr, 4, 0) : var.origin_subnet_cidr
  availability_zone = var.origin_availability_zone == null ? data.aws_availability_zones.available.names[0] : var.origin_availability_zone
  lifecycle { prevent_destroy = true }
}
resource "aws_subnet" "rds" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = var.rds_subnet_cidrs == null ? cidrsubnet(var.vpc_cidr, 4, count.index + 1) : var.rds_subnet_cidrs[count.index]
  availability_zone = var.rds_availability_zones == null ? data.aws_availability_zones.available.names[count.index] : var.rds_availability_zones[count.index]
  lifecycle { prevent_destroy = true }
}
resource "aws_route_table" "origin" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
}
resource "aws_route_table_association" "origin" {
  subnet_id      = aws_subnet.origin.id
  route_table_id = aws_route_table.origin.id
}
resource "aws_security_group" "origin" {
  name   = "${local.name}-origin"
  vpc_id = aws_vpc.main.id
}

resource "aws_vpc_security_group_ingress_rule" "bootstrap_http" {
  for_each          = var.deployment_mode == "bootstrap" ? var.bootstrap_tester_cidrs : toset([])
  security_group_id = aws_security_group.origin.id
  description       = "Restricted bootstrap HTTP"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
  cidr_ipv4         = each.value
}

resource "aws_vpc_security_group_ingress_rule" "live_web" {
  for_each          = var.deployment_mode == "live" ? toset(["80", "443"]) : toset([])
  security_group_id = aws_security_group.origin.id
  description       = "Public web ingress for HTTPS and ACME or redirects"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_egress_rule" "origin_https" {
  for_each          = var.origin_https_egress_cidrs
  security_group_id = aws_security_group.origin.id
  description       = "Approved HTTPS destination"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = each.value
}
resource "aws_vpc_security_group_egress_rule" "bootstrap_public_https" {
  count             = var.deployment_mode == "bootstrap" && var.bootstrap_allow_public_https_egress ? 1 : 0
  security_group_id = aws_security_group.origin.id
  description       = "Operator-approved temporary bootstrap public HTTPS"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_egress_rule" "origin_mysql" {
  security_group_id            = aws_security_group.origin.id
  description                  = "Private RDS MySQL only"
  ip_protocol                  = "tcp"
  from_port                    = 3306
  to_port                      = 3306
  referenced_security_group_id = aws_security_group.rds.id
}
resource "aws_security_group" "rds" {
  name   = "${local.name}-rds"
  vpc_id = aws_vpc.main.id
  ingress {
    description     = "Application instance only"
    from_port       = 3306
    to_port         = 3306
    protocol        = "tcp"
    security_groups = [aws_security_group.origin.id]
  }
}
resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.rds[*].id
}
resource "aws_db_parameter_group" "main" {
  name   = local.name
  family = "mysql8.4"
  parameter {
    # The RDS parameter API represents ON as 1 for MySQL 8.4.
    name         = "require_secure_transport"
    value        = "1"
    apply_method = "immediate"
  }
}
resource "aws_db_instance" "main" {
  identifier                    = local.name
  engine                        = "mysql"
  engine_version                = "8.4"
  engine_lifecycle_support      = "open-source-rds-extended-support-disabled"
  instance_class                = var.rds_instance_class
  allocated_storage             = var.rds_storage_gib
  max_allocated_storage         = var.rds_max_storage_gib
  storage_type                  = "gp3"
  storage_encrypted             = true
  kms_key_id                    = local.legacy_storage_key_arn
  db_name                       = "hal_vms"
  username                      = "hatsoff_admin"
  manage_master_user_password   = true
  master_user_secret_kms_key_id = local.legacy_storage_key_arn
  multi_az                      = false
  publicly_accessible           = false
  db_subnet_group_name          = aws_db_subnet_group.main.name
  vpc_security_group_ids        = [aws_security_group.rds.id]
  parameter_group_name          = aws_db_parameter_group.main.name
  backup_retention_period       = var.rds_backup_retention_days
  copy_tags_to_snapshot         = true
  deletion_protection           = true
  skip_final_snapshot           = false
  final_snapshot_identifier     = "${local.name}-final"
  lifecycle { prevent_destroy = true }
}
resource "aws_kms_key" "data" {
  description             = "HATSOFF production application data"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  lifecycle { prevent_destroy = true }
}
resource "aws_kms_alias" "data" {
  name          = "alias/${local.name}"
  target_key_id = aws_kms_key.data.key_id
}
resource "aws_s3_bucket" "private" {
  for_each = local.buckets
  bucket   = each.value
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_public_access_block" "private" {
  for_each                = aws_s3_bucket.private
  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_ownership_controls" "private" {
  for_each = aws_s3_bucket.private
  bucket   = each.value.id
  rule { object_ownership = "BucketOwnerEnforced" }
}
resource "aws_s3_bucket_server_side_encryption_configuration" "private" {
  for_each = aws_s3_bucket.private
  bucket   = each.value.id
  rule {
    bucket_key_enabled = contains(local.kms_encrypted_buckets, each.key)
    apply_server_side_encryption_by_default {
      sse_algorithm     = local.s3_encryption[each.key]
      kms_master_key_id = contains(local.kms_encrypted_buckets, each.key) ? aws_kms_key.data.arn : null
    }
  }
}
resource "aws_s3_bucket_policy" "private" {
  for_each = aws_s3_bucket.private
  bucket   = each.value.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Sid = "TLSOnly", Effect = "Deny", Principal = "*", Action = "s3:*", Resource = [each.value.arn, "${each.value.arn}/*"], Condition = { Bool = { "aws:SecureTransport" = "false" } } },
      { Sid = "DenyDifferentEncryptionAlgorithm", Effect = "Deny", Principal = "*", Action = "s3:PutObject", Resource = "${each.value.arn}/*", Condition = {
        Null = { "s3:x-amz-server-side-encryption" = "false" }, StringNotEquals = { "s3:x-amz-server-side-encryption" = local.s3_encryption[each.key] }
      } },
      { Sid = "DenyExplicitForeignKey", Effect = "Deny", Principal = "*", Action = "s3:PutObject", Resource = "${each.value.arn}/*", Condition = {
        Null = { "s3:x-amz-server-side-encryption-aws-kms-key-id" = "false" }, StringNotEquals = { "s3:x-amz-server-side-encryption-aws-kms-key-id" = aws_kms_key.data.arn }
      } },
      { Sid = "SignedPreviewExpiry", Effect = "Deny", Principal = "*", Action = "s3:GetObject", Resource = "${each.value.arn}/identity/*", Condition = { NumericGreaterThan = { "s3:signatureAge" = "60000" } } }
    ]
  })
}
resource "aws_s3_bucket_versioning" "private" {
  for_each = aws_s3_bucket.private
  bucket   = each.value.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_lifecycle_configuration" "releases" {
  bucket = aws_s3_bucket.private["releases"].id
  rule {
    id     = "expire-deployment-bundles"
    status = "Enabled"
    filter { prefix = "releases/" }
    expiration { days = 90 }
  }
}
resource "aws_sqs_queue" "dead" {
  for_each                  = toset(["jobs", "notifications", "ses-events"])
  name                      = "${local.name}-${each.key}-dlq"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
}
resource "aws_sqs_queue" "queue" {
  for_each                   = aws_sqs_queue.dead
  name                       = "${local.name}-${each.key}"
  visibility_timeout_seconds = 120
  receive_wait_time_seconds  = 20
  sqs_managed_sse_enabled    = true
  redrive_policy             = jsonencode({ deadLetterTargetArn = each.value.arn, maxReceiveCount = 5 })
}
resource "aws_sns_topic" "alerts" {
  count             = 1
  name              = "${local.name}-alerts"
  kms_master_key_id = aws_kms_key.notifications.arn
}
resource "aws_sns_topic_subscription" "mail" {
  count     = 1
  topic_arn = aws_sns_topic.alerts[0].arn
  protocol  = "email"
  endpoint  = var.alert_email
}
resource "aws_cloudwatch_metric_alarm" "dlq" {
  for_each            = aws_sqs_queue.dead
  alarm_name          = "${local.name}-${each.key}-dlq"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = each.value.name }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = aws_sns_topic.alerts[*].arn
}
resource "aws_ses_domain_identity" "mail" {
  count  = var.ses_domain == "" ? 0 : 1
  domain = var.ses_domain
}
resource "aws_ses_domain_dkim" "mail" {
  count  = length(aws_ses_domain_identity.mail)
  domain = aws_ses_domain_identity.mail[count.index].domain
}

resource "aws_ecr_repository" "image" {
  for_each             = toset(["api", "web", "redis"])
  name                 = "${local.name}-${each.key}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_iam_role" "instance" {
  name = "${local.name}-instance"
  assume_role_policy = jsonencode({
    Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.instance.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}
resource "aws_iam_instance_profile" "origin" {
  name = local.name
  role = aws_iam_role.instance.name
}
resource "aws_iam_role_policy" "instance" {
  role = aws_iam_role.instance.id
  policy = jsonencode({
    Version = "2012-10-17", Statement = concat([
      { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.private["releases"].arn}/releases/*" },
      { Effect = "Allow", Action = "secretsmanager:GetSecretValue", Resource = aws_secretsmanager_secret.runtime[var.deployment_mode].arn },
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"], Resource = [for r in aws_ecr_repository.image : r.arn] }
      ], var.deployment_mode == "live" || var.preserve_existing_customer_encryption ? [
      { Effect = "Allow", Action = ["kms:Decrypt", "kms:GenerateDataKey"], Resource = aws_kms_key.data.arn, Condition = { StringEquals = { "kms:ViaService" = "s3.${local.region}.amazonaws.com" } } },
      ] : [], var.preserve_existing_customer_encryption ? [
      { Effect = "Allow", Action = "kms:Decrypt", Resource = aws_kms_key.data.arn, Condition = { StringEquals = { "kms:ViaService" = "secretsmanager.${local.region}.amazonaws.com" } } },
      ] : [], var.deployment_mode == "live" ? [
      { Effect = "Allow", Action = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = [for q in aws_sqs_queue.queue : q.arn] },
      ] : [], var.deployment_mode == "live" ? [
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${aws_s3_bucket.private["documents"].arn}/identity/*" },
      ] : [], var.deployment_mode == "live" && var.ses_domain != "" && var.ses_sender_email != "" ? [
      { Effect = "Allow", Action = ["ses:SendEmail"], Resource = "arn:aws:ses:${local.region}:${data.aws_caller_identity.current.account_id}:identity/${var.ses_domain}",
      Condition = { StringEquals = { "ses:FromAddress" = var.ses_sender_email } } }
    ] : [])
  })
}
resource "aws_instance" "origin" {
  depends_on = [
    aws_route_table_association.origin,
    aws_vpc_security_group_egress_rule.origin_https,
    aws_vpc_security_group_egress_rule.bootstrap_public_https,
    aws_vpc_security_group_egress_rule.origin_mysql,
  ]
  ami                         = var.origin_ami_id == null ? data.aws_ssm_parameter.ubuntu.value : var.origin_ami_id
  instance_type               = var.origin_instance_type
  subnet_id                   = aws_subnet.origin.id
  vpc_security_group_ids      = [aws_security_group.origin.id]
  iam_instance_profile        = aws_iam_instance_profile.origin.name
  associate_public_ip_address = true
  disable_api_termination     = true
  user_data                   = file("${path.module}/bootstrap-host.sh")
  dynamic "credit_specification" {
    for_each = local.origin_is_burstable ? [1] : []
    content { cpu_credits = "standard" }
  }
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 2
  }
  root_block_device {
    encrypted   = true
    kms_key_id  = local.legacy_storage_key_arn
    volume_type = "gp3"
    volume_size = var.origin_ebs_size_gib
  }
  lifecycle {
    prevent_destroy = true
    precondition {
      condition     = contains(data.aws_ec2_instance_type.origin.supported_architectures, var.origin_architecture == "amd64" ? "x86_64" : "arm64")
      error_message = "The selected EC2 instance type does not support the configured AMI architecture."
    }
  }
}
resource "aws_eip" "origin" {
  domain   = "vpc"
  instance = aws_instance.origin.id
  lifecycle { prevent_destroy = true }
}
resource "aws_cloudwatch_metric_alarm" "instance" {
  alarm_name          = "${local.name}-ec2-health"
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed"
  dimensions          = { InstanceId = aws_instance.origin.id }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

resource "aws_iam_role" "deploy" {
  name = "${local.name}-github"
  assume_role_policy = jsonencode({
    Version = "2012-10-17", Statement = [{
      Effect = "Allow", Principal = { Federated = var.github_oidc_provider_arn }, Action = "sts:AssumeRoleWithWebIdentity",
      Condition = { StringEquals = {
        "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub" = "${local.github_oidc_subject}:environment:production"
        "token.actions.githubusercontent.com:ref" = "refs/heads/main"
      } }
    }]
  })
}
resource "aws_iam_role_policy" "deploy" {
  role = aws_iam_role.deploy.id
  policy = jsonencode({
    Version = "2012-10-17", Statement = [
      { Effect = "Allow", Action = "ssm:SendCommand", Resource = [aws_instance.origin.arn, aws_ssm_document.deploy.arn] },
      { Effect = "Allow", Action = "ssm:GetCommandInvocation", Resource = "*" }
    ]
  })
}
resource "aws_iam_role" "build" {
  name = "${local.name}-github-build"
  assume_role_policy = jsonencode({
    Version = "2012-10-17", Statement = [{
      Effect = "Allow", Principal = { Federated = var.github_oidc_provider_arn }, Action = "sts:AssumeRoleWithWebIdentity",
      Condition = { StringEquals = {
        "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub" = "${local.github_oidc_subject}:ref:refs/heads/main"
      } }
    }]
  })
}
resource "aws_iam_role_policy" "build" {
  role = aws_iam_role.build.id
  policy = jsonencode({
    Version = "2012-10-17", Statement = concat([
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchCheckLayerAvailability", "ecr:CompleteLayerUpload", "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart", "ecr:DescribeImages", "ecr:BatchGetImage"], Resource = [for r in aws_ecr_repository.image : r.arn] },
      { Effect = "Allow", Action = ["s3:PutObject", "s3:GetObject"], Resource = "${aws_s3_bucket.private["releases"].arn}/releases/*" },
      ], var.preserve_existing_customer_encryption ? [
      { Effect = "Allow", Action = ["kms:GenerateDataKey", "kms:Decrypt"], Resource = aws_kms_key.data.arn, Condition = { StringEquals = { "kms:ViaService" = "s3.${local.region}.amazonaws.com" } } },
    ] : [])
  })
}

resource "aws_ssm_document" "deploy" {
  name            = "${local.name}-release"
  document_type   = "Command"
  document_format = "JSON"
  content = jsonencode({
    schemaVersion = "2.2",
    parameters = {
      revision  = { type = "String", allowedPattern = "^[a-f0-9]{40}$" }
      operation = { type = "String", allowedValues = ["deploy", "rollback"] }
      mode      = { type = "String", allowedValues = ["bootstrap", "live"] }
    },
    mainSteps = [{
      action = "aws:runShellScript", name = "deploy",
      inputs = { timeoutSeconds = tostring(var.release_timeout_seconds), runCommand = [
        "#!/bin/bash",
        "set -eu",
        "sha='{{ revision }}'",
        "dir=/opt/hatsoff/releases/$sha",
        "test '{{ mode }}' = '${var.deployment_mode}'",
        "export VMS_DEPLOYMENT_MODE='${var.deployment_mode}'",
        "export VMS_RUNTIME_SECRET_ARN='${aws_secretsmanager_secret.runtime[var.deployment_mode].arn}'",
        "if [ '{{ operation }}' = rollback ]; then test -L /opt/hatsoff/current; exec bash /opt/hatsoff/current/release.sh \"$dir\" rollback; fi",
        "install -d -m 700 /opt/hatsoff/releases /etc/hatsoff \"$dir\"",
        "umask 077",
        "aws s3 cp s3://${aws_s3_bucket.private["releases"].bucket}/releases/$sha.tar.gz \"$dir/release.tar.gz\" --region ${local.region} --only-show-errors",
        "tar -xzf \"$dir/release.tar.gz\" -C \"$dir\"",
        "AWS_REGION=${local.region} bash \"$dir/release.sh\" \"$dir\""
      ] }
    }]
  })
}

output "instance_id" { value = aws_instance.origin.id }
output "origin_ipv4" { value = aws_eip.origin.public_ip }
output "release_bucket" { value = aws_s3_bucket.private["releases"].bucket }
output "documents_bucket" { value = aws_s3_bucket.private["documents"].bucket }
output "data_key_arn" { value = aws_kms_key.data.arn }
output "release_document" { value = aws_ssm_document.deploy.name }
output "deploy_role_arn" { value = aws_iam_role.deploy.arn }
output "rds_endpoint" { value = aws_db_instance.main.address }
output "rds_admin_secret" { value = aws_db_instance.main.master_user_secret[0].secret_arn }
output "build_role_arn" { value = aws_iam_role.build.arn }
output "ses_events_url" { value = aws_sqs_queue.queue["ses-events"].url }
output "jobs_url" { value = aws_sqs_queue.queue["jobs"].url }
output "notifications_url" { value = aws_sqs_queue.queue["notifications"].url }
output "ses_verification_token" { value = try(aws_ses_domain_identity.mail[0].verification_token, null) }
output "ses_dkim_tokens" { value = try(aws_ses_domain_dkim.mail[0].dkim_tokens, []) }
