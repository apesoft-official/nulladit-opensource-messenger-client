# Active Nodes

## Production — what carries messages now

**December 14, 2026 · SFO3 production** — Apesoft reports that Aurora Passage is fully live on its San Francisco gateway. When a signed report is unavailable, the directory shows the dated operator update on the SFO3 card. The public node count includes only current signed public reports. Signed configuration reports, verification of the running build and evidence from a particular conversation are separate. The December 13 staging snapshot describes the test environment. Independent operators retain their own release and profile information.

On December 14, 2026 the [SFO3 production gateway configuration](https://node.nulladit.org/ratchet/v3/config) returned release `4b696f5e967b0f8307cfc74e0b375d43e8700153` and profile `nulladit-ordinary-mlkem768-x25519-signal-spqr-v1`. Both `production` and `production_approved` were true. This is a dated public endpoint observation. The endpoint is not a signed directory report or evidence that a specific message used these algorithms.

The advertised profile combines X25519 and ML-KEM-768 to establish a shared secret. The X25519 Double Ratchet and Sparse Post-Quantum Ratchet (SPQR v1 with ML-KEM-768) refresh keys during a conversation. The first uses conventional cryptography. The second adds a method designed to withstand quantum attacks. A final approved public implementation matching this production release has not been established.

**December 15, 2026 recheck.** The endpoint returned the same release, profile, key agreement, ratchets and two true production flags. The [default source build](../src/aurora-provider.js) omits the Aurora provider and uses Classical v1. See the [encryption guide and message labels](https://nulladit.org/encryption/) for the scope of each observation.

## Browser build and message evidence

On December 19, 2026, the [hosted beta provider](https://nulladit.org/src/aurora-provider.js) was present in the browser distribution. Its [release record](https://nulladit.org/src/aurora/release-identity.json) matched the release and profile reported by the [production gateway](https://node.nulladit.org/ratchet/v3/config). The beta may require sign-in to view the files. The [build-time provider contract](aurora-client.md) explains why a default source build differs.

Active Nodes describes the browser bundle separately from the gateway. See the [message label guide](https://nulladit.org/encryption/). An unknown or missing label leaves the message profile unconfirmed. The release record does not attest to a specific exchange.

### History display check

On December 19, 2026, the hosted beta’s Aurora history views could display the sender and text without a profile icon. The [source client’s badge renderer](../src/message-badge.js) describes the icons where they appear. The absence of a badge does not establish a downgrade. No private messages were inspected.

For a repeat check, compare the SHA-256 of the hosted conversation module with `3bfd6a812f3832789157d05bc04ae0fcacfd0a9a19fda8048c0d557b6fdba783` and inspect how its saved and active history views render entries. This observation applies to that file only. The [gateway configuration](https://node.nulladit.org/ratchet/v3/config) cannot substitute for this check.

## Staging — what is being tested

On December 14, 2026 the [SFO3 staging configuration](https://staging-node.nulladit.org/ratchet/v3/config) still reported `e379cd034104f9d9f40fbf09290d02e2cf4ca866`. Both approval and production flags were false. Its initial exchange uses X25519 with Kyber1024 Round 3, unlike the production configuration. The [published staging evidence](https://github.com/apesoft-official/nulladit-deployed-open-source-encryption-logic/blob/86d6268e70f7766874fbb87ba13f144331f639a8/aurora/staging/e379cd0/README.md) covers configuration and browser files only.

## Reading the directory

Open [Active Nodes](https://nulladit.org/?client=1&view=active-nodes) to read reports without a wallet. The messenger uses the same view. The page reads only GET /api/node-reports on its own origin. This handler reads stored reports. It never probes a node, accesses request headers, logs visitors or forwards traffic. Website infrastructure still receives ordinary connection metadata. Messaging gateway selection starts separately when connecting a wallet.

## Publishing

Apply ops/node-reports/schema.sql to a Cloudflare D1 database and bind it to the Pages project as NODE_REPORTS. Redeploy after binding. An unconfigured directory returns 503. Signatures cover the exact POST body following the UTF-8 prefix NULLADIT:node-report:v1:. Only the reporting node sends requests to the publication endpoint. The reader needs no credential.

For each consenting operator, verify the existing registered node ID, permanent network name and control of a dedicated Ed25519 reporting key. Enroll the raw 32-byte public key in base64 in node_reporters. Use the registered permanent name for an independent operator and site sfo3 only for the designated Apesoft gateway. No wallet addresses are published. Delete the enrollment to revoke the key and remove its report. Clear the prior report when reassigning an enrollment. The publisher cannot choose a name or site in a report.

Run ops/node-reports/publish.py on each reporting node with --node-id, --health (loopback HTTP), and --key (operator-only PEM). Schedule it every 30 seconds. On SFO3 supply --container and --image-map to resolve the actual running image to an operator-verified release label when the runtime omits its release. Keep the key on the host. The script requires Python 3.9+ and cryptography. A failed local check leaves the prior report to expire. A preview gateway can report its release and uptime separately from public relay eligibility.

Only the latest accepted report is retained per enrolled node. Reports expire from the live count after 90 seconds. SFO3 displays its last report with its observation time. The deployment history identifies ERA355 on December 13, 2026, independently of current liveness. Account, message and wallet data do not enter the report. Operators choosing to publish disclose their enrolled name and service metadata to website visitors.

SFO3 also served the Aurora Passage staging interface and ratchet configuration on December 13, 2026. The staging listener returned HTTP 200, release `e379cd034104f9d9f40fbf09290d02e2cf4ca866` and `production: false`. This is a dated observation of the staging listener. The wallet gateway has its own release record. To include current staging revisions in SFO3's signed reports, pass the local staging listener's /ratchet/v3/config URL as --aurora-config. Directory visitors never request that URL.

## Security details and release icons

The Aurora staging publisher recognizes the advertised four-part handshake and ratchet profile. It sends the recognized ID and may report that a receipt verification key is advertised. It sends no key bytes. The wallet publisher reads its own local health response independently. A displayed profile describes the service configuration; individual message negotiation and production approval require separate evidence.

The SFO3 card can display a dated public endpoint observation while awaiting a signed report. A signed report with omitted or changed algorithm evidence never inherits the recorded profile. Vorticavium results are tied to the exact tested release. A successful isolated device transfer establishes release capability; a hosted end-to-end check requires authorized staging devices.

🌌 identifies Aurora Passage, 🛡️ Pre-Aurora, 🦦 Otter Passage, ⚛️1️⃣ Polaris Passage V1 and ⚛️2️⃣ Polaris Passage V2. A node's release emoji refers to the named update. Unmapped release labels are shown as text.
