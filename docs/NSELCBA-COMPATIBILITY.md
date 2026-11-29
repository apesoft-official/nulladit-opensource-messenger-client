# NSELCBA — NOMC compatibility boundary

**STANDALONE MAINNET DEPLOYMENT RECONCILED — NOT PRODUCTION INTEGRATED INTO NOMC.**

Project read-only CI on 28 November 2026 reconciled the successful chain-324 [NSELCBA receipt](https://explorer.zksync.io/tx/0x433d5f803842c19d8faa6ca3d01cf760c224100717a6f89b04d8d2c54718592c) and runtime native hash at block 73141656. This does not establish independent review, legal classification, or reward-gate integration. Do not redeploy the existing contract.

NSELCBA is a separate operator-side candidate for voluntary acceptance of Proof-of-Service compensation terms and for recording an operator's service-exchange statement. It is not a messenger account feature.

## Client behavior

- Wallet connection and message sign-in must not call NSELCBA or require acceptance of its terms.
- Sending, receiving, or retrieving a legitimate message and making a recipient claim must not depend on NULL22, this contract, or a node's compensation choice.
- NOMC must not display the project title as a regulator finding or say that the contract establishes whether NULL22 is a security or a transaction is lawful barter.
- A wallet signature proves control of that cryptographic account for the signed action; it does not establish legal identity or another participant's assent.
- Do not hardcode a contract address or add a new dependency until the exact public interface, network configuration, review, and governance approval exist.

No client source, installer, website, app, permissions, protocol configuration, or release behavior is changed by this boundary note. The candidate source, terms, artifact, tests, and deployment gates are maintained separately in PELAVIUM and the private core. This document is not an authorization to integrate or deploy the contract.
