mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = { names = ["ap-south-1a", "ap-south-1b"] }
  }

  mock_data "aws_ec2_instance_type" {
    defaults = { supported_architectures = ["arm64"] }
  }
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
      jsondecode(aws_iam_role.build.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] ==
      "repo:UID-lab/visitorManagementSystem:ref:refs/heads/main" &&
      jsondecode(aws_iam_role.deploy.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] ==
      "repo:UID-lab/visitorManagementSystem:environment:production" &&
      alltrue([for role in [aws_iam_role.build, aws_iam_role.deploy] : (
        jsondecode(role.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:aud"] == "sts.amazonaws.com" &&
        jsondecode(role.assume_role_policy).Statement[0].Principal.Federated == var.github_oidc_provider_arn &&
        jsondecode(role.assume_role_policy).Statement[0].Action == "sts:AssumeRoleWithWebIdentity"
      )])
    )
    error_message = "Build and deployment must retain the exact approved OIDC subject, audience and provider."
  }

  assert {
    condition = (
      toset(keys(aws_ecr_repository.image)) == toset(["api", "web", "redis"]) &&
      alltrue([for repo in aws_ecr_repository.image : repo.image_tag_mutability == "IMMUTABLE"]) &&
      length(aws_ses_domain_identity.mail) == 0
    )
    error_message = "Bootstrap must plan immutable ECR repositories without requiring a verified SES domain."
  }
}
