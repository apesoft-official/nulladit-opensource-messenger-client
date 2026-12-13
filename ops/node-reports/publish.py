"""Publish one local node observation. Run on the node, every 30 seconds."""
import argparse
import base64
import binascii
import ipaddress
import json
import re
import sys
import time
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

SERVICE = "https://nulladit-opensource.pages.dev/api/node-reports"
DOMAIN = b"NULLADIT:node-report:v1:"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def read_local(url, path):
    parts = urlsplit(url)
    if (parts.scheme != "http" or not ipaddress.ip_address(parts.hostname).is_loopback
            or parts.username or parts.password or parts.path != path or parts.query or parts.fragment):
        raise ValueError("Expected the configured loopback endpoint")
    # No browser request or visitor metadata participates in the observation.
    local = build_opener(ProxyHandler({}), NoRedirect())
    with local.open(url, timeout=3) as response:
        raw = response.read(32769)
    if len(raw) > 32768:
        raise ValueError("Oversized health report")
    health = json.loads(raw)
    if not isinstance(health, dict) or health.get("service") != "NULLADIT":
        raise ValueError("Unexpected local service")
    return health


def confirmed_profile(config):
    """Recognize only an exact advertised combination and publish its public ID."""
    expected = {
        "id": "nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768",
        "handshake_classical": "X25519",
        "handshake_post_quantum": "Kyber1024-round3-pre-FIPS-203",
        "continuous_classical": "X25519-Double-Ratchet",
        "continuous_post_quantum": "SPQR-v1-ML-KEM-768",
    }
    profile = config.get("crypto_profile")
    if (config.get("suite") == "nulladit-ratchet-multidevice-v3" and isinstance(profile, dict)
            and all(profile.get(field) == value for field, value in expected.items())):
        return expected["id"]
    return None


def observe(node_id, health):
    reported = health.get("node")
    matches = isinstance(reported, str) and reported.removeprefix("nd-") == node_id
    if health.get("node_enabled") is False:
        mode = "stopped"
    elif (matches and health.get("node_enabled") is True and health.get("network_mode") == "public"
          and health.get("decentralized_network_live") is not False):
        mode = "public"
    else:
        mode = "preview"
    # Only explicitly public release fields leave the node.
    release = health.get("release")
    if not isinstance(release, str) or not release.strip() or len(release) > 80:
        release = None
    updates = []
    fields = {"title", "version", "government_ordered", "claimed_jurisdiction"}
    source = health.get("installed_updates")
    if isinstance(source, list):
        for item in source[:20]:
            if isinstance(item, dict) and isinstance(item.get("title"), str):
                updates.append({field: item[field] for field in fields if field in item})
    report = dict(version=1, id=node_id, mode=mode, observed_at=int(time.time()),
                  release=release, installed_updates=updates)
    profile = confirmed_profile(health)
    if profile:
        report["security_profile"] = profile
    if health.get("messaging_registration") == "era-permanent-v1":
        report["registration"] = "era-permanent-v1"
    return report


def publish(args):
    if not re.fullmatch("[0-9a-f]{64}", args.node_id):
        raise ValueError("Invalid registered node ID")
    key = serialization.load_pem_private_key(Path(args.key).read_bytes(), password=None)
    if not isinstance(key, Ed25519PrivateKey):
        raise ValueError("Expected a dedicated Ed25519 reporting key")
    report = observe(args.node_id, read_local(args.health, "/health"))
    if args.aurora_config:
        try:
            config = read_local(args.aurora_config, "/ratchet/v3/config")
            revision = config.get("release")
            if (config.get("production") is False and config.get("suite") == "nulladit-ratchet-multidevice-v3"
                    and isinstance(revision, str) and re.fullmatch(r"[a-f0-9]{40}", revision)):
                report["aurora_staging_release"] = revision
                receipt_key = config.get("receipt_public")
                if isinstance(receipt_key, str):
                    try:
                        if len(base64.b64decode(receipt_key, validate=True)) == 32:
                            report["aurora_receipt_key"] = True
                    except (ValueError, binascii.Error):
                        pass
                profile = confirmed_profile(config)
                if profile:
                    report["aurora_staging_profile"] = profile
        except (OSError, ValueError):
            pass  # A staging outage must not suppress a healthy wallet gateway's report.
    if args.image_map and args.container:
        # Look up the immutable image of the currently running local container.
        import subprocess
        image = subprocess.check_output(["docker", "inspect", "--type", "container", "--format",
            "{{if .State.Running}}{{.Image}}{{end}}", args.container], text=True, timeout=4).strip()
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", image):
            raise ValueError("Cannot identify a running container")
        report["release"] = json.loads(Path(args.image_map).read_text()).get(image, report["release"])
    body = json.dumps(report, separators=(",", ":"), ensure_ascii=True).encode()
    signature = base64.b64encode(key.sign(DOMAIN + body)).decode()
    request = Request(SERVICE, data=body, headers={"Content-Type":"application/json", "X-Node-Signature":signature})
    with build_opener(NoRedirect()).open(request, timeout=8) as response:
        if response.status != 200 or json.loads(response.read(128)).get("accepted") is not True:
            raise ValueError("Directory did not accept the report")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node-id", required=True)
    parser.add_argument("--key", required=True, help="Operator-controlled Ed25519 PEM reporting key")
    parser.add_argument("--health", required=True)
    parser.add_argument("--aurora-config", help="Optional loopback /ratchet/v3/config on the SFO3 staging listener")
    parser.add_argument("--container")
    parser.add_argument("--image-map", help="Local JSON mapping of approved image IDs to installed release labels")
    args = parser.parse_args()
    if bool(args.container) != bool(args.image_map):
        parser.error("--container and --image-map must be supplied together")
    try:
        publish(args)
    except (ValueError, OSError, URLError) as error:
        sys.exit(f"Node report failed ({type(error).__name__})")
