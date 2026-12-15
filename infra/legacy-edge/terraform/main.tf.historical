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

variable "environment" {
  type = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "Use staging or production."
  }
}
variable "region" {
  type    = string
  default = "ap-south-1"
}
variable "deployment_slug" {
  type    = string
  default = "blr"
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,11}$", var.deployment_slug))
    error_message = "Use a short lowercase namespace for this independent site."
  }
}
variable "branch_label" {
  type    = string
  default = "Bangalore"
}
variable "github_environment" {
  type    = string
  default = null
}
variable "vpc_cidr" { type = string }
variable "app_dns" { type = string }
variable "origin_dns" { type = string }
variable "viewer_certificate_arn" { type = string }
variable "ses_domain" {
  type    = string
  default = null
}
variable "alert_email" {
  type    = string
  default = null
}
variable "github_oidc_provider_arn" { type = string }
variable "origin_token" {
  type      = string
  sensitive = true
  validation {
    condition     = can(regex("^[a-fA-F0-9]{64}$", var.origin_token))
    error_message = "Supply 32 random bytes encoded as 64 hexadecimal digits."
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Application = "hatsoff-vms", Environment = var.environment, Branch = var.branch_label }
  }
}
provider "aws" {
  alias  = "edge"
  region = "us-east-1"
}

data "aws_caller_identity" "current" {}
data "aws_availability_zones" "available" { state = "available" }
data "aws_ssm_parameter" "al2023" { name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64" }
data "aws_ec2_managed_prefix_list" "cloudfront" { name = "com.amazonaws.global.cloudfront.origin-facing" }
data "aws_cloudfront_cache_policy" "disabled" { name = "Managed-CachingDisabled" }
data "aws_cloudfront_cache_policy" "assets" { name = "Managed-CachingOptimized" }
data "aws_cloudfront_origin_request_policy" "api" { name = "Managed-AllViewerExceptHostHeader" }
locals {
  name = "hatsoff-${var.deployment_slug}-${var.environment}"
  buckets = {
    documents = "${local.name}-docs-${data.aws_caller_identity.current.account_id}-${var.region}"
    releases  = "${local.name}-releases-${data.aws_caller_identity.current.account_id}-${var.region}"
  }
}

resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true
}
resource "aws_internet_gateway" "main" { vpc_id = aws_vpc.main.id }
resource "aws_subnet" "origin" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(var.vpc_cidr, 4, 0)
  availability_zone = data.aws_availability_zones.available.names[0]
}
resource "aws_subnet" "rds" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(var.vpc_cidr, 4, count.index + 1)
  availability_zone = data.aws_availability_zones.available.names[count.index]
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
  ingress {
    description     = "CloudFront origins only"
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    prefix_list_ids = [data.aws_ec2_managed_prefix_list.cloudfront.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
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
    name  = "require_secure_transport"
    value = "ON"
  }
}
resource "aws_db_instance" "main" {
  identifier                    = local.name
  engine                        = "mysql"
  engine_version                = "8.4"
  engine_lifecycle_support      = "open-source-rds-extended-support-disabled"
  instance_class                = "db.t4g.micro"
  allocated_storage             = 20
  max_allocated_storage         = 50
  storage_type                  = "gp3"
  storage_encrypted             = true
  kms_key_id                    = aws_kms_key.data.arn
  db_name                       = "hal_vms"
  username                      = "hatsoff_admin"
  manage_master_user_password   = true
  master_user_secret_kms_key_id = aws_kms_key.data.arn
  multi_az                      = false
  publicly_accessible           = false
  db_subnet_group_name          = aws_db_subnet_group.main.name
  vpc_security_group_ids        = [aws_security_group.rds.id]
  parameter_group_name          = aws_db_parameter_group.main.name
  backup_retention_period       = var.environment == "production" ? 7 : 1
  copy_tags_to_snapshot         = true
  deletion_protection           = var.environment == "production"
  skip_final_snapshot           = var.environment != "production"
  final_snapshot_identifier     = var.environment == "production" ? "${local.name}-final" : null
}
resource "aws_kms_key" "data" {
  description             = "HATSOFF ${var.environment} application data"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}
resource "aws_kms_alias" "data" {
  name          = "alias/${local.name}"
  target_key_id = aws_kms_key.data.key_id
}
resource "aws_secretsmanager_secret" "runtime" {
  name       = "${local.name}/runtime"
  kms_key_id = aws_kms_key.data.arn
}
resource "aws_secretsmanager_secret" "migration" {
  name       = "${local.name}/migration"
  kms_key_id = aws_kms_key.data.arn
}
resource "aws_s3_bucket" "private" {
  for_each = local.buckets
  bucket   = each.value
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
    bucket_key_enabled = true
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.data.arn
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
      { Sid = "DenyExplicitNonKMS", Effect = "Deny", Principal = "*", Action = "s3:PutObject", Resource = "${each.value.arn}/*", Condition = {
        Null = { "s3:x-amz-server-side-encryption" = "false" }, StringNotEquals = { "s3:x-amz-server-side-encryption" = "aws:kms" }
      } },
      { Sid = "DenyExplicitForeignKey", Effect = "Deny", Principal = "*", Action = "s3:PutObject", Resource = "${each.value.arn}/*", Condition = {
        Null = { "s3:x-amz-server-side-encryption-aws-kms-key-id" = "false" }, StringNotEquals = { "s3:x-amz-server-side-encryption-aws-kms-key-id" = aws_kms_key.data.arn }
      } },
      { Sid = "SignedPreviewExpiry", Effect = "Deny", Principal = "*", Action = "s3:GetObject", Resource = "${each.value.arn}/identity-preview/*", Condition = { NumericGreaterThan = { "s3:signatureAge" = "60000" } } }
    ]
  })
}
resource "aws_s3_bucket_lifecycle_configuration" "documents" {
  bucket = aws_s3_bucket.private["documents"].id
  rule {
    id     = "expire-identity-previews"
    status = "Enabled"
    filter { prefix = "identity-preview/" }
    expiration { days = 1 }
  }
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
  for_each                  = toset(["jobs", "notifications"])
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
  count = var.alert_email != null ? 1 : 0
  name  = "${local.name}-alerts"
}
resource "aws_sns_topic_subscription" "mail" {
  count     = var.alert_email != null ? 1 : 0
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
  count  = var.ses_domain != null ? 1 : 0
  domain = var.ses_domain
}
resource "aws_ses_domain_dkim" "mail" {
  count  = var.ses_domain != null ? 1 : 0
  domain = aws_ses_domain_identity.mail[0].domain
}

resource "aws_ecr_repository" "image" {
  for_each             = toset(["api", "web"])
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
    Version = "2012-10-17", Statement = [
      { Effect = "Allow", Action = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = [for q in aws_sqs_queue.queue : q.arn] },
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${aws_s3_bucket.private["documents"].arn}/identity-preview/*" },
      { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.private["releases"].arn}/releases/*" },
      { Effect = "Allow", Action = ["kms:Decrypt", "kms:GenerateDataKey"], Resource = aws_kms_key.data.arn, Condition = { StringEquals = { "kms:ViaService" = "s3.${var.region}.amazonaws.com" } } },
      { Effect = "Allow", Action = "secretsmanager:GetSecretValue", Resource = aws_secretsmanager_secret.runtime.arn },
      { Effect = "Allow", Action = "kms:Decrypt", Resource = aws_kms_key.data.arn, Condition = { StringEquals = { "kms:ViaService" = "secretsmanager.${var.region}.amazonaws.com" } } },
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"], Resource = [for r in aws_ecr_repository.image : r.arn] }
    ]
  })
}
resource "aws_instance" "origin" {
  ami                         = data.aws_ssm_parameter.al2023.value
  instance_type               = "t4g.small"
  subnet_id                   = aws_subnet.origin.id
  vpc_security_group_ids      = [aws_security_group.origin.id]
  iam_instance_profile        = aws_iam_instance_profile.origin.name
  associate_public_ip_address = true
  user_data                   = <<-SCRIPT
    #!/bin/bash
    set -e
    dnf install -y docker nginx
    systemctl enable --now docker
  SCRIPT
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 2
  }
  root_block_device {
    encrypted   = true
    kms_key_id  = aws_kms_key.data.arn
    volume_type = "gp3"
    volume_size = 24
  }
  lifecycle { ignore_changes = [ami] }
}
resource "aws_eip" "origin" {
  domain   = "vpc"
  instance = aws_instance.origin.id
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
        "token.actions.githubusercontent.com:sub" = "repo:UID-lab/visitorManagementSystem:environment:${coalesce(var.github_environment, var.environment)}"
      } }
    }]
  })
}
resource "aws_iam_role_policy" "deploy" {
  role = aws_iam_role.deploy.id
  policy = jsonencode({
    Version = "2012-10-17", Statement = [
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchCheckLayerAvailability", "ecr:CompleteLayerUpload", "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart", "ecr:DescribeImages", "ecr:BatchGetImage"], Resource = [for r in aws_ecr_repository.image : r.arn] },
      { Effect = "Allow", Action = "s3:PutObject", Resource = "${aws_s3_bucket.private["releases"].arn}/releases/*" },
      { Effect = "Allow", Action = ["kms:GenerateDataKey", "kms:Decrypt"], Resource = aws_kms_key.data.arn, Condition = { StringEquals = { "kms:ViaService" = "s3.${var.region}.amazonaws.com" } } },
      { Effect = "Allow", Action = "ssm:SendCommand", Resource = [aws_instance.origin.arn, aws_ssm_document.deploy.arn] },
      { Effect = "Allow", Action = "ssm:GetCommandInvocation", Resource = "*" }
    ]
  })
}

resource "aws_ssm_document" "deploy" {
  name            = "${local.name}-release"
  document_type   = "Command"
  document_format = "JSON"
  content = jsonencode({
    schemaVersion = "2.2",
    parameters    = { revision = { type = "String", allowedPattern = "^[a-f0-9]{40}$" } },
    mainSteps = [{
      action = "aws:runShellScript", name = "deploy",
      inputs = { timeoutSeconds = "420", runCommand = [
        "set -eu",
        "sha='{{ revision }}'",
        "dir=/opt/hatsoff/releases/$sha",
        "install -d -m 700 /opt/hatsoff/releases /etc/hatsoff \"$dir\"",
        "umask 077",
        "aws secretsmanager get-secret-value --secret-id ${aws_secretsmanager_secret.runtime.arn} --query SecretString --output text --region ${var.region} > /etc/hatsoff/runtime.env.new",
        "test -s /etc/hatsoff/runtime.env.new && test -s /etc/hatsoff/migration.env",
        "mv /etc/hatsoff/runtime.env.new /etc/hatsoff/runtime.env",
        "aws s3 cp s3://${aws_s3_bucket.private["releases"].bucket}/releases/$sha.tar.gz \"$dir/release.tar.gz\" --region ${var.region} --only-show-errors",
        "tar -xzf \"$dir/release.tar.gz\" -C \"$dir\"",
        "AWS_REGION=${var.region} bash \"$dir/release.sh\" \"$dir\""
      ] }
    }]
  })
}

output "instance_id" { value = aws_instance.origin.id }
output "origin_ipv4" { value = aws_eip.origin.public_ip }
output "distribution_dns" { value = aws_cloudfront_distribution.site.domain_name }
output "release_bucket" { value = aws_s3_bucket.private["releases"].bucket }
output "documents_bucket" { value = aws_s3_bucket.private["documents"].bucket }
output "data_key_arn" { value = aws_kms_key.data.arn }
output "release_document" { value = aws_ssm_document.deploy.name }
output "deploy_role_arn" { value = aws_iam_role.deploy.arn }
output "rds_endpoint" { value = aws_db_instance.main.address }
output "rds_admin_secret" { value = aws_db_instance.main.master_user_secret[0].secret_arn }
output "runtime_secret" { value = aws_secretsmanager_secret.runtime.arn }
output "migration_secret" { value = aws_secretsmanager_secret.migration.arn }
output "jobs_url" { value = aws_sqs_queue.queue["jobs"].url }
output "notifications_url" { value = aws_sqs_queue.queue["notifications"].url }
output "ses_verification_token" { value = try(aws_ses_domain_identity.mail[0].verification_token, null) }
output "ses_dkim_tokens" { value = try(aws_ses_domain_dkim.mail[0].dkim_tokens, []) }
