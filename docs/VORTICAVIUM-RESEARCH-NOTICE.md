# VORTICAVIUM — Client interoperability research notice

**Status: experimental; not deployed or approved for production.**

VORTICAVIUM is the proposed Ephemeral Cryptographic Transit Architecture for NULLADIT. Its founder hypothesis investigates an accelerating, dynamically lengthening cryptographic passage that transfers authorized conversation history between devices and collapses after completion.

Canonical public hypothesis: https://github.com/apesoft-official/nulladit-pelavium/blob/3efa41a14f24adfc26e7a0404d01a7c9ef2c51d3/research/VORTICAVIUM.md

## NOMC compatibility requirements (proposed, not implemented)

- A new device creates independent cryptographic credentials; wallet authorization initiates a request but is not sufficient for history disclosure.
- Existing-device approval authenticates the destination, transcript and bounded history manifest. Recovery without an existing device requires a separately authorized encrypted recovery design.
- The approved hybrid classical/lattice suite is mandatory for any eventual protected transfer; no downgrade, relay decryption or export of long-term identity keys.
- Authenticate every segment, verify manifest completeness and import into encrypted local storage. Distinguish history migration from enrollment for future messages.
- Enforce expiry, single-use authorization and bounded resource consumption; invalidate completed or aborted passages. Never claim secure erasure beyond platform capabilities.
- Preserve existing sign-in, contacts, ordinary messaging and independent installer/web/app behavior. Any future UI must clearly show source, destination, requested scope, progress and cancellation.
- Test synthetic histories, wrong-device approval, replay, rollback, interruption, malicious relay, multiple devices and compromised-wallet scenarios before considering release.

No production client integration, new wallet prompt, transaction, dependency, installer change or endpoint is introduced by this notice. NODSEL remains the reference for verified deployed encryption. No experimental feature is activated.
