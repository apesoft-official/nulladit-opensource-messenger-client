# [Open Nulladit.org ↗](https://nulladit.org/)

## NOMC — NULLADIT Open Source Messenger Client

**One network · Many independent messengers**

## Official NULLADIT domain

> [!WARNING]
> **Apesoft Canada will never offer NULLADIT, including enterprise access, through any domain other than [nulladit.org](https://nulladit.org/).**
>
> **Treat any other domain claiming to offer NULLADIT on our behalf as malicious.** Do not connect a wallet, sign a request, send money or share personal information there.

Our community deserves one address everyone can verify before starting a private conversation. Type `https://nulladit.org` directly into your browser. Check that the site name in the address bar is exactly `nulladit.org`. Anyone can copy a logo or use a different `.org` address.

Apesoft Canada does not operate lookalike sites and is not responsible for the services, transactions or job offers they promote in our name. If a recruiter directs you to one, do not send identity documents or pay a fee.

Independent developers can build compatible clients using our open-source code. That permission does not authorize anyone to present a third-party site as Apesoft Canada’s official NULLADIT service.

## What encryption does NULLADIT use?

On December 15, 2026, Apesoft Canada’s [SFO3 production gateway](https://node.nulladit.org/ratchet/v3/config) reported Aurora Passage with hybrid post-quantum key agreement (X25519 and ML-KEM-768). Its profile includes a Sparse Post-Quantum Ratchet (SPQR v1 with ML-KEM-768).

The standard build of this repository ships [without the Aurora provider](src/aurora-provider.js). It uses [Classical v1](src/crypto.js) with X25519 and AES-256-GCM. A gateway profile cannot establish the encryption used by an individual message. [Read the message labels and production evidence on Nulladit.org](https://nulladit.org/encryption/).

## Independent messenger clients

A network should not require its participants to depend on one vendor's interface. NOMC is the public client development surface for independently built messenger applications, websites and client-only device installers that communicate over the same NULLADIT protocol.

## Developer pathways
- Rebuild updated device installers for supported platforms from a clean public checkout.
- Host an independent website or build a standalone application using versioned public interfaces.
- Verify network configuration, authentication, encryption compatibility and messaging behavior without access to private infrastructure.

## Build the browser client without a bundler

The browser client uses native JavaScript modules and an import map. The project-owned build script copies reviewed source and pinned runtime crypto modules into `dist/`; it does not invoke Vite, Rollup, or esbuild.

```sh
npm ci
npm run build
```

Serve the resulting `dist/` directory from the approved HTTPS site origin. Set `NULLADIT_NODE_URL` at build time only to a clean HTTPS node URL. The build rejects non-HTTPS URLs, credentials, query strings, and fragments. This build does not test live authentication, encryption interoperability, or the production deployment.

See [the build-tool decision](docs/BUILD-TOOL-DECISION.md) for the Vite dependency review and native ESM replacement.

On the [official browser messenger](https://nulladit.org/?client=1), **Play SWC** streams the site's soundtrack. Music Response uses the soundtrack to animate the grid locally. You do not need to share your screen, tab audio or microphone. **Mute music** silences playback while the playlist continues. The tab remembers the track, playback position and mute setting. Enable reduced motion to keep the grid still.

After a wallet’s first verified transaction, a technical-support or complaint link opens the visitor’s email app. It does not send anything automatically.

## Trust boundary
Client software must not contain proprietary node binaries, private administration, credentials or privileged services. Official signed releases and independent builds must be distinguishable. NODSEL is the deployed-encryption reference; PELAVIUM is not a production dependency.

## 3Gold and encrypted messaging

[Nulladit's 3Gold Pelavium Traffic Standard (N3GPTC)](N3GPTC.md)

A client claiming 3Gold must keep a message pending until the second pulse and recipient confirmation. The public build has no verified 3Gold provider.

## Wallet prompts and NULLADIT presentation

Follow [the signature-intent and pixel UI contract](docs/SIGNATURE-INTENT-AND-NULLADIT-PIXEL-UI.md): wallet prompts explain each action in plain language, and the square red/teal NULLADIT visual system must not change security behavior. The specification is not deployment evidence.

## Build and release evidence
Publish dependency locks, platform support, build instructions, protocol versions, hashes and test results as they become verified. This README does not establish that every target is currently buildable or interoperable.

The archived Windows node preview 0.1.15 has two builds. The [installer checksum guide](releases/installer-2026-12-01/README.md) identifies each build by source, byte count and checksum.

All contributions follow the [engineering constitution](CONSTITUTION.md).

## Node choice and optional updates

Node operators retain control over whether and when to install compatible updates; an approved release is not a forced upgrade. The client design aims to let messaging users choose nodes using accurate information about versions, evidence, and service behavior. Research agents may investigate and propose post-quantum changes, but research output does not itself change this client or certify a release. These controls must not be described as deployed until the specific client features and releases are verified. See [the research and optional-update policy](https://github.com/apesoft-official/nulladit-pelavium/blob/main/RESEARCH-AND-OPTIONAL-UPDATES.md).

## The architecture of trust
Privacy is not a privilege conferred by an intermediary. NULLADIT seeks to make confidential communication an architectural property rather than a promise of institutional discretion. Independent operation, verifiable cryptography and interoperable clients are complementary goals, not substitutes for security review. No system is invulnerable; claims must follow evidence.

| Project | Responsibility |
| --- | --- |
| NULLADIT Core | Proprietary protocol and node operations; private repository |
| [NOMC](https://github.com/apesoft-official/nulladit-opensource-messenger-client) | Public messenger clients, device installers and independent web/app builds |
| [NODSEL](https://github.com/apesoft-official/nulladit-deployed-open-source-encryption-logic) | Public transparency for actual deployed encryption revisions |
| [PELAVIUM](https://github.com/apesoft-official/nulladit-pelavium) | Experimental privacy research, not deployed |


Aurora graph deployment was reported on November 27, 2026, without verified production integration; see [AURORA-COVENANT.md](AURORA-COVENANT.md) for the client privilege boundary.

Developed by **Apesoft Canada** · **Inviolable Conversations**


The proposed [VESTIGIUM accountability contract](https://github.com/apesoft-official/nulladit-pelavium/blob/main/VESTIGIUM.md) is research-only and grants no access to protected data.

## VESTIGIUM — Evidence without surveillance

Read the [Doctrine of Evidentiary Restraint](VESTIGIUM-PHILOSOPHY.md). **Prove the violation, not the conversation.** VESTIGIUM is a proposed accountability doctrine, not a deployed surveillance or access mechanism.

## NULL22 representation and node rewards

See the [NULL22 Representation and Node Service Compensation policy](TOKEN-REPRESENTATION-AND-NODE-REWARDS.md). It records Apesoft's representation limits and the proposed opt-in Proof-of-Service reward standard; it does not determine legal classification or replace applicable valuation and reporting rules.


## NSELCBA client boundary

The Node Service Exchange Lawful Canadian Barter Attestation (NSELCBA) is a separate, research-only node-operator attestation. A standalone deployment was reported on November 28, 2026, without verified production integration. It is not part of NOMC sign-in, message delivery, recipient access, or client installation. See [the client compatibility boundary](docs/NSELCBA-COMPATIBILITY.md).

See [the consolidated deployment and whitepaper bulletin](WHITEPAPER-DEPLOYMENT-UPDATE-2026-11-28.md) for recorded addresses and evidence limitations. No mining or production activation is implied.

## Historical messaging test

The [November 29, 2026 test](HYBRID-MESSAGING-INTEGRATION-UPDATE-2026-11-29.md) covered two temporary wallets in an isolated environment. The [SFO3 production profile](docs/active-nodes.md) was observed separately in December.

## Security and assurance

See [NULLADIT assurance and security readiness](ASSURANCE.md) for the review framework, release requirements and current limits of assurance. Readiness is not independent certification or attestation.

[Messaging registration on ZKsync Era — contract, fees, treasury and rollout checks](docs/MESSAGING-REGISTRAR-MAINNET.md)
