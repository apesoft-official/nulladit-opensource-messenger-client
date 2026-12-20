# Proposed Aurora Passage health advertisement

The browser checks `GET /health` on the HTTPS gateway selected for its messaging session. For Aurora Passage v1 history transfer, a running gateway can advertise this capability by adding the following values to its existing public health response.

```json
{
  "service": "NULLADIT",
  "node_enabled": true,
  "capabilities": {
    "aurora_passage": {
      "version": 1,
      "history_transfer": true
    }
  }
}
```

Set `history_transfer` to `true` only when the gateway has the compatible history-transfer service running and accepting authenticated requests. Missing values, unsupported versions, or a stopped node leave the control unavailable. The client omits credentials and rejects redirects. It may reuse the check result for 30 seconds when rendering the chat again.

This draft advertisement reports gateway capability. Enabling the transfer control also requires a reviewed production client and authenticated transfer negotiation against the same gateway. The check submits no wallet address, session token, or message data.

## Checking the selected node

In the default source build, open Chat history and choose **Check this node again**.
This refreshes health and reads GET `/ratchet/v3/config` on the same HTTPS origin.
The [display check](../src/aurora-readiness.js) compares the profile, production flags,
release and SHA-256 fingerprint of the decoded Ed25519 receipt key against separate
[production and staging records](active-nodes.md). On December 19, 2026 the
[production gateway](https://node.nulladit.org/ratchet/v3/config) advertised
X25519 + ML-KEM-768 and SPQR v1. The [staging gateway](https://staging-node.nulladit.org/ratchet/v3/config)
advertised X25519 + Kyber1024 for testing. The [hosted beta](active-nodes.md#browser-build-and-message-evidence)
has a separate Aurora panel. See the [message label guide](https://nulladit.org/encryption/).
If a label is missing, the message profile remains unconfirmed. The source build keeps history transfer disabled.
Matching public configuration alone cannot authenticate a conversation or
authorize an update. A missing or changed profile leaves the conversation and
stored history untouched. An unavailable node can be checked again.

**Test this browser on staging** opens the separate public preflight only on
request. The address contains the public staging gateway and release. The
browser sends no referring URL. The selected node and, on navigation, staging
may see ordinary connection metadata such as IP address and browser type.
The client sends no chat data, device keys or wallet identifiers in these
checks and adds no telemetry or persistent results. Server retention and
cross-border processing require separate review with Canadian counsel.

See [Active Nodes](https://nulladit.org/?client=1&view=active-nodes) for the production release reported by each operator and its separate test build. The staging service offers a browser check. Live SPQR sessions and Vorticavium
require a published compatible transport, authenticated device exchange and
interoperability tests. This change includes no device installer.
