# Single-message wallet consent

Review proposal for NOMC web clients and independently packaged apps. Requires human approval before release. A linked wallet holder could send to an existing mutual contact without the registered device. This extends sending authority and changes the impact of losing control of that wallet. It grants no new read, device, enrollment or contact management permissions.

## Client behaviour

Only offer the second-browser composer in a live wallet-only Era session when the authenticated contacts response advertises `send_authorization` equal to `wallet-envelope-v1` and the selected contact is mutual. Keep registered-device sends unchanged. Older nodes keep showing the encrypted inbox. The Phantom Ethereum login flow cannot obtain an Era block reference here.

Use the exact saved contact key for this origin, chain, wallet and account when available. Otherwise require the user to enter the contact's public encryption key received independently and match it before wallet consent. A conflicting saved key stops sending. Never replace a pin. Discard a manual comparison on refresh. Replies remain encrypted to the original recipient device.

## Proposed interface

Use the existing v1 envelope, message reference and 500 Unicode character limit. Encrypt to the verified X25519 public key. Generate a single-use non-exportable Ed25519 signing key in memory and use the ordinary envelope signature format. Never register this key. Make exactly one request to `POST /submit` with `session_token`, `sender`, `signed` and `wallet_send`. The latter has four fields.

| Field | Meaning |
| --- | --- |
| version | Literal string `wallet-envelope-v1` |
| device_public | Single-use signing public key, standard padded base64 |
| expires | Integer Unix seconds within 120 seconds and no later than session expiry |
| signature | Linked wallet's EIP-191 personal signature on the text below, 65 bytes in 0x-prefixed hex |

Hash a compact JSON array using UTF-8 SHA-256. Use ASCII strings and integer values. In order, include the capability literal, session token, expiry, recipient public encryption key, single-use signing public key, envelope version, sender ID, recipient ID, ephemeral encryption public key, nonce, ciphertext and envelope signature. Use lowercase hex for the digest. Sign the following six lines with LF separators and no final LF. Replace braces with actual values.

```
NULLADIT | Authorize one encrypted message
https://nulladit.org | ZKsync Era (324)
Only sign if you just pressed Send and the code matches.
No transaction, account changes or access to history.
Code: {first 12 digest characters}
Expires (UTC): {YYYY-MM-DDTHH:mm:ssZ}
Envelope: {full digest}
```

Require both signatures, the linked wallet's current session, matching registered recipient key, active accounts, mutual approval and an unused envelope. Never install a temporary key in the trusted devices list. Never accept a session alone. Report acceptance only on an explicit positive response with a nonnegative integer index. Acceptance does not confirm delivery. No automatic retries.

## Privacy and release checks

The user initiates each send, checks the wallet code and approves one message. A wallet provider can infer timing and use of messaging. The prompt omits the addresses of contacts, message content, session token and nicknames. The gateway processes routing IDs, ciphertext and authorization for delivery. Retain the existing encrypted message record only. No new client storage, analytics, chain transaction or approval archive. Drafts and recent sent text are in memory until refresh or sign-out. Seek Canadian privacy and consent review for the additional wallet interaction before rollout.

Build the standalone site with `npm ci` and `npm run build`. Install the existing browser test dependencies with `npm install --no-save --package-lock=false playwright@1.56.1 ethers@6.15.0`. Run both `node tests/browser-wallet-message.mjs` and `node tests/browser-mobile-chat.mjs` with `NULLADIT_TEST_BROWSER` set to each of chromium, firefox and webkit. The fixtures intercept all requests and use disposable identities. Separately require an authorized compatible test node, recipient decryption and original-device continuity before production. Installer compatibility and signed upgrade validation remain separate release checks. No installer binary or distribution configuration is changed here.
