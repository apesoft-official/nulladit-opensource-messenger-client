# [Open Nulladit.org ↗](https://nulladit.org/)

## NOMC — NULLADIT Open Source Messenger Client

**One network · Many independent messengers**

## Official NULLADIT website addresses

> [!WARNING]
> Check the full address in your browser before connecting a wallet or downloading software. Apesoft Canada recognizes only these two HTTPS addresses for the NULLADIT website.
>
> - Primary site — [https://nulladit.org](https://nulladit.org/)
> - Backup site — [https://nulladit-opensource.pages.dev](https://nulladit-opensource.pages.dev/)
>
> Bookmark the backup now. Do not trust other Pages projects, branch previews, GitHub development links or lookalike addresses. Cancel a signature request if it names a different site. Never disclose a recovery phrase.

The backup uses Cloudflare Pages. Website access and sign-in can have separate rollout dates. Messaging requires a reachable gateway configured to accept that exact site and issue matching wallet requests. Both sites use `node.nulladit.org` by default, so a domain-wide outage can affect both. The backup does not transfer your browser keys, sign-in session or saved messages. Follow the usual device approval process. If sign-in fails, do not register or pay again.

Apesoft Canada does not operate lookalike sites and is not responsible for the services, transactions or job offers they promote in our name. If a recruiter directs you to one, do not send identity documents or pay a fee.

Independent developers can build compatible clients using our open-source code. That permission does not authorize anyone to present a third-party site as Apesoft Canada’s official NULLADIT service.

## What encryption does NULLADIT use?

[Active Nodes](https://nulladit.org/?client=1&view=active-nodes) lists each gateway’s production and staging evidence.

The standard build of this repository ships [without the Aurora provider](src/aurora-provider.js). It uses [Classical v1](src/crypto.js) with X25519 and AES-256-GCM. A gateway profile cannot establish the encryption used by an individual message. [Read about message labels on Nulladit.org](https://nulladit.org/encryption/).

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

The official web build recognizes only the two addresses above. The installed local operator keeps its separate loopback mode. For an independent distribution, review the website policy and wallet signing format with your gateway operator. Do not present an independent site as Apesoft’s official website.

After building, run `node --experimental-vm-modules --test tests/*.test.*` and, with the Playwright dependency from the browser checks, `node tests/browser-site-origin.mjs`. The browser test intercepts all requests locally and covers invalid addresses, the confirmation dialog and backup navigation with the primary website unreachable.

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

The [November 29, 2026 test](HYBRID-MESSAGING-INTEGRATION-UPDATE-2026-11-29.md) covered two temporary wallets in an isolated environment. See [Active Nodes](docs/active-nodes.md) for gateway observations.

## Security and assurance

See [NULLADIT assurance and security readiness](ASSURANCE.md) for the review framework, release requirements and current limits of assurance. Readiness is not independent certification or attestation.

[Messaging registration on ZKsync Era — contract, fees, treasury and rollout checks](docs/MESSAGING-REGISTRAR-MAINNET.md)
