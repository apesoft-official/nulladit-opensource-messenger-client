# NULLADIT client wallet-signature and visual contract

**Status: implementation requirements; a branch or local build is not evidence of live production behavior.**

Every wallet prompt must be understandable in the wallet itself, without relying on a separate page to explain it. The exact signed message must state the user action and plain-language purpose, what that signature authorizes, what it does not authorize, the website origin, wallet address, account/name when applicable, network name and chain ID, one-time nonce, and expiry in human-readable UTC.

Use action-specific meaning:

- **Messaging sign-in:** a temporary session for the existing account shown; it does not create an account, approve a token, transfer funds, or decrypt messages by itself.
- **Account setup:** a temporary setup session; account registration or permanent name reservation requires its own clearly described step.
- **Wallet linking:** bind the shown wallet to the shown account for future messaging sign-in; it is not a transaction or a message-decryption key.
- **Permanent name:** reserve exactly the displayed account name permanently; state prominently that it cannot be changed, transferred, or reused.

Keep the message's actual authorization accurate. Never claim "read-only" or "no authorization" when a signature creates a session, links an account, or reserves a name. The client must reject malformed, expired, mismatched, wrong-origin, wrong-wallet, or wrong-chain challenges before prompting. Nonces must be one-use and server-verified. Wallet/network changes during approval must fail closed. Do not place secrets, message contents, private keys, or recovery phrases in prompts.

## Sign-in and cross-tab wallet changes

After a user selects and connects a wallet, the client immediately requests the gateway's wallet-bound login challenge for an existing account. It prompts for a signature only after validating that challenge. If the wallet has no messaging account, the client explains that and offers a separate account-creation action; connection by itself never creates an account or requests payment.

When a connected wallet changes, the client clears the active session and any pending registration in every open same-origin NULLADIT client tab. Tabs coordinate with a fixed invalidation event over `BroadcastChannel`, with a random-marker `storage` event fallback. The event carries no wallet address, session token, name, or key material. Each tab also checks the selected wallet on focus and while active. A wallet or network mismatch ends the session and revokes the associated short-lived server capability where possible.

## Appearance

Follow NULLADIT's loon-led identity and actual site palette: warm paper/cream, dark ink/navy, lake blue, loon red, and teal. Use square geometry, clean pixel-style edges, clear spacing, and restrained offset shadows. Use red with a teal perimeter to mark selected navigation and the word being read aloud; keep status colors consistent and accessible. Use serif body copy and compact monospaced labels. Keep keyboard focus visible and honor reduced-motion settings. Avoid generic rounded cards, glass effects, and decorative substitutes for the loon mark. Use local system fonts or bundled same-origin font files only; define colors as local CSS values. Do not request fonts, stylesheets, images, color themes, analytics, or trackers from third-party hosts: those requests disclose a visitor IP address and request metadata to that provider. Do not add remote font imports, CDN theme resources, or external asset URLs. Any separate infrastructure or hosting provider that receives connection metadata must be assessed and disclosed independently.

The presentation layer must never weaken encryption, endpoint verification, wallet validation, key custody, replay controls, permissions, or release gates. These UX changes do not change the cryptographic protocol or prove that a live deployment contains them.

## Release and dual-target checks

For each release, review the client-only device installer and the independently deployable website/app. Confirm that wallet message bytes match the gateway's canonical verification for each supported action, then verify exact source revision and artifact provenance. Record live HTTPS production verification separately from preview, local, and CI results. Keep any missing target, gateway mismatch, or production test blocked/unverified; do not label documentation or a successful build as live deployment evidence.
