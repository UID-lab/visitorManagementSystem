###############################################################################
# HAL VMS — AWS infra (Terraform). Region ap-south-1 (Mumbai).
# Stack: ECS Fargate (API + worker, same image), ALB Multi-AZ, RDS MySQL 8
# Multi-AZ + read replica, ElastiCache Redis, SQS queues + DLQs, S3 (docs,
# reports), Secrets Manager, CloudWatch, CloudFront in front of the SPA.
###############################################################################

terraform {
  required_version = ">= 1.7"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
  backend "s3" { bucket = "hal-vms-tfstate", key = "prod/terraform.tfstate", region = "ap-south-1", dynamodb_table = "hal-vms-tflock" }
}

variable "vpc_cidr" { default = "10.20.0.0/16" }
variable "container_image" { type = string }

module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 5.0"
  name    = "hal-vms"
  cidr    = var.vpc_cidr
  azs     = ["ap-south-1a", "ap-south-1b", "ap-south-1c"]
  # Private subnets host ECS + RDS + Redis (egress via NAT).
  private_subnets = ["10.20.1.0/24", "10.20.2.0/24", "10.20.3.0/24"]
  public_subnets  = ["10.20.101.0/24", "10.20.102.0/24", "10.20.103.0/24"]
  enable_nat_gateway = true
  single_nat_gateway = false
}

# ---------------- Database ----------------
resource "aws_rds_cluster_parameter_group" "mysql" {
  family = "mysql8.0"
  parameter { name = "character_set_server", value = "utf8mb4" apply_method = "immediate" }
}

resource "aws_db_parameter_group" "pg" { family = "mysql8.0", name = "hal-vms-pg" }

resource "aws_db_instance" "mysql" {
  identifier              = "hal-vms-mysql"
  engine                  = "mysql"
  engine_version          = "8.0"
  instance_class          = "db.r6g.large"
  allocated_storage       = 100
  storage_encrypted       = true
  multi_az                = true
  backup_retention_period = 35
  db_name                 = "hal_vms"
  username                = "vms_admin"
  password                = aws_secretsmanager_secret_version.db.secret_string
  db_subnet_group_name    = aws_db_subnet_group.main.name
  parameter_group_name    = aws_db_parameter_group.pg.name
  enabled_cloudwatch_logs_exports = ["audit", "error", "general"]
  deletion_protection     = true
}

resource "aws_db_instance" "replica" {
  identifier         = "hal-vms-mysql-replica"
  replicate_source_db = aws_db_instance.mysql.arn
  instance_class     = "db.r6g.large"
  publicly_accessible = false
  db_subnet_group_name = aws_db_subnet_group.main.name
}

resource "aws_db_subnet_group" "main" {
  name       = "hal-vms"
  subnet_ids = module.vpc.private_subnets
}

# ---------------- Redis ----------------
resource "aws_elasticache_replication_group" "redis" {
  replication_group_id = "hal-vms"
  description         = "sessions, OTP, rate limits, idempotency"
  engine              = "redis"
  node_type           = "cache.r6g.large"
  num_node_groups     = 1
  replicas_per_node_group = 2 # multi-AZ
  automatic_failover_enabled = true
  multi_az_enabled    = true
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  subnet_group_name  = aws_elasticache_subnet_group.main.name
}

resource "aws_elasticache_subnet_group" "main" { name = "hal-vms", subnet_ids = module.vpc.private_subnets }

# ---------------- SQS (+DLQ) ----------------
resource "aws_sqs_queue" "notifications_dlq" { name = "hal-vms-notifications-dlq", message_retention_seconds = 1209600 }
resource "aws_sqs_queue" "notifications" {
  name                       = "hal-vms-notifications"
  visibility_timeout_seconds = 60
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.notifications_dlq.arn, maxReceiveCount = 5 })
}
resource "aws_sqs_queue" "jobs_dlq" { name = "hal-vms-jobs-dlq", message_retention_seconds = 1209600 }
resource "aws_sqs_queue" "jobs" {
  name                       = "hal-vms-jobs"
  visibility_timeout_seconds = 300
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.jobs_dlq.arn, maxReceiveCount = 5 })
}

# ---------------- S3 ----------------
resource "aws_kms_key" "docs" {
  description             = "KMS key for visitor documents (SSE-KMS)"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

resource "aws_s3_bucket" "documents" { bucket = "hal-vms-documents-prod" }
resource "aws_s3_bucket_server_side_encryption_configuration" "documents" {
  bucket = aws_s3_bucket.documents.id
  rule { apply_server_side_encryption_by_default { kms_master_key_id = aws_kms_key.docs.arn, sse_algorithm = "aws:kms" } }
}
resource "aws_s3_bucket_lifecycle_configuration" "documents" {
  bucket = aws_s3_bucket.documents.id
  rule {
    id = "pii-expiry-tag"
    tags { key = "pii", value = "true" }
    expiration { days = 366 } # aligned with DB retention; app sweep is authoritative
  }
}
resource "aws_s3_bucket_public_access_block" "documents" {
  bucket = aws_s3_bucket.documents.id
  block_public_acls = true, block_public_policy = true, ignore_public_acls = true, restrict_public_buckets = true
}

# ---------------- Secrets ----------------
resource "aws_secretsmanager_secret" "db" { name = "hal-vms/db-master" }
resource "aws_secretsmanager_secret_version" "db" {
  secret_id     = aws_secretsmanager_secret.db.id
  secret_string = random_password.db.result
}
resource "random_password" "db" { length = 24, special = false }
resource "aws_secretsmanager_secret" "app" { name = "hal-vms/app" } # QR signing key, JWT secret, OTP pepper

# ---------------- ECS ----------------
resource "aws_ecs_cluster" "main" {
  name = "hal-vms"
  setting { name = "containerInsights", value = "enabled" }
}

resource "aws_ecr_repository" "api" {
  name = "hal-vms-api"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "KMS" }
}

resource "aws_iam_role" "task" { name = "hal-vms-task", assume_role_policy = data.aws_iam_policy_document.ecs_assume.json }
data "aws_iam_policy_document" "ecs_assume" {
  statement { actions = ["sts:AssumeRole"], principals { type = "Service", identifiers = ["ecs-tasks.amazonaws.com"] } }
}
resource "aws_iam_role_policy" "task" {
  role = aws_iam_role.task.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.documents.arn}/*" },
      { Effect = "Allow", Action = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = [aws_sqs_queue.notifications.arn, aws_sqs_queue.jobs.arn] },
      { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [aws_secretsmanager_secret.app.arn, aws_secretsmanager_secret.db.arn] },
      { Effect = "Allow", Action = ["ses:SendEmail", "sns:Publish"], Resource = "*" },
      { Effect = "Allow", Action = ["cloudwatch:PutMetricData", "xray:PutTraceSegments", "xray:PutTelemetryRecords"], Resource = "*" },
    ]
  })
}

resource "aws_ecs_task_definition" "api" {
  family             = "hal-vms-api"
  requires_compatibilities = ["FARGATE"]
  network_mode       = "awsvpc"
  cpu = 1024, memory = 2048
  execution_role_arn = aws_iam_role.task.arn
  task_role_arn      = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name = "api", image = var.container_image,
    essential = true, portMappings = [{ containerPort = 3000, protocol = "tcp" }],
    environment = [
      { name = "NODE_ENV", value = "production" },
      { name = "DB_HOST", value = aws_db_instance.mysql.address },
      { name = "DB_REPLICA_HOST", value = aws_db_instance.replica.address },
      { name = "SQS_NOTIFICATIONS_URL", value = aws_sqs_queue.notifications.url },
      { name = "SQS_JOBS_URL", value = aws_sqs_queue.jobs.url },
    ],
    secrets = [
      { name = "DB_PASSWORD", valueFrom = "${aws_secretsmanager_secret.db.arn}:password::" },
      { name = "QR_SIGNING_SECRET", valueFrom = "${aws_secretsmanager_secret.app.arn}:qr_signing::" },
      { name = "JWT_ACCESS_SECRET", valueFrom = "${aws_secretsmanager_secret.app.arn}:jwt_access::" },
      { name = "OTP_PEPPER", valueFrom = "${aws_secretsmanager_secret.app.arn}:otp_pepper::" },
    ],
    logConfiguration = { logDriver = "awslogs", options = {
      "awslogs-group" = "/ecs/hal-vms", "awslogs-region" = "ap-south-1", "awslogs-stream-prefix" = "api" } },
    healthCheck = { command = ["CMD-SHELL", "wget -qO- http://localhost:3000/v1/health || exit 1"], interval = 30, timeout = 5, retries = 3 },
  }])
}

resource "aws_ecs_task_definition" "worker" {
  family = "hal-vms-worker", requires_compatibilities = ["FARGATE"], network_mode = "awsvpc", cpu = 512, memory = 1024
  execution_role_arn = aws_iam_role.task.arn, task_role_arn = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name = "worker", image = var.container_image,
    environment = [{ name = "IS_WORKER", value = "true" }, { name = "NODE_ENV", value = "production" },
      { name = "SQS_NOTIFICATIONS_URL", value = aws_sqs_queue.notifications.url },
      { name = "SQS_JOBS_URL", value = aws_sqs_queue.jobs.url }],
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = "/ecs/hal-vms", "awslogs-region" = "ap-south-1", "awslogs-stream-prefix" = "worker" } },
  }])
}

resource "aws_ecs_service" "api" {
  name = "hal-vms-api", cluster = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count = 3 # spread across 3 AZs
  deployment_circuit_breaker { enable = true, rollback = true }
  deployment_minimum_healthy_percent = 100 # zero-downtime blue/green via ECS deployments
  load_balancer { target_group_arn = aws_lb_target_group.api.arn, container_name = "api", container_port = 3000 }
}

resource "aws_ecs_service" "worker" {
  name = "hal-vms-worker", cluster = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.worker.arn
  desired_count = 2
}

# ---------------- ALB ----------------
resource "aws_lb" "main" {
  name = "hal-vms", internal = false, load_balancer_type = "application", subnets = module.vpc.public_subnets
  enable_deletion_protection = true
}
resource "aws_lb_target_group" "api" {
  name = "hal-vms-api", port = 3000, protocol = "HTTP", vpc_id = module.vpc.vpc_id
  health_check { path = "/v1/health", interval = 15, healthy_threshold = 2, unhealthy_threshold = 3 }
  deregistration_delay = 15
}
resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn, port = 443, protocol = "HTTPS"
  certificate_arn = aws_acm_certificate.cert.arn
  default_action { type = "forward", target_group_arn = aws_lb_target_group.api.arn }
}
resource "aws_wafv2_web_acl" "alb" {
  name = "hal-vms", scope = "REGIONAL"
  default_action { allow = [] }
  rule {
    name = "AWSManagedCommon"
    priority = 1
    override_action { none = [] }
    statement { managed_rule_group_statement { vendor_name = "AWS", name = "AWSManagedRulesCommonRuleSet" } }
    visibility_config { cloudwatch_metrics_enabled = true, metric_name = "waf", sampled_requests_enabled = true }
  }
}
resource "aws_wafv2_web_acl_association" "alb" { resource_arn = aws_lb.main.arn, web_acl_arn = aws_wafv2_web_acl.alb.arn }

# ---------------- CloudFront (SPA + API) ----------------
resource "aws_cloudfront_distribution" "web" {
  enabled = true, is_ipv6_enabled = true
  origin { origin_id = "web", domain_name = aws_s3_bucket.site.website_endpoint }
  default_cache_behavior {
    target_origin_id = "web", viewer_protocol_policy = "redirect-to-https"
    allowed_methods = ["GET", "HEAD"], cached_methods = ["GET", "HEAD"]
    forwarded_values { query_string = false, cookies { forward = "none" } }
  }
  restrictions { geo_restriction { restriction_type = "none" } }
  viewer_certificate { cloudfront_default_certificate = true }
}

resource "aws_s3_bucket" "site" { bucket = "hal-vms-spa" }

# ---------------- CloudWatch alarms ----------------
resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  name = "api-5xx-rate", namespace = "AWS/ApplicationELB", metric_name = "HTTPCode_Target_5XX_Count"
  dimensions = { LoadBalancer = aws_lb.main.arn_suffix, TargetGroup = aws_lb_target_group.api.arn_suffix }
  statistic = "Sum", period = 60, evaluation_periods = 3, threshold = 5
  comparison_operator = "GreaterThanThreshold"
  alarm_actions = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_metric_alarm" "dlq_depth" {
  name = "notifications-dlq-depth", namespace = "AWS/SQS", metric_name = "ApproximateNumberOfMessagesVisible"
  dimensions = { QueueName = aws_sqs_queue.notifications_dlq.name }
  statistic = "Sum", period = 300, evaluation_periods = 1, threshold = 0
  comparison_operator = "GreaterThanThreshold", alarm_actions = [aws_sns_topic.alerts.arn]
}
resource "aws_sns_topic" "alerts" { name = "hal-vms-alerts" }
