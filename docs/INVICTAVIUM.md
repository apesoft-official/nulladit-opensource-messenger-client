# INVICTAVIUM — post-quantum account and messaging research

**Status: research only.** This document does not authorize a production change, contract deployment, mining activation, or claim of quantum immunity. PELAVIUM hosts the canonical research charter and detailed account-authentication review.

## Client security rule

Assume a NULLADIT user's ordinary EVM wallet signature can be compromised. Wallet authentication may establish a short-lived application session, but it must not derive, decrypt, replace, recover, or authorize access to established messaging keys. Messaging endpoint keys must be generated independently, kept under endpoint control, and changed only through an authenticated, reviewable recovery process. A wallet takeover must not silently replace a contact's pinned messaging identity.

NODSEL remains the deployed-encryption reference. INVICTAVIUM research must not silently replace the deployed protocol or introduce a downgrade path.

## Cryptographic roles and scope

- **ML-KEM ([1])** is for key establishment; it is not a signature algorithm.
- **ML-DSA ([2])** is a post-quantum digital signature scheme.
- **SLH-DSA ([3])** is a hash-based signature scheme to evaluate for cryptographic diversity.
- Standardized primitives do not certify a protocol or its implementation. Test complete key lifecycle, domain binding, contact pinning, recovery, downgrade resistance, and adversarial inputs.

Research must distinguish compromise of wallet authentication from compromise of chain consensus, settlement, a bridge, or contract execution. ZKsync documents programmable smart-account signature validation [4]. A custom ZKsync smart account with post-quantum signature validation could protect on-chain operations that actually pass through it; it cannot repair compromised chain consensus or protect messenger keys while the client still trusts a stolen EOA signature.

## Smart-contract gate

Default: zero new contracts. Keep endpoint identity, message confidentiality, contact verification, and recovery independent of EVM state. Consider a separate smart-account prototype only if an evidenced on-chain asset or transaction requirement cannot be met by existing approved contracts. Any prototype needs a standards-conformant verifier, complete account-path and recovery tests, resource/denial-of-service analysis, independent review, and applicable governance approval before production consideration.

Current VESTIGIUM evidence is not a production gate pass: public research records project-CI reconciliation of receipt events and nonempty child code, while the private deployment manifest still marks the root and child unverified. Source/artifact identity, configured roles, independent review, and production activation remain unverified. Do not deploy or request a signature for an INVICTAVIUM contract on this basis.

## Legal and privacy boundary

A project constitution or technical control does not enact legislation, create an exemption, or override lawful process. Wallet authentication is not consent to inspect messages. Do not place message content, private keys, contact relationships, or unnecessary personal data on-chain. Any external legal claims or production terms require qualified Canadian counsel to assess the actual service and data flows.

## Research sequence

1. Keep wallet credentials and endpoint messaging credentials independent.
2. Model complete wallet compromise, malicious chain state, key rotation/recovery abuse, downgrade, replay, and node equivocation using synthetic fixtures.
3. Compare standardized hybrid key-establishment and signature designs; document limitations and current errata.
4. Measure client interoperability and the cost of any on-chain account verifier without deploying it.
5. Reconcile VESTIGIUM receipt, child address, source/artifact, roles, and applicable governance evidence.
6. Obtain independent security and legal review and applicable constitutional approval before any production proposal.

## Primary references

The primitive roles above derive from [1–3]; programmable account capabilities derive from [4]. [5] is a network configuration reference, and [6] is background on public certificate-log auditability, not a specification of NULLADIT contact recovery. Wallet/endpoint separation, the proposed threat model and the research sequence are NULLADIT design objectives, not results established by these publications. No third-party implementation code is incorporated by this documentation change. NIST lists potential errata for FIPS 203 and 204; review them before any implementation assessment.

1. [1] National Institute of Standards and Technology (NIST). *Module-Lattice-Based Key-Encapsulation Mechanism Standard*. Federal Information Processing Standards Publication 203, August 13, 2024. https://doi.org/10.6028/NIST.FIPS.203
2. [2] National Institute of Standards and Technology (NIST). *Module-Lattice-Based Digital Signature Standard*. Federal Information Processing Standards Publication 204, August 13, 2024. https://doi.org/10.6028/NIST.FIPS.204
3. [3] National Institute of Standards and Technology (NIST). *Stateless Hash-Based Digital Signature Standard*. Federal Information Processing Standards Publication 205, August 13, 2024. https://doi.org/10.6028/NIST.FIPS.205
4. [4] ZKsync documentation project (institutional attribution; individual author and publication date not stated). *Introduction* (EraVM Chains, Account Abstraction). ZKsync Docs, accessed November 30, 2026. https://docs.zksync.io/zksync-protocol/era-vm/account-abstraction
5. [5] ZKsync documentation project (institutional attribution; individual author and publication date not stated). *ZKsync Era RPC*. ZKsync Docs, accessed November 30, 2026. https://docs.zksync.io/zksync-network/zksync-era/network-details
6. [6] Ben Laurie, Eran Messeri, and Rob Stradling. *Certificate Transparency Version 2.0*. Internet Engineering Task Force, RFC 9162 (Experimental), December 2021. https://www.rfc-editor.org/rfc/rfc9162.html

- PIPEDA: https://laws-lois.justice.gc.ca/eng/acts/P-8.6/
- British Columbia Personal Information Protection Act: https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/00_03063_01
- NULLADIT research and source-of-truth charter: https://github.com/apesoft-official/nulladit-pelavium/blob/main/INVICTAVIUM.md
