locals {
  sns_arn_prefix = "arn:${data.aws_partition.current.partition}:sns:${local.region}:${data.aws_caller_identity.current.account_id}"
}

resource "aws_kms_key" "notifications" {
  description             = "Encrypt HATSOFF production SNS alerts and mail delivery events"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  lifecycle { prevent_destroy = true }
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AccountKeyAdministration", Effect = "Allow", Action = "kms:*", Resource = "*",
        Principal = { AWS = "arn:${data.aws_partition.current.partition}:iam::${data.aws_caller_identity.current.account_id}:root" }
      },
      {
        Sid       = "PublishCloudWatchAlerts", Effect = "Allow", Resource = "*",
        Principal = { Service = ["cloudwatch.amazonaws.com", "events.amazonaws.com"] }, Action = ["kms:GenerateDataKey*", "kms:Decrypt"],
        Condition = { ArnEquals = { "kms:EncryptionContext:aws:sns:topicArn" = "${local.sns_arn_prefix}:${local.name}-alerts" } }
      },
      {
        Sid       = "PublishSesDeliveryEvents", Effect = "Allow", Resource = "*",
        Principal = { Service = "ses.amazonaws.com" }, Action = ["kms:GenerateDataKey*", "kms:Decrypt"],
        Condition = { ArnEquals = { "kms:EncryptionContext:aws:sns:topicArn" = "${local.sns_arn_prefix}:${local.name}-ses-events" } }
      }
    ]
  })
}
resource "aws_sns_topic" "ses_events" {
  name              = "${local.name}-ses-events"
  kms_master_key_id = aws_kms_key.notifications.arn
}
resource "aws_sns_topic_policy" "ses_events" {
  arn = aws_sns_topic.ses_events.arn
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow", Principal = { Service = "ses.amazonaws.com" }, Action = "sns:Publish",
      Resource  = aws_sns_topic.ses_events.arn,
      Condition = { StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id } }
    }]
  })
}
resource "aws_sesv2_configuration_set" "mail" {
  configuration_set_name = "hatsoff-vms-production"
  dynamic "delivery_options" {
    for_each = var.ses_delivery_options == null ? [] : [var.ses_delivery_options]
    content {
      tls_policy           = delivery_options.value.tls_policy
      max_delivery_seconds = delivery_options.value.max_delivery_seconds
      sending_pool_name    = delivery_options.value.sending_pool_name
    }
  }
  suppression_options { suppressed_reasons = ["BOUNCE", "COMPLAINT"] }
}
resource "aws_sesv2_configuration_set_event_destination" "outcomes" {
  configuration_set_name = aws_sesv2_configuration_set.mail.configuration_set_name
  event_destination_name = "mail-outcomes"
  depends_on             = [aws_sns_topic_policy.ses_events]
  event_destination {
    enabled              = true
    matching_event_types = ["DELIVERY", "BOUNCE", "COMPLAINT"]
    sns_destination { topic_arn = aws_sns_topic.ses_events.arn }
  }
}
resource "aws_sqs_queue_policy" "ses_events" {
  queue_url = aws_sqs_queue.queue["ses-events"].url
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow", Principal = { Service = "sns.amazonaws.com" }, Action = "sqs:SendMessage",
      Resource  = aws_sqs_queue.queue["ses-events"].arn,
      Condition = { ArnEquals = { "aws:SourceArn" = aws_sns_topic.ses_events.arn } }
    }]
  })
}
resource "aws_sns_topic_subscription" "ses_events" {
  topic_arn            = aws_sns_topic.ses_events.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.queue["ses-events"].arn
  raw_message_delivery = true
  depends_on           = [aws_sqs_queue_policy.ses_events]
}
resource "aws_cloudwatch_log_group" "runtime" {
  name              = "/hatsoff/production/runtime"
  retention_in_days = 30
  kms_key_id        = null
}
resource "aws_iam_role_policy" "logs" {
  role = aws_iam_role.instance.id
  policy = jsonencode({
    Version = "2012-10-17", Statement = [
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.runtime.arn}:*" },
      { Effect = "Allow", Action = "cloudwatch:PutMetricData", Resource = "*",
      Condition = { StringEquals = { "cloudwatch:namespace" = "HATSOFF/Host" } } }
    ]
  })
}
resource "aws_cloudwatch_metric_alarm" "queue_age" {
  for_each            = aws_sqs_queue.queue
  alarm_name          = "${each.value.name}-message-age"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateAgeOfOldestMessage"
  dimensions          = { QueueName = each.value.name }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = 60
  treat_missing_data  = "notBreaching"
  alarm_actions       = aws_sns_topic.alerts[*].arn
}
resource "aws_cloudwatch_metric_alarm" "rds_storage" {
  alarm_name          = "${local.name}-rds-free-storage"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 2
  comparison_operator = "LessThanThreshold"
  threshold           = 10737418240
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

resource "aws_cloudwatch_metric_alarm" "host_memory" {
  alarm_name          = "${local.name}-memory"
  namespace           = "HATSOFF/Host"
  metric_name         = "mem_used_percent"
  dimensions          = { InstanceId = aws_instance.origin.id }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = 85
  treat_missing_data  = "missing"
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

moved {
  from = aws_cloudwatch_metric_alarm.ec2_credits
  to   = aws_cloudwatch_metric_alarm.ec2_credits[0]
}

resource "aws_cloudwatch_metric_alarm" "ec2_credits" {
  count               = local.origin_is_burstable ? 1 : 0
  alarm_name          = "${local.name}-cpu-credits"
  namespace           = "AWS/EC2"
  metric_name         = "CPUCreditBalance"
  dimensions          = { InstanceId = aws_instance.origin.id }
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "LessThanThreshold"
  threshold           = 30
  treat_missing_data  = "missing"
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

resource "aws_cloudwatch_metric_alarm" "rds_cpu" {
  alarm_name          = "${local.name}-rds-cpu"
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = 80
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

resource "aws_cloudwatch_metric_alarm" "origin_disk" {
  alarm_name          = "${local.name}-root-disk"
  namespace           = "HATSOFF/Host"
  metric_name         = "disk_used_percent"
  dimensions          = { InstanceId = aws_instance.origin.id }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = 80
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

locals {
  runtime_signals = {
    ApiDurationMs = { pattern = "{ ($.msg = \"request.completed\") || ($.msg = \"request.failed\") }", value = "$.ms", statistic = "p95", threshold = 500 }
    ApiErrors     = { pattern = "{ ($.msg = \"request.failed\") && ($.status >= 500) }", value = "1", statistic = "Sum", threshold = 5 }
    SesFailures   = { pattern = "{ ($.msg = \"ses.outcome\") && (($.eventType = \"Bounce\") || ($.eventType = \"Complaint\")) }", value = "1", statistic = "Sum", threshold = 1 }
    OutboxRetries = { pattern = "{ ($.msg = \"notification.publish_retry\") || ($.msg = \"notification.outbox_failed\") }", value = "1", statistic = "Sum", threshold = 1 }
  }
}

resource "aws_cloudwatch_log_metric_filter" "runtime" {
  for_each       = local.runtime_signals
  name           = each.key
  pattern        = each.value.pattern
  log_group_name = aws_cloudwatch_log_group.runtime.name
  metric_transformation {
    name      = each.key
    namespace = "HATSOFF/Application"
    value     = each.value.value
  }
}

resource "aws_cloudwatch_metric_alarm" "runtime" {
  for_each            = local.runtime_signals
  alarm_name          = "${local.name}-${each.key}"
  namespace           = "HATSOFF/Application"
  metric_name         = each.key
  statistic           = each.value.statistic == "p95" ? null : each.value.statistic
  extended_statistic  = each.value.statistic == "p95" ? "p95" : null
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = each.value.threshold
  treat_missing_data  = "notBreaching"
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

resource "aws_cloudwatch_event_rule" "failed_deploy" {
  name = "${local.name}-release-failure"
  event_pattern = jsonencode({
    source        = ["aws.ssm"]
    "detail-type" = ["EC2 Command Status-change Notification"]
    detail = {
      "document-name" = [aws_ssm_document.deploy.name]
      status          = ["Failed", "TimedOut", "Cancelled"]
    }
  })
}

resource "aws_sns_topic_policy" "alerts" {
  arn = aws_sns_topic.alerts[0].arn
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "AllowEventBridge", Effect = "Allow", Principal = { Service = "events.amazonaws.com" },
      Action = "sns:Publish", Resource = aws_sns_topic.alerts[0].arn
      }, {
      Sid       = "AllowCloudWatch", Effect = "Allow", Principal = { Service = "cloudwatch.amazonaws.com" },
      Action    = "sns:Publish", Resource = aws_sns_topic.alerts[0].arn
      Condition = { StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id } }
      }, {
      Sid    = "AllowAccountRoot", Effect = "Allow", Principal = { AWS = "arn:${data.aws_partition.current.partition}:iam::${data.aws_caller_identity.current.account_id}:root" },
      Action = "sns:*", Resource = aws_sns_topic.alerts[0].arn
    }]
  })
}

resource "aws_cloudwatch_event_target" "failed_deploy" {
  rule = aws_cloudwatch_event_rule.failed_deploy.name
  arn  = aws_sns_topic.alerts[0].arn
}

resource "aws_cloudwatch_metric_alarm" "rds_pressure" {
  for_each = {
    DatabaseConnections = 100
    ReadLatency         = 0.020
    WriteLatency        = 0.020
  }
  alarm_name          = "${local.name}-rds-${lower(each.key)}"
  namespace           = "AWS/RDS"
  metric_name         = each.key
  dimensions          = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = each.value
  treat_missing_data  = "missing"
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

resource "aws_cloudwatch_metric_alarm" "origin_cpu" {
  alarm_name          = "${local.name}-ec2-cpu"
  namespace           = "AWS/EC2"
  metric_name         = "CPUUtilization"
  dimensions          = { InstanceId = aws_instance.origin.id }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = 80
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

resource "aws_cloudwatch_metric_alarm" "app_readiness" {
  alarm_name          = "${local.name}-app-readiness"
  namespace           = "HATSOFF/Host"
  metric_name         = "AppReady"
  dimensions          = { InstanceId = aws_instance.origin.id }
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  treat_missing_data  = "breaching"
  alarm_actions       = aws_sns_topic.alerts[*].arn
}
