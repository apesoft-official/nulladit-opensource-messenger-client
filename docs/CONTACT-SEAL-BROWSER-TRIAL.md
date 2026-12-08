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

## Contacts preview

To share a private invitation, choose **Create private pairing code**, **Show private invitation QR**, then **Save private invitation QR**. The browser saves a GIF locally and can do so offline after the preview has loaded. Send that file privately to the intended contact outside NULLADIT. Scanning it yields the code for the recipient's **Private pairing code** field. Both people still verify each other's device keys before the separate approval relay carries the sealed envelope. Hiding the invitation clears it from the page. The downloaded file stays wherever the user saved it.

A signed-in client build can display the in-memory preview panel in Contacts by setting
`NULLADIT_CONTACT_SEAL_PREVIEW_ORIGIN` to an approved staging HTTPS contact origin at build time. The default build omits the setting. A website or message-gateway origin is rejected. The preview uses the authenticated wallet's local device keys and clears its pairing state when the messenger session is reset. The manual contact workflow is still available. The trial confirmation does not create a messaging authorization or a durable contact.

The Chromium fixture exercises the shipped preview controls in two synthetic browser
sessions, including a 390-pixel viewport. It verifies the approval → sealed QR → key
confirmation sequence and checks that the out-of-band factor, cookies and referrer are
absent from recorded client requests. The fixture intercepts the relay traffic locally.
Use the existing optional Playwright test installation and run
`node tests/contact-seal-preview-browser.mjs` after building the site.

To exercise the same browser controls across a real TLS connection, set
`NULLADIT_CONTACT_SEAL_RELAY_PROGRAM` to a compatible isolated Python relay
program before running the Chromium fixture. The fixture provisions a synthetic
route digest, generates a temporary certificate, pins only that certificate’s
public key, and starts the relay as a separate loopback process. It alternates
which browser session is online during pairing. Both tabs retain their memory
state. The production site, wallet login and the actual message relay are
outside this fixture.

A separately hosted and approved contact relay plus a messaging integration
that consumes the confirmed key are still needed. The trial does not establish
public Contacts availability, ordinary acknowledged message delivery, legacy
contact migration, physical device usability, or installer compatibility.

## Consent binding experiment

The protocol module optionally accepts a 32-byte context digest, supplied as
lowercase hex by both endpoints after independently verifying the intended
context. Both signed approvals and both proofs of possession bind the digest.
After verifying the recipient's proof, the sender creates an independent random
pairing ID and sends it inside the encrypted final confirmation. Both sides
expose that ID only after their local confirmation succeeds and before the
pairing expires. It is distinct from the relay route, QR seed and private
pairing contribution. The ID is a correlation field for a future signed
authorization, not a credential or proof usable on its own. Ordinary preview
sessions omit the digest and return no ID.

The module does not resolve the authorization context, submit a gateway
request, store a durable contact, or log the digest or ID. The experiment
keeps this data in memory, with the digest and ID carried only inside sealed
protocol messages. Any future durable authorization requires a reviewed
data flow and retention policy.

The preview panel can exercise a test-injected consent resolver. The resolver
receives the verified peer identity, pinned public device keys and pairing
expiry. It returns a binding and a save callback. The panel offers to save
only after local key confirmation, and passes the callback the confirmed ID
and the session's cancellation signal. A pending approval stays visibly
pending until the callback confirms the durable result. The panel never passes
the pairing code, QR seed or contact key to the resolver or save callback.
The deployed messenger supplies no resolver. Set
`NULLADIT_TEST_CONTACT_SEAL_CONSENT=1` in the Chromium trial to exercise the
panel with a synthetic consent endpoint and the separately configured relay.
