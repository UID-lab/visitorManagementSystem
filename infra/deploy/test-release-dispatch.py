"""Run the production dispatcher with mock AWS and public health responses."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
COMMAND_ID = "3e631a10-bbbd-4208-a732-c18614472a6d"

AWS = """#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

args = sys.argv[1:]
assert args[:4] == ['--cli-connect-timeout', '5', '--cli-read-timeout', '10']
assert os.environ['AWS_MAX_ATTEMPTS'] == '1'
if args[4:6] == ['ssm', 'send-command']:
    assert args[args.index('--timeout-seconds')+1] == '120'
    if os.environ.get('FAIL_SEND'):
        sys.exit('private detail from command request')
    print(os.environ['COMMAND_ID'])
elif args[4:6] == ['ssm', 'get-command-invocation']:
    assert args[args.index('--query')+1] == '{Status:Status,ResponseCode:ResponseCode}'
    path = Path(os.environ['STATUS_FILE'])
    remaining = json.loads(path.read_text())
    result = remaining.pop(0)
    path.write_text(json.dumps(remaining))
    if isinstance(result, str):
        sys.exit(result + ' private detail from response')
    print(json.dumps(result))
else:
    sys.exit('Unknown AWS command')
"""


class ReleaseDispatchTest(unittest.TestCase):
    def dispatch(self, *status, **overrides):
        with tempfile.TemporaryDirectory() as tmp:
            workspace = Path(tmp)
            status_file = workspace / "status.json"
            status_file.write_text(json.dumps(status))
            if overrides.pop("EXPIRE_POLL_BUDGET", ""):
                clock = workspace / "clock.sh"
                clock.write_text("sleep() { SECONDS=2000; }\n")
                overrides["BASH_ENV"] = str(clock)
            for name, script in {
                "aws": AWS,
                "sleep": "#!/bin/sh\nexit 0\n",
                "curl": '#!/bin/sh\nprintf "%s\\n" "$HEALTH_RESPONSE"\n',
            }.items():
                executable = workspace / name
                executable.write_text(script)
                executable.chmod(0o700)
            return subprocess.run(
                ["bash", "infra/deploy/run-production-release.sh"], cwd=ROOT, text=True,
                capture_output=True, timeout=10,
                env=os.environ | {
                    "PATH": f"{tmp}:{os.environ['PATH']}", "COMMAND_ID": COMMAND_ID,
                    "STATUS_FILE": str(status_file), "REVISION": "1" * 40, "OPERATION": "deploy",
                    "DEPLOYMENT_MODE": "bootstrap", "INSTANCE_ID": "i-001",
                    "RELEASE_DOCUMENT": "hatsoff-blr-production-release",
                    "PUBLIC_ORIGIN": "https://www.hatsoff-training.co.in",
                    "HEALTH_RESPONSE": '{"status":"ok"}',
                } | overrides,
            )

    def test_waits_for_invocation_and_checks_success_exit_code(self):
        result = self.dispatch(
            "(InvocationDoesNotExist)", {"Status": "Delayed", "ResponseCode": -1},
            {"Status": "Success", "ResponseCode": 0},
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(COMMAND_ID, result.stdout)

    def test_rejects_success_with_nonzero_exit(self):
        result = self.dispatch({"Status": "Success", "ResponseCode": 3})
        self.assertEqual(result.returncode, 1)
        self.assertIn("without exit code 0", result.stderr)

    def test_rollback_reports_terminal_errors(self):
        for status in ("Failed", "Cancelled", "TimedOut"):
            with self.subTest(status=status):
                result = self.dispatch({"Status": status, "ResponseCode": -1}, OPERATION="rollback")
                self.assertEqual(result.returncode, 1)
                self.assertIn(status, result.stderr)

    def test_live_rejects_bad_health(self):
        for response in ('{"status":"error"}', "proxy returned HTML"):
            with self.subTest(response=response):
                result = self.dispatch(
                    {"Status": "Success", "ResponseCode": 0}, DEPLOYMENT_MODE="live",
                    HEALTH_RESPONSE=response,
                )
                self.assertEqual(result.returncode, 1)
                self.assertIn("public HTTPS health check failed", result.stderr)

    def test_polling_access_denied_fails_without_remote_details(self):
        result = self.dispatch("(AccessDeniedException)")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Verify workflow IAM", result.stderr)
        self.assertNotIn("private detail", result.stderr)

    def test_poll_deadline_fails_with_command_id(self):
        result = self.dispatch({"Status": "InProgress", "ResponseCode": -1}, EXPIRE_POLL_BUDGET="1")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Timed out waiting for SSM command", result.stderr)
        self.assertIn(COMMAND_ID, result.stderr)

    def test_ambiguous_send_requires_history_check(self):
        result = self.dispatch(FAIL_SEND="1")
        self.assertEqual(result.returncode, 1)
        self.assertIn("before dispatching again", result.stderr)
        self.assertNotIn("private detail", result.stderr)


if __name__ == "__main__":
    unittest.main()
