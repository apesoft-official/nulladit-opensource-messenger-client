# NOMC coding constitution
## Scope
NOMC is the public NULLADIT messenger client. Developers may build, modify and distribute compatible client apps and client-only installers using documented public network interfaces. A client installer must not bundle proprietary node executables or source. Official node software is distributed separately through authorized channels.
## Non-negotiable boundaries
- Never copy private repository code, internal administrative dashboards, privileged APIs, deployment credentials, signing keys, tunnel tokens, private configuration, user data or production secrets into this repository, build artifacts, logs or history.
- Use only documented public protocol interfaces and approved public dependencies. NODSEL is the designated deployed encryption reference; PELAVIUM is separate experimental research and must not silently replace deployed encryption.
- Authenticate network identity and endpoints using verified public configuration; do not hardcode unverified addresses, disable TLS validation, bypass wallet consent, weaken cryptography or silently downgrade protocol versions.
- Keep keys local where required by the protocol; never request seed phrases or private keys. Minimize permissions, telemetry and retained personal data.
- Client code must not grant administrative, governance, mining or node privileges. Enforce authorization at the network boundary, not merely in UI controls.
## Release gates
- Review every changed file and dependency for licensing, secret leakage and private-code provenance. Use an explicit public-file allowlist; never export an entire private tree.
- Build from clean public checkout with pinned dependencies; test interoperability, authentication, failure handling and installer upgrade/uninstall behavior. Scan source, history and packaged artifacts for secrets and proprietary material before release.
- Publish hashes, source revision, dependency inventory and build instructions; distinguish official signed releases from independent builds. Do not bypass OS security warnings.
- Require human review for protocol, cryptography, permissions, network configuration and release-pipeline changes. Stop publication when provenance or security is uncertain.
- Do not claim a working installer or verified network compatibility without evidence. Report vulnerabilities privately through an authorized security contact before public disclosure of exploitable details.

## Mandatory dual-target maintenance sweep
Every relevant client, protocol, encryption, installer or release change must trigger a NOMC compatibility review and, where needed, synchronized public client updates. Maintain BOTH (1) reproducible updated client-only device installers for supported platforms and (2) independently buildable and deployable websites and standalone messenger apps using the same documented public network protocol. Neither target may depend on access to the private repository, private credentials, proprietary node binaries or internal services. Publish public build instructions, supported platform matrix, versioned interface specifications, verified network configuration, dependency locks and compatibility tests. Test both targets from clean public checkouts, including authentication, messaging, offline recovery, protocol compatibility and security failure handling; test installer upgrades and web deployment separately. Use synthetic test credentials and approved test environments. Never silently publish private code or bypass release review. If either target cannot be built or tested, record the blocker and do not certify the sweep complete. This is a mandatory checklist for relevant engineering sweeps, not authorization to deploy or spend funds.


## Aurora Covenant boundary
The original eight NULLADIT contracts remain the constitutional base. Aurora Covenant is a subordinate release registry deployed in the restricted founding graph; the root and nineteen children were reconciled by project CI, with matching native runtime hashes at chain-324 block 73141656. Deployment is not independent review, governance approval or production integration. The registry does not grant NOMC governance, mining, node, or administrator privileges and cannot compel client or operator updates. Do not treat a repository commit or registry proposal as deployment approval. Any client integration must verify the exact approved artifact and remain within public interfaces.


## Wallet authentication and pool-observation boundary

Proof of control of a wallet establishes control of a cryptographic account only. It does not establish human identity, benign intent, verified-node status, governance eligibility, or authority to inspect NULLADIT network state.

An ordinary messaging account shall never receive unrestricted ability to enumerate, observe, or query the message or envelope pool. It may request only recipient-scoped results through short-lived, purpose-bound capabilities or equivalent privacy-preserving selectors. A response must not reveal whether an unrelated recipient, message, or relationship exists. Padding, batching, cover traffic, and blinded lookup mechanisms should be used where compatible with the approved protocol.

Pool-wide or operational observation shall be limited to verified nodes and only to the minimum scope required for routing, storage, delivery, or independently authorized security work. Every protected-data request must be authenticated, purpose-scoped, rate-limited, replay-resistant, and capable of producing independently verifiable audit evidence. Creating or rotating to a new wallet does not exempt a requester from these controls.

VESTIGIUM may anchor an opaque commitment to evidence of a signed request, including its network domain, requesting wallet or authorized node key, request nonce, request class, bounded time reference, and policy or result code. It shall not place message content, recipient identity, communication relationships, legal identity, IP address, browser fingerprint, device identifier, location, raw challenge response, or raw evidence on a public ledger. A commitment proves that evidence was submitted under a cryptographic key; it does not prove the human identity or malicious intent of the key's controller. Adverse action requires independent review and must account for ordinary activity, compromise, error, and innocent participation.

Sybil resistance may use transparent, governance-approved registration rules, uniform privacy-preserving rate limits, or capability probation. It shall not convert a legitimate recipient claim into a node-imposed payment gate, identity-disclosure requirement, or surveillance mechanism. A verified node remains subject to least privilege because legitimate access to some traffic does not authorize observation of unrelated traffic.

This article interprets and supplements the existing Presumption of Digital Inviolability and equal-access requirements. It grants no decryption power, administrative privilege, mining authority, governance vote, contract authority, or deployment approval, and it does not modify or override the original eight founding contracts. Documentation alone does not implement these controls; enforceable claims require compatible protocol, node, and client behavior supported by reviewable evidence.

## NULL22 representation and node-reward boundary

Apesoft shall not market or describe NULL22 as legal tender, government-issued money, an investment, a security, a deposit, guaranteed store of value, or promise of profit or appreciation. This rule governs project representations and does not determine legal classification or create a regulatory exemption.

Reward-eligible Proof-of-Service participation is voluntary. An operator choosing to participate must expressly accept the applicable NULL22-denominated reward terms. The intended service-for-token arrangement may be described as barter-like or non-cash consideration, but repository text and proof receipts do not determine legal or tax treatment. Agreed reward quantities do not displace legally required valuation, tax, securities, or other obligations. Electricity and bandwidth costs may inform an operator's decision whether to participate; they do not themselves establish token value, fair market value, or legal adequacy.

See [TOKEN-REPRESENTATION-AND-NODE-REWARDS.md](TOKEN-REPRESENTATION-AND-NODE-REWARDS.md) for the full policy and official CRA/CSA references. This documentation does not amend deployed contracts or existing node agreements and does not prove operator assent.


## Optional node upgrades and service-based rewards

Node operators control whether and when they install compatible updates. The client must not silently force a node upgrade or imply that a published candidate is mandatory. Users are intended to choose nodes using accurate information about version, evidence, and service. Research-agent findings may inform an implementation proposal but do not authorize release or adoption.

The intended Proof-of-Service reward design requires verifiable service supporting eligible genuine human-originated messages. Synthetic cover traffic, node-generated decoys, agent tests, and unverifiable claims do not establish that service. Availability challenges alone prove reachability only; any separately rewarded availability category needs a bounded, approved cap so it cannot become the primary basis for substantial rewards without eligible human-message service. These are design requirements until the relevant client and protocol enforcement is verified.
