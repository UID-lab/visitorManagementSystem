mock_provider "aws" {}

variables {
  vpc_cidr                  = "10.0.0.0/16"
  ses_domain                = "example.com"
  alert_email               = "ops@example.com"
  github_oidc_provider_arn  = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"
  owner                     = "test"
  cost_center               = "test"
  origin_https_egress_cidrs = ["192.0.2.24/32", "198.51.100.0/24"]
}

run "allows_only_the_approved_https_destinations" {
  command = plan

  plan_options {
    target = [aws_vpc_security_group_egress_rule.origin_https, aws_vpc_security_group_egress_rule.bootstrap_public_https]
  }

  assert {
    condition = (
      length(aws_vpc_security_group_egress_rule.bootstrap_public_https) == 0 &&
      toset(keys(aws_vpc_security_group_egress_rule.origin_https)) == var.origin_https_egress_cidrs &&
      alltrue([for cidr, rule in aws_vpc_security_group_egress_rule.origin_https :
        rule.cidr_ipv4 == cidr && rule.ip_protocol == "tcp" && rule.from_port == 443 && rule.to_port == 443
      ])
    )
    error_message = "Each approved destination must have exactly one TCP/443 rule."
  }
}

run "rejects_public_internet" {
  command = plan

  plan_options {
    target = [aws_vpc_security_group_egress_rule.origin_https]
  }
  variables {
    origin_https_egress_cidrs = ["0.0.0.0/0"]
  }
  expect_failures = [var.origin_https_egress_cidrs]
}

run "rejects_oversized_networks" {
  command = plan

  plan_options {
    target = [aws_vpc_security_group_egress_rule.origin_https]
  }
  variables {
    origin_https_egress_cidrs = ["0.0.0.0/1", "128.0.0.0/1"]
  }
  expect_failures = [var.origin_https_egress_cidrs]
}

run "rejects_empty_allowlist" {
  command = plan

  plan_options {
    target = [aws_vpc_security_group_egress_rule.origin_https]
  }
  variables {
    origin_https_egress_cidrs = []
  }
  expect_failures = [var.origin_https_egress_cidrs]
}

run "defaults_to_ssm_only_bootstrap" {
  command = plan
  plan_options {
    target = [aws_vpc_security_group_ingress_rule.bootstrap_http, aws_vpc_security_group_ingress_rule.live_web]
  }
  assert {
    condition     = length(aws_vpc_security_group_ingress_rule.bootstrap_http) == 0 && length(aws_vpc_security_group_ingress_rule.live_web) == 0
    error_message = "An empty tester allowlist must leave inbound ports closed."
  }
}

run "restricts_bootstrap_http_to_reviewed_testers" {
  command = plan
  plan_options {
    target = [aws_vpc_security_group_ingress_rule.bootstrap_http, aws_vpc_security_group_ingress_rule.live_web]
  }
  variables {
    bootstrap_tester_cidrs = ["192.0.2.24/32"]
  }
  assert {
    condition = length(aws_vpc_security_group_ingress_rule.bootstrap_http) == 1 && length(aws_vpc_security_group_ingress_rule.live_web) == 0 && alltrue([
      for rule in aws_vpc_security_group_ingress_rule.bootstrap_http :
      rule.from_port == 80 && rule.to_port == 80 && rule.cidr_ipv4 == "192.0.2.24/32"
    ])
    error_message = "Bootstrap must expose only HTTP to the explicitly approved tester."
  }
}

run "rejects_public_bootstrap_ingress" {
  command = plan
  plan_options {
    target = [aws_vpc_security_group_ingress_rule.bootstrap_http, aws_vpc_security_group_ingress_rule.live_web]
  }
  variables {
    bootstrap_tester_cidrs = ["0.0.0.0/0"]
  }
  expect_failures = [var.bootstrap_tester_cidrs]
}

run "live_opens_only_web_ports" {
  command = plan
  plan_options {
    target = [aws_vpc_security_group_ingress_rule.bootstrap_http, aws_vpc_security_group_ingress_rule.live_web]
  }
  variables {
    deployment_mode        = "live"
    bootstrap_tester_cidrs = ["192.0.2.24/32"]
  }
  assert {
    condition = (length(aws_vpc_security_group_ingress_rule.bootstrap_http) == 0 &&
    toset(keys(aws_vpc_security_group_ingress_rule.live_web)) == toset(["80", "443"]))
    error_message = "Live mode must remove tester rules and expose only the two public web ports."
  }
}

run "uses_s3_managed_encryption_for_new_release_storage" {
  command = plan
  plan_options {
    target = [aws_s3_bucket_server_side_encryption_configuration.private]
  }
  assert {
    condition = (
      one(one(aws_s3_bucket_server_side_encryption_configuration.private["releases"].rule).apply_server_side_encryption_by_default).sse_algorithm == "AES256" &&
      one(one(aws_s3_bucket_server_side_encryption_configuration.private["documents"].rule).apply_server_side_encryption_by_default).sse_algorithm == "aws:kms"
    )
    error_message = "New release storage must use SSE-S3 while identity evidence continues using KMS."
  }
}

run "preserves_existing_release_bucket_encryption" {
  command = plan
  plan_options {
    target = [aws_s3_bucket_server_side_encryption_configuration.private]
  }
  variables {
    preserve_existing_customer_encryption = true
  }
  assert {
    condition = (
      one(one(aws_s3_bucket_server_side_encryption_configuration.private["releases"].rule).apply_server_side_encryption_by_default).sse_algorithm == "aws:kms"
    )
    error_message = "An already-provisioned release bucket can retain its existing KMS configuration."
  }
}

run "allows_approved_bootstrap_https_without_placeholder_cidrs" {
  command = plan
  plan_options {
    target = [
      aws_vpc_security_group_egress_rule.bootstrap_public_https,
      aws_vpc_security_group_egress_rule.origin_https,
      aws_vpc_security_group_egress_rule.origin_mysql,
      aws_vpc_security_group_ingress_rule.bootstrap_http,
      aws_vpc_security_group_ingress_rule.live_web,
    ]
  }
  variables {
    origin_https_egress_cidrs           = []
    bootstrap_allow_public_https_egress = true
  }
  assert {
    condition = (
      length(aws_vpc_security_group_egress_rule.origin_https) == 0 &&
      length(aws_vpc_security_group_ingress_rule.bootstrap_http) == 0 &&
      length(aws_vpc_security_group_ingress_rule.live_web) == 0 &&
      one(aws_vpc_security_group_egress_rule.bootstrap_public_https).cidr_ipv4 == "0.0.0.0/0" &&
      one(aws_vpc_security_group_egress_rule.bootstrap_public_https).ip_protocol == "tcp" &&
      one(aws_vpc_security_group_egress_rule.bootstrap_public_https).from_port == 443 &&
      one(aws_vpc_security_group_egress_rule.bootstrap_public_https).to_port == 443 &&
      aws_vpc_security_group_egress_rule.origin_mysql.ip_protocol == "tcp" &&
      aws_vpc_security_group_egress_rule.origin_mysql.from_port == 3306 &&
      aws_vpc_security_group_egress_rule.origin_mysql.to_port == 3306
    )
    error_message = "Approved bootstrap opens only HTTPS egress, with private MySQL and no default ingress."
  }
}

run "rejects_public_bootstrap_egress_in_live_mode" {
  command = plan
  plan_options {
    target = [aws_vpc_security_group_egress_rule.bootstrap_public_https, aws_vpc_security_group_egress_rule.origin_https]
  }
  variables {
    deployment_mode                     = "live"
    bootstrap_allow_public_https_egress = true
  }
  expect_failures = [var.bootstrap_allow_public_https_egress]
}

run "removes_the_temporary_rule_with_restricted_live_egress" {
  command = plan
  plan_options {
    target = [aws_vpc_security_group_egress_rule.bootstrap_public_https, aws_vpc_security_group_egress_rule.origin_https]
  }
  variables {
    deployment_mode = "live"
  }
  assert {
    condition = (
      length(aws_vpc_security_group_egress_rule.bootstrap_public_https) == 0 &&
      toset(keys(aws_vpc_security_group_egress_rule.origin_https)) == var.origin_https_egress_cidrs
    )
    error_message = "Live mode must use only the approved destination rules."
  }
}
