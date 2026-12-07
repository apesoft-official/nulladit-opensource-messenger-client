# Vorticavium Contact Seal browser trial

**Research branch.** This module exercises the browser-side sequence for the Quanographics contact approval project. It is not wired to the deployed Contacts screen or the deployed Aurora ratchet.

The two browsers verify pre-pinned device signing and encryption keys. Each sends a signed approval inside an encrypted envelope. The sender publishes an encrypted one-use QR seed to a separate HTTPS contact relay only after both approvals have been verified. Both endpoints render the same QR image from the authenticated seed. The recipient derives a provisional key after opening the QR and proves possession of that key. The sender confirms it back before the recipient exposes the key as complete. An independent contribution in the enrollment code travels outside the site and both relays. The routable identifier is independent of this contribution. The tested protocol uses classical WebCrypto primitives and makes no post-quantum guarantee.

The contact relay adapter uses a dedicated origin distinct from the website and message origin, without cookies, redirects or referrers. Only an opaque route, a slot label and a sealed envelope are used. A conforming separate relay must store each occupied slot once, acknowledge identical retries, apply expiration, and address access control and abuse separately. The in-memory test relay is not a production implementation of those controls. Network observers can still see origin and timing metadata. This trial uses memory-only device state and does not test reload or crash recovery. Never retain the invitation secret or raw QR seed in telemetry, backups or console logs.

The public-site build, five browser-module tests using Node WebCrypto, and two public-discovery tests passed locally. The tests cover verification-before-QR, confirmation-before-key-release, mismatched private contributions, retry after a lost acknowledgment using the identical frame, expired or mismatched envelopes, and origin and cookie isolation. The live nulladit.org config supplied the ordinary message origin and did not advertise a Contact Seal relay at the time of the check. Live pairing, legacy contacts migration, the device installer and independent web/app end-to-end messaging remain unverified.

For local reproduction:

```bash
npm ci
npm run build
node --test tests/contact-seal.test.mjs tests/public-discovery.test.mjs
```
