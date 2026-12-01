# Cross-device encrypted history recovery candidate

This candidate defines the browser-side encrypted package needed to show a
user's message history on another device. The source device decrypts its own
history in memory and encrypts the validated history under a user-controlled
recovery secret. A gateway may store only the opaque package. The recovery
secret and plaintext history are never sent to the gateway.

The package binds its format, account and monotonic revision as AES-256-GCM
associated data. The key is derived locally with PBKDF2-HMAC-SHA-256 using a
random 128-bit salt and 600,000 iterations. A clean browser rejects a wrong
secret, modified ciphertext, a different account and an older revision.

This module does not export the existing non-exportable IndexedDB identity
keys. It does not enroll a second messaging device, fan out new messages to
multiple device keys, revoke devices, or add gateway storage. Those require a
documented public gateway interface, authenticated device lifecycle, server
implementation and end-to-end integration tests. Until those pieces and the
reviewed ratchet provider are integrated, this remains a review candidate and
must not be described as production cross-device messaging.

Personal data affected: message bodies, contact account IDs, direction and
gateway sequence values. The purpose is user-requested history continuity.
Only ciphertext is intended for gateway retention; the client keeps plaintext
in memory while displaying it. Retention and deletion controls must be defined
by the gateway implementation and reviewed under the current Canadian-law
engineering note before production activation.
