# Active Nodes · proposed directory extension

The visible tab checks the official gateway every 30 seconds. Its HTTPS
/health response can identify the San Francisco deployment with region
`sfo3`. Reporting the region alone never establishes public node status.
A live gateway node requires a 64-hex node ID (optional nd- prefix),
node_enabled true, network_mode public and no explicit network shutdown.

The proposed GET /bootstrap/v1/catalog?directory=1 uses the existing v1
catalog signature and key. Only this view may add a signed directory
object per peer, for example

```json
{"operator":"independent","permanent_network_name":"Silver Falcon",
 "last_seen":1800000000,"network_mode":"public","node_enabled":true}
```

The publisher must derive the name from the permanent registration bound
to the authenticated operator and node, never a self-selected label.
Use operator apesoft and region sfo3 for the corresponding managed node.
Only publish consenting operators. last_seen is the Unix second of the
last authenticated service observation. Entries expire after 90 seconds
or at catalog expiry, whichever is first. No cached fallback or peer
requests. No changes to routing, node selection or reward eligibility.

Only the gateway sees the requesting IP. No cookies, wallet identifiers,
message content or referrer are sent. Directory results live in memory
for the visible view. Confirm public name disclosure, consent and gateway
log retention with Canadian counsel before enabling publication.
