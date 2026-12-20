# NULLADIT Open-Source Interface

This repository contains the public user interface for NULLADIT.

The proprietary NULLADIT node, messaging protocol implementation,
private databases, server credentials and operator infrastructure
are maintained separately and are not part of this repository.

## Status

The default public source build is an experimental preview. Its [Classical v1 message format](../src/crypto.js) uses X25519 and AES-256-GCM. The [hosted beta](active-nodes.md#browser-build-and-message-evidence) includes a separate Aurora provider. Some history views omit the message label. See [Active Nodes](active-nodes.md) for gateway observations. A compatible build must supply an [Aurora provider](aurora-client.md) to use the hybrid profile. See the [encryption guide](https://nulladit.org/encryption/).

The [ZKsync Era messaging registrar](MESSAGING-REGISTRAR-MAINNET.md) has been deployed on chain 324. The documented gateway check confirmed that an unpaid registration was rejected. That check did not test a successful paid signup. See the registration guide for payment and setup steps.

Wallet registration is separate from decentralized network operation and validator rewards. Neither is enabled by registering a wallet. See [Active Nodes](https://nulladit.org/?client=1&view=active-nodes) for published gateway reports. If a current report is unavailable, the last verified release is historical.

Do not use this preview for sensitive communications.
