# Mumbai production architecture and budget

Use one production VPC and one EC2 instance. Bootstrap uses the same infrastructure with restricted access and synthetic records. Live service uses the approved company subdomain and HTTPS directly on Nginx. No staging promotion is required.

| Service | What it does |
|---|---|
| EC2 and Elastic IP | Ubuntu 24.04 ARM64 `t4g.large` with 50 GiB encrypted gp3 runs Nginx, the API, worker, frontend, and Redis containers. The EIP remains associated with the same instance across phases. |
| RDS MySQL | Private Single-AZ MySQL 8.4 `db.t4g.medium`, 50 GiB gp3, 200 GiB autoscale maximum and 14 days of backup retention by default. Monitor CPU credits, disk, latency and connections. An instance or AZ outage can interrupt service. |
| S3 and KMS | Terraform state and release bundles use SSE-S3 by default. The private evidence bucket uses SSE-KMS and supports version recovery. Visitor deletion requires a separate decision. Keep the application evidence key recoverable. |
| ECR | Three private repositories for API/worker, web and Redis. CI scans both architectures and publishes only the configured platform with immutable commit tags and verified digests. |
| SES, SQS and SNS | SES v2 sends live application mail. SQS supports existing jobs and delivery outcomes, and dead-letter queues capture repeated failures. SNS delivers outcomes and operational alerts. |
| IAM and Secrets Manager | GitHub OIDC separates image publisher and deployment roles. EC2 can retrieve only the active phase's runtime secret. Keep migration credentials distinct and restrict access to the host. |
| SSM and CloudWatch | Session Manager replaces public SSH and provides encrypted port forwarding. Run Command handles deployment. CloudWatch monitors availability, EC2, RDS, application, email, queues and deployment failures. |

Production has no edge distribution, WAF, load balancer, autoscaling, managed container cluster, AWS-hosted DNS or certificate service dependency. Corporate DNS stays with its current owner. ACME certificates terminate on the EC2 Nginx origin.

## Cost assumptions

Budget approximately **US$110–155/month before tax** for a light baseline. An illustrative range is $45–55 for 730 hours of Graviton EC2, $45–60 for Single-AZ RDS compute, $10–15 for 100 GiB combined gp3, $3.65 for one IPv4 at $0.005/hour, and $6–20 for modest S3/ECR storage, two runtime secrets, KMS, SES/SQS and monitoring. This is a planning estimate. Price Mumbai using current on-demand rates, monthly email volume, retained evidence, internet egress, CPU credits, restore copies, additional snapshots and taxes. Confirm sizing with sustained isolated tests and set budget alerts before approval. [AWS Pricing Calculator](https://calculator.aws/)

## Encryption decisions

- **New infrastructure.** RDS, its managed master credential and application Secrets Manager secrets use their service-managed AWS KMS keys. EC2 root EBS remains encrypted and uses the account’s EBS default key, normally `alias/aws/ebs`. Check the account default before planning. S3 state and release artifacts use SSE-S3 and require TLS in transit. SQS uses SQS-managed encryption.
- **Identity evidence.** The application encrypts original photos and ID evidence before writing them to MySQL. Archived S3 objects are HTTPS-delivered JPEGs after application authorization. Keep a customer-managed KMS key on this bucket to control access independently of the bucket policy and support key-specific audit and recovery. Preserve the database encryption key and existing objects. Moving to client-encrypted S3 objects would require changing retrieval and restoring old objects under a separately approved plan.
- **SNS.** Keep a separate customer-managed key for encrypted alerts and SES outcomes. CloudWatch, EventBridge and SES require permissions to generate data keys and decrypt in order to publish. The AWS-managed SNS key cannot be edited to grant those permissions. The key policy limits service use to the approved topic context.
- **Cost and operations.** Budget roughly US$1 per customer-managed key per month before rotation charges and API usage. Two keys start at approximately US$2/month. Check the latest Mumbai request and rotation rates in the pricing calculator. Assign a key owner, retain key and IAM policies in version control, verify service grants before changes, audit key use, test recovery and alert on disabled keys or scheduled deletion.
- **Existing state.** The previous configuration used the evidence key for RDS, EC2, Secrets Manager and release artifacts. Set `preserve_existing_customer_encryption=true` before planning against those assignments. Keep both existing CMK resource addresses. Compare actual key IDs and bucket defaults to state, and stop if the plan changes encryption settings or replaces resources. An existing encrypted RDS instance or EBS volume may require a separate restoration or migration to change keys. The production plan guard reports destructive and encryption changes. [AWS KMS pricing](https://aws.amazon.com/kms/pricing/)

## Network and data decisions

- During bootstrap, leave inbound ports closed and use SSM. If direct HTTP is authorized, add specific tester public IPv4 networks to `bootstrap_tester_cidrs`. Terraform rejects broad ingress values. The dedicated bootstrap egress option can briefly permit public TCP/443 with approval. See the [runbook](DEPLOYMENT_RUNBOOK.md) for the restriction and removal steps. Public ports 80 and 443 are enabled only for approved live cutover.
- Use the smallest approved IPv4 CIDRs in `origin_https_egress_cidrs` for EC2 downloads, updates and AWS endpoints. Confirm all redirects, Ubuntu and Snap mirror networks, ECR and backing S3, SSM, Secrets Manager, RDS trust store, CloudWatch, SES, SQS and certificate renewal destinations. Outbound MySQL is restricted to the RDS security group.
- New evidence is archived to private, encrypted S3 only in live mode. The database retains booking metadata, encrypted originals, object keys and checksums. Branding remains in MySQL. Review retention, legal holds, access logging, and restores before moving or deleting originals.
