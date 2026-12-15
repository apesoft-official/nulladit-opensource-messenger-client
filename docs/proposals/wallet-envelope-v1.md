# Wallet chat activation for one signed-in session

This revision supersedes the earlier single-envelope proposal. A linked wallet holder can send new messages from a signed-in browser without access to the original device. One additional signature grants sending authority until logout or session expiry. Losing control of that wallet can therefore allow someone to send messages. No additional reading, enrollment, device replacement or contact editing permission is granted.

## Client behaviour

Offer the composer only in a wallet-only Era session when the authenticated contacts response advertises `send_authorization` equal to `wallet-chat-session-v1` and the selected contact is mutual. The registered device uses its existing signing path. Older nodes retain the encrypted-inbox view. The Phantom Ethereum login flow cannot obtain an Era block reference here.

For a verified contact, type a message and choose **Send**. The first send displays the scope and comparison code inline and opens the linked wallet directly. Check the code in the wallet before signing. Inbox refresh and switching verified contacts within the same session need no further wallet signature. An inbox refresh preserves the draft in this tab. A full page reload ends the session.

A new browser may lack the original Whitelist record. Mutual approval alone does not verify the encryption key. Open **Verify** in the chat. On the original browser open **Whitelist**, expand **Saved keys and withdrawal**, select that contact and expand **Saved contact key**. Alternatively ask the contact directly for the key from their registered device over an independently trusted channel. Compare all 11 groups, including letter case. The display groups the full key without truncation. Stop if anything differs or you cannot confirm it. This is a human comparison. There is no paste box, automatic approval or message submission during verification.

**Keys match · this session only** keeps the comparison in memory. **Keys match · remember here** explicitly saves the public key in local browser storage for this gateway, chain, wallet, account and peer, where Web Locks are available. This local preference grants no contact permissions. The matching check can be removed under **About device keys**. A conflict with a saved key blocks sending and never overwrites it. Do not clear browser data to troubleshoot, as doing so can erase the original messaging keys.

## Public interface

Generate a non-exportable in-memory Ed25519 signing key for this signed-in session. Never register it. Each explicit send uses the existing v1 encrypted envelope, Era message reference and 500 Unicode character limit. Send one request to `POST /submit` with `session_token`, `sender`, `signed` and `wallet_send`. The latter has four fields.

| Field | Meaning |
| --- | --- |
| version | Literal string `wallet-chat-session-v1` |
| device_public | Temporary Ed25519 public key, standard padded base64 |
| expires | Exact expiry of the current signed-in session in Unix seconds |
| signature | Linked wallet's EIP-191 personal signature on the text below, 65 bytes in 0x-prefixed hex |

Hash the compact JSON array of capability literal, session token, sender ID, expiry and temporary signing public key in that order using UTF-8 SHA-256. Use ASCII strings and an integer expiry. Encode the digest in lowercase hex. Sign the following eight lines with LF separators and no final LF. Replace braces with actual values.

```
NULLADIT | Activate chat on this device
https://nulladit.org | ZKsync Era (324)
Allow this browser to send messages to mutual contacts until sign-out or expiry.
Further messages will not require wallet prompts. Check the code before signing.
No transaction, contact changes or access to encrypted history.
Code: {first 12 digest characters}
Expires (UTC): {YYYY-MM-DDTHH:mm:ssZ}
Session commitment: {full digest}
```

For each send, encrypt to the verified X25519 recipient key. Sign the ASCII domain `NULLADIT:session-message:v1:` followed immediately by the compact UTF-8 JSON object with keys `activation` (full digest), `envelope` (v1 envelope) and `recipient_key` (standard padded base64). Sort keys recursively. The `signed` field contains only the envelope and its base64 Ed25519 signature. The receiver reconstructs the signed object using the registered recipient key.

Require both signatures, the current linked wallet session, matching recipient key, active accounts, mutual approval and an unused envelope on every submission. Accept only an explicit positive response with a nonnegative integer index. Acceptance does not confirm delivery. Never retry automatically.

## Privacy and compatibility

The wallet provider can infer activation timing. The wallet prompt omits contact identities, message text, raw session token and nicknames. The gateway processes routing IDs, ciphertext and authorization for delivery. Keep the existing encrypted record only. Only the optional local comparison above adds persistent data. It stays on that browser until removed. There is no new transaction, server record, analytics, message inspection or disclosure to another service. Drafts and recent sent text are in memory until refresh or sign-out. Activation survives inbox refresh within the same page. Closing or reloading the page loses the temporary key. Session expiry or logout invalidates the grant. Replies remain encrypted for the original device. Confirm consent wording and provider handling with Canadian privacy counsel.

Build the standalone site with `npm ci` and `npm run build`. Install the existing browser test dependencies with `npm install --no-save --package-lock=false playwright@1.56.1 ethers@6.15.0`. Run both `node tests/browser-wallet-message.mjs` and `node tests/browser-mobile-chat.mjs` with `NULLADIT_TEST_BROWSER` set to each of chromium, firefox and webkit. Fixtures intercept all requests and use disposable identities. Check recipient decryption and original-device continuity separately with a compatible gateway. Installer upgrade and signing checks remain independent. No installer binary or distribution settings change here.
