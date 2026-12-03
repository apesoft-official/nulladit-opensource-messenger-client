# Aurora Passage review adapter

NOMC's ordinary `send`, `inbox`, and `decrypt` methods remain unchanged. The
cross-device history seam is disabled unless a caller explicitly supplies a
review adapter whose gate exactly identifies the reviewed Aurora Passage
candidate. The gate rejects signing or production authorization and rejects a
different source revision. No runtime configuration enables it automatically.

Each entry-point request must bind the manifest, passage session, both device
IDs, direction, epoch, 64-slot schedule, 4,097-byte inner frame size, 4,113-byte
outer frame size, a 32-byte hybrid key-confirmation value, and a confirmed
`NULLADIT-AURORA-PASSAGE-AES-256-GCM-V1` outer envelope with the correct source
or recipient role. Missing confirmation, downgrade-sized frames, unexpected
fields, and unconfirmed or wrong-role outer envelopes fail before delegation.\n\nThe complete external freshness challenge is repeated and matched exactly in\nboth enrolled-device approvals and the hybrid confirmation. It binds passage,\narchive head, epoch ID, checkpoint, both device IDs, issue/expiry times, and the\n64-byte-hex random nonce. Substitution, recorded approvals, identity mismatch,\nand incomplete challenge objects fail before delegation.\n\nThe request also requires the durable epoch controller profile, an exact epoch\ncheckpoint and expiry, serialized slot reservations, consumption of failed\nreservations, and destruction tombstones. Missing concurrency controls, stale\nor mismatched checkpoints, and rollback-shaped requests fail before delegation.\nThis review seam does not claim protection against rollback of the entire browser\nstorage volume; that still requires an external monotonic service.

The public seam delegates `sendHistoryTransfer` and `receiveHistoryTransfer` to
an independently supplied implementation. It does not copy a private protocol
implementation, invent a node endpoint, or grant node, governance, mining, or
administrative privileges. A production implementation still requires a
documented public protocol, exact artifact review, public interoperability
tests, and the normal human release approvals.

## Privacy and Canadian-law engineering note

This review seam adds no collection, telemetry, logging, storage, retention,
message inspection, or network request. Requests are passed in memory to the
explicitly supplied implementation. Any future implementation must separately
inventory its message content and metadata, purpose, consent or other legal
assumption, retention, access controls, interception implications, and cross-
border handling. Qualified Canadian counsel must review those facts; the
repository's legal research note is not legal approval.

## Dual-target status

The static website build includes the adapter source and its Node regression.
No client-only device installer exists in this repository, so installer build,
upgrade, uninstall, and cross-device interoperability remain blocked and this
change does not complete the mandatory dual-target maintenance sweep.
