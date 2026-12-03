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
