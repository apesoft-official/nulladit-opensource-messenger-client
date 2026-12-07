# NULLADIT Quanographics

**RESEARCH ONLY — NOT DEPLOYED.** Quanographics is the name NULLADIT uses for research into message protection based on a physical observation available to the endpoints and missing from a recorder’s evidence. The physics supplies the difference in what can be observed. Mathematics describes that difference and tests what security it could support.

The project’s deployed-encryption reference is [NODSEL](https://github.com/apesoft-official/nulladit-deployed-open-source-encryption-logic). The public research home is [PELAVIUM](https://github.com/apesoft-official/nulladit-pelavium).

## Open adoption and credit

NULLADIT intends any published Quanographics standard to be open to anyone to implement, use, modify and distribute, including commercially, with no implementation fee or permission request. A future published specification should require anyone claiming conformance to credit NULLADIT in an accessible place such as project documentation, an About screen, or package metadata, and link to the specification revision they implement. Suggested wording:

> Implements NULLADIT Quanographics, originally developed by NULLADIT (Apesoft Canada).

An adaptation should identify its changes and any departures from the specification. Credit conveys origin and does not imply endorsement or certification. Attribution is intended as a condition for claiming conformance and, where copyright applies, a condition of the applicable reuse license. This charter makes no claim to exclusive rights over independent implementations of the ideas or over prior scientific work. There is no conformance designation for this research draft.

This charter’s original text is available under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). When sharing or adapting it, credit **NULLADIT (Apesoft Canada)**, link to this source and the license, and indicate changes. The accompanying synthetic experiment is provided under its own MIT notice, which credits NULLADIT. Third-party materials and the rest of each repository keep their own terms.

## Threat model

Grant the recorder the full classical network transcript, historical transport keys, public implementation details and unlimited computation. Treat P = NP as a stipulated scenario, not a scientific claim. Unlimited computation is the stronger modeling choice here. Explicitly enumerate the recorder’s physical observations and later access to endpoint backups, keys and plaintext. If the recorder obtains all inputs needed by the recipient’s decoder, it can recover the same plaintext. Pad length, frame count, elapsed time and local relay deletion cannot alter an earlier capture.

The hypothesis is that a pairing event on ordinary hardware can give both endpoints correlated observations with enough uncertainty remaining after disclosure of the authenticated reconciliation transcript and the recorder’s observations. Higher agreement between the endpoints is only a first check. Security requires a defensible lower bound on extractable entropy against the declared observer model, accounting for error correction, verification and repeated measurements. If the recorder’s observation makes the retained secret reproducible, reject the candidate.

## Physics and prior work

Entanglement enables correlations that violate classical Bell bounds. Bell-certified key distribution uses physical quantum systems and a defined measurement and security model. This research starts with ordinary endpoint hardware. A software Bell simulation illustrates the probability rule and supplies no physical evidence of private entropy. Classical secret agreement from partly private correlated observations and reciprocal wireless measurements already have a research history. Quanographics names NULLADIT’s research program and its integration questions. [Bell (1964)](https://csiflabs.cs.ucdavis.edu/~gusfield/Bell-paper.pdf) · [Nadlinger et al. (2022)](https://www.nature.com/articles/s41586-022-04941-5) · [Maurer (1993)](https://crypto.ethz.ch/publications/files/Maurer93a.pdf) · [Jana et al. (2009)](https://www.cs.columbia.edu/~suman/docs/mobicom09-key-extraction.pdf)

The exact strings “NULLADIT Quanographics” and “Quanographics” did not produce an indexed match in the initial public web searches. Nearby names include [Quantography Labs](https://q.info/), which works in cryptographic infrastructure, and [Quanography](https://www.jakequan.com/), a photography site. Use the full project-qualified name. This records a preliminary name search and claims no trademark clearance.

## Work plan and acceptance criteria

1. **Synthetic controls.** Model two endpoints and a recorder, including a control with an identical receiver and recorder view. Record assumptions and distinguish analytic results from measured evidence. A passing synthetic case establishes that the model behaves as specified.
2. **Isolated physical pairing.** Use two ordinary devices and one or more controlled observation receivers in an isolated lab. Test reciprocal measurements across distances, timing offsets, quiet and changing environments. Collect only authorized synthetic signals. Compare endpoints against nearby, directional and multi-position observers. Record equipment and reproducible conditions without collecting unrelated traffic.
3. **Prove what survives disclosure.** Give the evaluator the protocol transcript and all transport secrets. Separate empirical prediction results from privacy claims. Bound conditional entropy and account for reconciliation leakage and statistical confidence. Test active interference as a separate scenario. If the collector sees an equivalent observation, or if a conservative lower bound after leakage is zero, the physical channel does not pass.
4. **Integrate only after evidence.** Consider endpoint-only one-use secret consumption and Cryptothermal Radiation separately. Cover scheduling can conceal which slots carry real messages within its threat model. It supplies no private entropy. Backups and history exports are explicit compromise cases. Review device installers and independently deployable web/app targets separately before any client integration. Compare any proposed implementation with the verified deployed surface.

Experiments use synthetic messages and isolated equipment. Document capture scope, participant authorization, retention and deletion before physical trials. Raw observations can contain device identifiers, location fingerprints or bystander signals. Publish aggregate results and generated fixtures. Canadian privacy, interception, retention and disclosure questions belong in the project’s legal review with qualified counsel. Research status establishes neither deployment authority nor a legal conclusion.

## Repository work

| Repository | Research work |
|---|---|
| PELAVIUM | Canonical charter, threat model, synthetic controls, physical protocol and reproducibility record |
| NOMC | Public research listing and future endpoint feasibility on installers and independent web/app targets |
| NODSEL | Track the distinction between research drafts and verified deployed encryption provenance |
| Private core | Evaluate relay interoperability using synthetic data and review safeguards before any implementation proposal |

The first control is an exact calculation for a synthetic binary channel. Its observer sees either the receiver’s observation unchanged or a degraded version. This isolates the research question without presuming any usable gap exists in a real room. [Reproduce the synthetic control](https://github.com/apesoft-official/nulladit-pelavium/blob/research/quanographics/experiments/quanographics/observer_gap.py).

The synthetic control passed locally. For a receiver crossover probability of 1/16, the exact modeled conditional-entropy difference was zero when the recorder received the same observations. It was about 0.324686 and 0.662710 bits per input bit for the two noisier observer settings. These report the chosen synthetic distribution and do not estimate a real radio channel.
