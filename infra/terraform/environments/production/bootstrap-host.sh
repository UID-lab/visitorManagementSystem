#!/bin/bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
# Package repository access uses HTTPS through the origin egress allowlist.
sed -i 's|http://|https://|g' /etc/apt/sources.list.d/ubuntu.sources
apt-get -o Acquire::Retries=3 update
apt-get install -y docker.io docker-compose-v2 nginx certbot curl jq awscli ca-certificates
if ! snap list amazon-ssm-agent >/dev/null 2>&1; then snap install amazon-ssm-agent --classic; fi
snap start amazon-ssm-agent
systemctl enable --now docker
install -d -m 0700 /etc/hatsoff /opt/hatsoff /opt/hatsoff/releases
curl -fsSLo /etc/hatsoff/rds-global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
chmod 0644 /etc/hatsoff/rds-global-bundle.pem

# Metrics only. Review application logs for sensitive data before enabling forwarding.
agent_architecture=$(dpkg --print-architecture)
agent_package=$(mktemp --suffix=.deb)
trap 'rm -f "$agent_package"' EXIT
curl -fsSL --retry 3 --max-time 180 \
  "https://amazoncloudwatch-agent.s3.amazonaws.com/ubuntu/$agent_architecture/latest/amazon-cloudwatch-agent.deb" \
  -o "$agent_package"
dpkg -i "$agent_package"
install -m 0600 /dev/null /etc/hatsoff/cloudwatch-agent.json
cat > /etc/hatsoff/cloudwatch-agent.json <<'JSON'
{
  "agent": { "metrics_collection_interval": 60 },
  "metrics": {
    "namespace": "HATSOFF/Host",
    "append_dimensions": { "InstanceId": "${aws:InstanceId}" },
    "aggregation_dimensions": [["InstanceId"]],
    "metrics_collected": {
      "mem": { "measurement": ["mem_used_percent"] },
      "disk": { "measurement": ["used_percent"], "resources": ["/"], "drop_device": true }
    }
  }
}
JSON
/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
  -a fetch-config -m ec2 -s -c file:/etc/hatsoff/cloudwatch-agent.json

cat > /usr/local/sbin/hatsoff-readiness-metric <<'METRIC'
#!/bin/sh
set -eu
metadata=http://169.254.169.254/latest
token=$(curl -fsS --noproxy '*' --max-time 3 -X PUT -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' "$metadata/api/token")
instance_id=$(curl -fsS --noproxy '*' --max-time 3 -H "X-aws-ec2-metadata-token: $token" "$metadata/meta-data/instance-id")
healthy=0
if curl -fsS --max-time 5 http://127.0.0.1:8088/v1/health | jq -e '.status == "ok"' >/dev/null; then healthy=1; fi
aws cloudwatch put-metric-data --region ap-south-1 --namespace HATSOFF/Host --metric-name AppReady \
  --value "$healthy" --unit Count --dimensions InstanceId="$instance_id" --cli-connect-timeout 5 --cli-read-timeout 5
METRIC
chmod 0755 /usr/local/sbin/hatsoff-readiness-metric
cat > /etc/systemd/system/hatsoff-readiness.service <<'SERVICE'
[Unit]
Description=Publish HATSOFF local application readiness
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/hatsoff-readiness-metric
SERVICE
cat > /etc/systemd/system/hatsoff-readiness.timer <<'TIMER'
[Unit]
Description=Check HATSOFF readiness every minute
[Timer]
OnBootSec=1min
OnUnitActiveSec=1min
[Install]
WantedBy=timers.target
TIMER
systemctl daemon-reload
systemctl enable --now hatsoff-readiness.timer
