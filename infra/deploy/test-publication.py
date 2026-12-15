"""Exercise the actual publisher with synthetic OCI layouts and mocked AWS/registry CLIs."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
IMAGE_MANIFEST = "application/vnd.oci.image.manifest.v1+json"
REGISTRY = "123456789012.dkr.ecr.ap-south-1.amazonaws.com"
REVISION = "1" * 40

MOCK = """#!/usr/bin/env python3
import hashlib, json, os, sys
from pathlib import Path
args = sys.argv[1:]
state_path = Path(os.environ['MOCK_STATE'])
state = json.loads(state_path.read_text())
def save():
    state_path.write_text(json.dumps(state))
if Path(sys.argv[0]).name == 'gh':
    assert args[:4] == ['api', '--paginate', '--method', 'GET']
    if args[4].endswith('/actions/workflows/ci.yml/runs'):
        assert all(filter in args for filter in ('branch=main', 'event=push', 'head_sha=' + os.environ['GITHUB_SHA']))
        assert '.conclusion == "success"' in args[-1]
        print('1234')
    elif args[4].endswith('/actions/runs/1234/jobs'):
        assert 'filter=latest' in args
        assert '.name == "publish" and .conclusion == "success"' in args[-1]
        if state.get('publish_job') == 'success':
            print('5678')
    else:
        sys.exit('Unexpected GitHub endpoint')
elif Path(sys.argv[0]).name == 'skopeo':
    assert args[:2] == ['copy', '--preserve-digests']
    layout = Path(args[-2].removeprefix('oci:'))
    name = layout.name
    assert args[-1].endswith('/' + name + ':' + os.environ['GITHUB_SHA'])
    if name == state.get('fail_copy'):
        sys.exit('simulated copy failure')
    assert name not in state['tags'], 'an immutable tag would be overwritten'
    state['tags'][name] = json.loads((layout / 'index.json').read_text())['manifests'][0]['digest']
    state['copies'].append(name)
    save()
    if name == state.get('lost_response'):
        sys.exit('simulated lost copy response')
elif args[:2] == ['ecr', 'batch-get-image']:
    name = args[args.index('--repository-name') + 1]
    assert args[args.index('--accepted-media-types') + 1] == 'application/vnd.oci.image.manifest.v1+json'
    if name == state.get('fail_lookup'):
        sys.exit('AccessDenied')
    if name in state['tags']:
        print(json.dumps({'images': [{'imageId': {'imageDigest': state['tags'][name]}}], 'failures': []}))
    else:
        print(json.dumps({'images': [], 'failures': [{'failureCode': 'ImageNotFound'}]}))
elif args[:2] == ['s3api', 'put-object']:
    import base64
    assert args[args.index('--key') + 1] == 'releases/' + os.environ['GITHUB_SHA'] + '.tar.gz'
    assert state['tags'].keys() == {'api', 'web', 'redis'}
    assert args[args.index('--if-none-match') + 1] == '*'
    body = Path(args[args.index('--body') + 1]).read_bytes()
    checksum = base64.b64encode(hashlib.sha256(body).digest()).decode()
    assert args[args.index('--checksum-sha256') + 1] == checksum
    assert args[args.index('--checksum-algorithm') + 1] == 'SHA256'
    if 'bundle' in state:
        sys.exit('PreconditionFailed')
    Path(os.environ['MOCK_BUNDLE']).write_bytes(body)
    state['bundle'] = checksum
    save()
    if state.get('lose_bundle_response'):
        sys.exit('RequestTimeout')
    print(json.dumps({'ChecksumSHA256': checksum}))
elif args[:2] == ['s3api', 'head-object']:
    assert args[args.index('--checksum-mode') + 1] == 'ENABLED'
    if state.get('deny_bundle_read'):
        sys.exit('AccessDenied')
    print(state['bundle'])
else:
    sys.exit('Unexpected command: ' + str(args))
"""


class PublicationTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.state = self.root / "state.json"
        self.bundle = self.root / "bundle.tar.gz"
        self.state.write_text(json.dumps({"tags": {}, "copies": []}))
        for cli in ("aws", "skopeo", "gh"):
            mock = self.root / cli
            mock.write_text(MOCK)
            mock.chmod(0o700)
        self.expected = {}
        for name in ("api", "web", "redis"):
            layout = self.root / name
            blobs = layout / "blobs/sha256"
            blobs.mkdir(parents=True)

            def blob(content):
                digest = hashlib.sha256(content).hexdigest()
                (blobs / digest).write_bytes(content)
                return {"digest": "sha256:" + digest, "size": len(content)}

            config = blob(b'{"os":"linux","architecture":"arm64"}')
            config["mediaType"] = "application/vnd.oci.image.config.v1+json"
            layer = blob(name.encode())
            self.expected[name] = blob(json.dumps({
                "schemaVersion": 2, "config": config, "layers": [layer],
            }).encode())["digest"]
            (layout / "index.json").write_text(json.dumps({"manifests": [{
                "mediaType": IMAGE_MANIFEST, "digest": self.expected[name],
            }]}))
            (self.root / f"{name}.digest").write_text(self.expected[name] + "\n")

    def update_state(self, **values):
        self.state.write_text(json.dumps(json.loads(self.state.read_text()) | values))

    def publish(self, success):
        result = subprocess.run(["bash", "infra/deploy/publish.sh", self.root], cwd=ROOT, text=True,
            env=os.environ | {
                "PATH": f"{self.root}:{os.environ['PATH']}",
                "MOCK_STATE": str(self.state), "MOCK_BUNDLE": str(self.bundle),
                "REGISTRY": REGISTRY, "API_REPOSITORY": "api", "WEB_REPOSITORY": "web",
                "REDIS_REPOSITORY": "redis", "PRODUCTION_ARCH": "arm64",
                "RELEASE_BUCKET": "test-bucket", "GITHUB_SHA": REVISION,
            }, capture_output=True)
        self.assertEqual(result.returncode == 0, success, result.stdout + result.stderr)
        return result

    def test_clean_publish_and_verified_retry(self):
        self.publish(True)
        self.publish(True)
        self.assertEqual(json.loads(self.state.read_text())["copies"], ["api", "web", "redis"])
        with tarfile.open(self.bundle) as archive:
            self.assertEqual(archive.extractfile("./revision").read().decode().strip(), REVISION)
            self.assertEqual(archive.extractfile("./architecture").read().decode().strip(), "arm64")
            self.assertEqual(archive.extractfile("./images.env").read().decode().splitlines(), [
                f"{name.upper()}_IMAGE={REGISTRY}/{name}@{self.expected[name]}"
                for name in ("api", "web", "redis")
            ])
            hostname = "www.hatsoff-training.co.in"
            for file in ("nginx-production.conf.example", "nginx-acme-only.conf.example"):
                nginx = archive.extractfile("./" + file).read().decode()
                self.assertIn(f"server_name {hostname};", nginx)
            nginx = archive.extractfile("./nginx-production.conf.example").read().decode()
            for file in ("fullchain.pem", "privkey.pem"):
                self.assertIn(f"/etc/letsencrypt/live/{hostname}/{file}", nginx)
            env_example = (ROOT / "infra/deploy/runtime.env.example").read_text()
            for key in ("RESET_PUBLIC_ORIGIN", "CORS_ORIGINS"):
                self.assertIn(f"{key}=https://{hostname}\n", env_example)

    def test_resumes_partial_publish_and_accepts_matching_lost_response(self):
        self.update_state(fail_copy="web")
        self.publish(False)
        self.assertFalse(self.bundle.exists())
        self.update_state(fail_copy=None, lost_response="web")
        self.publish(True)
        self.assertEqual(json.loads(self.state.read_text())["copies"], ["api", "web", "redis"])

    def test_recovers_from_lost_s3_put_response(self):
        self.update_state(lose_bundle_response=True)
        self.assertIn("RequestTimeout", self.publish(False).stderr)
        original_bundle = self.bundle.read_bytes()
        self.publish(True)
        self.assertEqual(self.bundle.read_bytes(), original_bundle)
        self.assertEqual(json.loads(self.state.read_text())["copies"], ["api", "web", "redis"])

    def test_deploy_requires_successful_publish_job(self):
        for publish_job in ("missing", "skipped", "failure", "success"):
            with self.subTest(publish_job=publish_job):
                self.update_state(publish_job=publish_job)
                result = subprocess.run(
                    ["bash", "infra/deploy/verify-publication.sh", "UID-lab/visitorManagementSystem", REVISION],
                    cwd=ROOT, text=True, capture_output=True,
                    env=os.environ | {
                        "PATH": f"{self.root}:{os.environ['PATH']}",
                        "MOCK_STATE": str(self.state), "GITHUB_SHA": REVISION,
                    },
                )
                self.assertEqual(result.returncode == 0, publish_job == "success", result.stdout + result.stderr)

    def test_rejects_mismatched_immutable_tag(self):
        self.update_state(tags={"api": "sha256:" + "0" * 64})
        self.assertIn("Immutable ECR tag", self.publish(False).stderr)
        self.assertFalse(self.bundle.exists())

    def test_rejects_tampering_before_aws(self):
        layer = hashlib.sha256(b"redis").hexdigest()
        (self.root / "redis/blobs/sha256" / layer).write_bytes(b"tampered")
        self.publish(False)
        self.assertEqual(json.loads(self.state.read_text())["tags"], {})

    def test_aborts_on_authorization_error(self):
        self.update_state(fail_lookup="api")
        self.assertIn("AccessDenied", self.publish(False).stderr)
        self.assertFalse(self.bundle.exists())

    def test_rejects_wrong_or_unverifiable_bundle(self):
        self.publish(True)
        self.update_state(deny_bundle_read=True)
        self.assertIn("authorized operator", self.publish(False).stderr)
        self.update_state(deny_bundle_read=False, bundle="wrong-checksum")
        self.assertIn("S3 bundle checksum mismatch", self.publish(False).stderr)


if __name__ == "__main__":
    unittest.main()
