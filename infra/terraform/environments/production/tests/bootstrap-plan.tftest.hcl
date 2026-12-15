mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = { names = ["ap-south-1a", "ap-south-1b"] }
  }

  mock_data "aws_ec2_instance_type" {
    defaults = { supported_architectures = ["arm64"] }
  }
}

override_resource {
  target          = aws_s3_bucket.private["releases"]
  override_during = plan
  values          = { arn = "arn:aws:s3:::hatsoff-fixture-releases" }
}

override_resource {
  target          = aws_ecr_repository.image["api"]
  override_during = plan
  values          = { arn = "arn:aws:ecr:ap-south-1:123456789012:repository/hatsoff-blr-production-api" }
}

override_resource {
  target          = aws_ecr_repository.image["web"]
  override_during = plan
  values          = { arn = "arn:aws:ecr:ap-south-1:123456789012:repository/hatsoff-blr-production-web" }
}

override_resource {
  target          = aws_ecr_repository.image["redis"]
  override_during = plan
  values          = { arn = "arn:aws:ecr:ap-south-1:123456789012:repository/hatsoff-blr-production-redis" }
}

override_resource {
  target          = aws_kms_key.data
  override_during = plan
  values          = { arn = "arn:aws:kms:ap-south-1:123456789012:key/00000000-0000-0000-0000-000000000001" }
}

variables {
  vpc_cidr                            = "10.0.0.0/16"
  alert_email                         = "ops@example.test"
  github_oidc_provider_arn            = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"
  owner                               = "test"
  cost_center                         = "test"
  bootstrap_allow_public_https_egress = true
}

run "plans_bootstrap_vms_infrastructure" {
  command = plan

  assert {
    condition     = aws_instance.origin.instance_type == "t4g.large" && aws_db_instance.main.instance_class == "db.t4g.medium" && !aws_db_instance.main.multi_az && !aws_db_instance.main.publicly_accessible
    error_message = "Bootstrap must keep the approved EC2 and private single-AZ database defaults."
  }

  assert {
    condition     = length(aws_cloudwatch_metric_alarm.ec2_credits) == 1 && aws_cloudwatch_metric_alarm.ec2_credits[0].metric_name == "CPUCreditBalance"
    error_message = "The burstable EC2 default must retain the CPU credit alarm."
  }

  assert {
    condition = (
      aws_db_instance.main.storage_encrypted && aws_db_instance.main.deletion_protection &&
      aws_db_instance.main.backup_retention_period == 14 &&
      toset(keys(aws_secretsmanager_secret.runtime)) == toset(["bootstrap", "live"]) &&
      aws_ssm_document.deploy.name == "hatsoff-blr-production-release"
    )
    error_message = "Bootstrap must retain encrypted storage, backups, separate runtime secrets and the SSM release document."
  }

  assert {
    condition = (
      jsondecode(aws_iam_role.build.assume_role_policy).Statement[0].Condition.StringEquals == {
        "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        "token.actions.githubusercontent.com:sub" = "repo:UID-lab@230391551/visitorManagementSystem@1486781935:ref:refs/heads/main"
      } &&
      jsondecode(aws_iam_role.deploy.assume_role_policy).Statement[0].Condition.StringEquals == {
        "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        "token.actions.githubusercontent.com:sub" = "repo:UID-lab@230391551/visitorManagementSystem@1486781935:environment:production"
        "token.actions.githubusercontent.com:ref" = "refs/heads/main"
      } &&
      alltrue([for role in [aws_iam_role.build, aws_iam_role.deploy] : (
        length(jsondecode(role.assume_role_policy).Statement) == 1 &&
        toset(keys(jsondecode(role.assume_role_policy).Statement[0].Condition)) == toset(["StringEquals"]) &&
        jsondecode(role.assume_role_policy).Statement[0].Effect == "Allow" &&
        jsondecode(role.assume_role_policy).Statement[0].Principal.Federated == var.github_oidc_provider_arn &&
        jsondecode(role.assume_role_policy).Statement[0].Action == "sts:AssumeRoleWithWebIdentity"
      )])
    )
    error_message = "The build role requires the immutable main subject. The deploy role also requires the exact production environment and main ref."
  }

  assert {
    condition = (
      toset(keys(aws_ecr_repository.image)) == toset(["api", "web", "redis"]) &&
      alltrue([for repo in aws_ecr_repository.image : repo.image_tag_mutability == "IMMUTABLE"]) &&
      length(aws_ses_domain_identity.mail) == 0
    )
    error_message = "Bootstrap must plan immutable ECR repositories without requiring a verified SES domain."
  }

  assert {
    condition = (
      jsondecode(aws_iam_role_policy.build.policy).Statement == [
        {
          Effect   = "Allow"
          Action   = "ecr:GetAuthorizationToken"
          Resource = "*"
        },
        {
          Effect = "Allow"
          Action = [
            "ecr:BatchCheckLayerAvailability", "ecr:CompleteLayerUpload", "ecr:InitiateLayerUpload",
            "ecr:PutImage", "ecr:UploadLayerPart", "ecr:DescribeImages", "ecr:BatchGetImage",
          ]
          Resource = [for repo in aws_ecr_repository.image : repo.arn]
        },
        {
          Effect   = "Allow"
          Action   = ["s3:PutObject", "s3:GetObject"]
          Resource = "arn:aws:s3:::hatsoff-fixture-releases/releases/*"
        },
      ] &&
      one(one(aws_s3_bucket_server_side_encryption_configuration.private["releases"].rule).apply_server_side_encryption_by_default).sse_algorithm == "AES256"
    )
    error_message = "The publisher must be scoped to the ECR repositories and the release object prefix. SSE-S3 requires no KMS grants."
  }
}

run "keeps_existing_release_kms_checksum_access" {
  command = plan

  variables {
    preserve_existing_customer_encryption = true
  }

  assert {
    condition = (
      jsondecode(aws_iam_role_policy.build.policy).Statement[3] == {
        Effect    = "Allow"
        Action    = ["kms:GenerateDataKey", "kms:Decrypt"]
        Resource  = aws_kms_key.data.arn
        Condition = { StringEquals = { "kms:ViaService" = "s3.ap-south-1.amazonaws.com" } }
      } &&
      one(one(aws_s3_bucket_server_side_encryption_configuration.private["releases"].rule).apply_server_side_encryption_by_default).kms_master_key_id == aws_kms_key.data.arn
    )
    error_message = "Legacy SSE-KMS checksum verification must reuse the existing key and Mumbai S3 grant."
  }
}

run "preserves_existing_mumbai_origin_layout" {
  command = plan

  variables {
    origin_instance_type     = "m6g.large"
    origin_architecture      = "arm64"
    origin_ami_id            = "ami-00000000000000001"
    origin_availability_zone = "ap-south-1b"
    origin_subnet_cidr       = "10.0.48.0/20"
    rds_availability_zones   = ["ap-south-1b", "ap-south-1a"]
    rds_subnet_cidrs         = ["10.0.32.0/20", "10.0.16.0/20"]
    ses_delivery_options     = { tls_policy = "REQUIRE" }
  }

  assert {
    condition = (
      aws_instance.origin.instance_type == "m6g.large" &&
      aws_instance.origin.ami == "ami-00000000000000001" &&
      length(aws_instance.origin.credit_specification) == 0 &&
      length(aws_cloudwatch_metric_alarm.ec2_credits) == 0 &&
      aws_subnet.origin.availability_zone == "ap-south-1b" &&
      aws_subnet.origin.cidr_block == "10.0.48.0/20" &&
      tolist(aws_subnet.rds[*].availability_zone) == var.rds_availability_zones &&
      tolist(aws_subnet.rds[*].cidr_block) == var.rds_subnet_cidrs
    )
    error_message = "The ARM64 general-purpose origin must use pinned networking and AMI values without a burst credit setting or alarm."
  }

  assert {
    condition = (
      one(aws_db_parameter_group.main.parameter).name == "require_secure_transport" &&
      one(aws_db_parameter_group.main.parameter).value == "1" &&
      aws_sesv2_configuration_set.mail.delivery_options[0].tls_policy == "REQUIRE" &&
      aws_sesv2_configuration_set.mail.delivery_options[0].max_delivery_seconds == null &&
      toset(aws_sesv2_configuration_set_event_destination.outcomes.event_destination[0].matching_event_types) == toset(["DELIVERY", "BOUNCE", "COMPLAINT"])
    )
    error_message = "RDS must require TLS and SES must preserve a supplied TLS policy without inventing a timeout or changing outcome tracking."
  }
}

run "keeps_alerts_publishers_scoped" {
  command = plan

  override_data {
    target          = data.aws_caller_identity.current
    override_during = plan
    values          = { account_id = "123456789012" }
  }

  override_data {
    target          = data.aws_partition.current
    override_during = plan
    values          = { partition = "aws" }
  }

  override_resource {
    target          = aws_sns_topic.alerts[0]
    override_during = plan
    values          = { arn = "arn:aws:sns:ap-south-1:123456789012:hatsoff-blr-production-alerts" }
  }

  assert {
    condition = (
      [for statement in jsondecode(aws_sns_topic_policy.alerts.policy).Statement : statement.Sid] == ["AllowEventBridge", "AllowCloudWatch", "AllowAccountRoot"] &&
      alltrue([for statement in jsondecode(aws_sns_topic_policy.alerts.policy).Statement : statement.Resource == aws_sns_topic.alerts[0].arn]) &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[0].Principal.Service == "events.amazonaws.com" &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[0].Action == "sns:Publish" &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[1].Principal.Service == "cloudwatch.amazonaws.com" &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[1].Action == "sns:Publish" &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[1].Condition.StringEquals["aws:SourceAccount"] == "123456789012" &&
      jsondecode(aws_sns_topic_policy.alerts.policy).Statement[2].Principal.AWS == "arn:aws:iam::123456789012:root"
    )
    error_message = "Keep distinct SIDs, exact topic scope, service publish permissions and the CloudWatch source-account condition."
  }
}

run "rejects_invalid_ses_delivery_timeout" {
  command = plan

  variables {
    ses_delivery_options = { tls_policy = "REQUIRE", max_delivery_seconds = 0 }
  }

  expect_failures = [var.ses_delivery_options]
}

run "rejects_duplicate_database_availability_zones" {
  command = plan

  variables {
    rds_availability_zones = ["ap-south-1a", "ap-south-1a"]
  }

  expect_failures = [var.rds_availability_zones]
}

run "plans_live_ses_outcome_delivery" {
  command = plan

  variables {
    deployment_mode                     = "live"
    bootstrap_allow_public_https_egress = false
    origin_https_egress_cidrs           = ["1.1.1.1/32"]
    ses_domain                          = "mail.example.test"
    ses_sender_email                    = "visitors@mail.example.test"
  }

  assert {
    condition = (
      aws_ses_domain_identity.mail[0].domain == var.ses_domain &&
      aws_ses_domain_dkim.mail[0].domain == var.ses_domain &&
      aws_sesv2_configuration_set.mail.configuration_set_name == "hatsoff-vms-production" &&
      toset(aws_sesv2_configuration_set.mail.suppression_options[0].suppressed_reasons) == toset(["BOUNCE", "COMPLAINT"]) &&
      aws_sesv2_configuration_set_event_destination.outcomes.event_destination[0].enabled &&
      toset(aws_sesv2_configuration_set_event_destination.outcomes.event_destination[0].matching_event_types) == toset(["DELIVERY", "BOUNCE", "COMPLAINT"])
    )
    error_message = "Live SES must use the approved domain, DKIM, suppression and delivery outcome configuration."
  }

  assert {
    condition = (
      aws_sns_topic_subscription.ses_events.protocol == "sqs" &&
      aws_sns_topic_subscription.ses_events.raw_message_delivery &&
      alltrue([for name in ["jobs", "notifications", "ses-events"] :
        aws_sqs_queue.queue[name].sqs_managed_sse_enabled && aws_sqs_queue.dead[name].sqs_managed_sse_enabled
      ])
    )
    error_message = "The live worker must receive raw SES events through the existing encrypted SQS topology."
  }
}
