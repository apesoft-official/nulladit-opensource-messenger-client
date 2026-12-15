# Nulladit's 3Gold Pelavium Traffic Standard (N3GPTC)

**Design requirement for NULLADIT encrypted messaging · Research only · No verified production activation**

The [current standard](https://github.com/apesoft-official/nulladit-pelavium/blob/main/research/N3GPTC/README.md) defines a traffic layer around end-to-end encrypted messages. Aurora remains responsible for endpoint encryption, authentication and key updates. A release claiming 3Gold must meet both sets of requirements. Existing releases need separate evidence. [NODSEL](https://github.com/apesoft-official/nulladit-deployed-open-source-encryption-logic) records what can be verified for a particular release.

## Rules for a conforming implementation

1. Model the pool as a logical circle. Each scheduled pulse appears to originate at one common centre. The centre describes the observer's view and does not require a central operator.
2. Select three distinct eligible operators for each pulse. Every successive triple must exclude the preceding triple, including at batch boundaries. Alternate clockwise and counterclockwise traversal on each pulse. Fewer than six eligible operators cannot meet this rule.
3. Keep the authenticated end-to-end ciphertext inside the pool envelope. Bind both pulse contexts, the message and the intended recipient to verified evidence. Use fresh authenticated duty keys and distinct processing phases. Apply the same path to self-addressed and external traffic.
4. A first pulse leaves the job pending. Require both adjacent stages and a valid recipient confirmation for the same job. A missing or inconsistent proof cannot produce success. Retries must preserve message identity and avoid duplicate delivery. Never silently switch a 3Gold job to a single pulse.
5. Account for ordinary and synthetic cells across the pool, separately in each direction. The reference workload uses 75% ordinary and 25% cover. The cover ceiling allows a lower share when demand is insufficient. Synthetic traffic cannot establish genuine-message service. Keep service rewards separate from private relationships and never infer human origin from delivery alone.

## What the mathematics supports

For a fixed set of f out of n eligible identities with n ≥ 6, draw the first triple uniformly and each following triple uniformly from the preceding complement. The chance the set includes an entire adjacent pair is C(f,6) / C(n,6), with C(f,6) = 0 for f < 6. Every six-element union has exactly C(6,3) = 20 ordered splits. The transition graph has constant degree in both directions, so a uniform starting law remains uniform at each pulse. This is a membership probability. Independent control, uniform real draws and relationship privacy require separate evidence.

In the eight-identity example the 560 ordered pairs give 28 equally likely unions. A fixed six hold both triples with probability 1/28. Adjacent batches share one pulse. The chance of at least one such event across two successive batches is 19/280, because after a fully included pair only one of the ten possible next triples is entirely in that same set. Treating batches as independent would give the wrong answer.

[Study 01](https://github.com/apesoft-official/nulladit-pelavium/blob/b25f7fd1118a3e1aea74613a4fb18a48b69ae470/research/N3GPTC/01/PAPER.md) measures a different quantity. With four visible identities and independent half-probability hidden shuffles, seeing only the final ordering reduces the model's leakage from 0.6528 to 0.0901 bits per target. Seeing the intermediate ordering removes that gain. Reversal alone gave no average gain in the two models tested. In the separate repeated-target model with ideal mixing and six visible identities, two-pulse disclosure exceeds the fixed team's probability at batch 13. These counterexamples rule out a blanket claim of superiority.

## Verification and release evidence

The [reference specification](https://github.com/apesoft-official/nulladit-pelavium/blob/b25f7fd1118a3e1aea74613a4fb18a48b69ae470/research/N3GPTC/README.md) has SHA-256 `23ff7a24edf704f23e5ba73a04707261fdd75d3dc241e66e6312f3769efe8558`. Compare the current version against this reference when reviewing changes. From a current [Pelavium checkout](https://github.com/apesoft-official/nulladit-pelavium) run

```sh
cd research/N3GPTC
python3 -B verify_membership.py
python3 -B verify_continuity.py
(cd 01 && sha256sum -c SHA256SUMS && python3 -B verify.py)
```

Before reporting live coverage, match the approved client, provider and gateway releases to their artifacts. Demonstrate a complete encrypted exchange, failed and retried delivery, and both self and external paths on the supported targets. Publish only aggregate synthetic evidence. The model and tests require no user records or traffic capture.
