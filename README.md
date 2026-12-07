# NOMC — NULLADIT Open Source Messenger Client

**One network · Many independent messengers**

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

For a gateway cutover, set `NULLADIT_NODE_URL` to the verified production origin in the website build. It becomes the default when visitors open the messenger. Set `NULLADIT_ALTERNATE_GATEWAYS` to a comma-separated list of other approved HTTPS origins if available. Visitors can select a different listed gateway before signing in. The browser remembers that origin locally and rechecks it against the current build configuration or signed discovery catalog. If a saved choice is unavailable, the visitor can choose another gateway or restore the default.

The standard build selects `https://sfo3.nulladit.org` (San Francisco) for messaging and bootstrap discovery. Independent builds can override the origin. The homepage shows the configured default without contacting a gateway. The sign-in screen and Active Nodes show the selected gateway. Publish the SFO3 default after the public HTTPS endpoint and account migration pass production checks. Existing build-time overrides take precedence.

See [the build-tool decision](docs/BUILD-TOOL-DECISION.md) for the Vite dependency review and native ESM replacement.

The login page's optional audio-reactive grid is off by default. A visitor must click its control and approve the browser's screen/tab share prompt, including system audio where the browser supports it. The client reads only the granted audio track in a local Web Audio analyser; it does not record, store, or send audio, and it immediately stops any granted video track without reading video frames. While music response is active, the grid and spectrum pillars react to the shared audio, the bars can rise to the top of the canvas, and stronger distortion slows the animation clock. Motion settles quickly during quiet pauses. The loon artwork does not animate or attempt to sing. Browser and operating-system support varies. After a wallet’s first verified transaction, a persistent technical-support or complaint email link appears in the page layout. It opens the visitor’s email app and does not send anything automatically. No npm package, remote font, image, stylesheet, analytics service, or audio service is added. Since shared audio could include private speech, the prompt tells visitors to select audio only when they are comfortable and authorized to do so.

## Trust boundary
Client software must not contain proprietary node binaries, private administration, credentials or privileged services. Official signed releases and independent builds must be distinguishable. NODSEL is the deployed-encryption reference; PELAVIUM is not a production dependency.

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

## Hybrid messaging integration status (November 29, 2026)

A temporary-wallet bidirectional hybrid messaging test passed in an isolated research fixture. The official browser messenger integration remains pending, and no public client release is established by this result. See the [test record](HYBRID-MESSAGING-INTEGRATION-UPDATE-2026-11-29.md).

## Security and assurance

See [NULLADIT assurance and security readiness](ASSURANCE.md) for the review framework, release requirements and current limits of assurance. Readiness is not independent certification or attestation.

[Messaging registration on ZKsync Era — contract, fees, treasury and rollout checks](docs/MESSAGING-REGISTRAR-MAINNET.md)
