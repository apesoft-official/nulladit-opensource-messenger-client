# Aurora Passage proposal test results

This evidence applies to the frozen Frankfurt staging candidate. Its software revision is `28f1872c045ea9c491856b4b68a6db381f9d7416`. Its release archive SHA-256 is `2711aa260573155c508cf3f103d6ee81d8002a26f34e010249b7598d2926a6f1`.

| Verification | Recorded result | GitHub evidence |
| --- | --- | --- |
| Integrated candidate CI | Native, gateway, candidate artifact, Chromium, Firefox, WebKit and HQC research jobs passed. The chain-324 job was skipped. | [Integrated workflow results, restricted logs](https://github.com/apesoft-official/nulladit-private-proprietary/actions/runs/47012776626) |
| Frozen release package | Two builds and the loaded-image smoke check passed. | [Package workflow results, restricted logs](https://github.com/apesoft-official/nulladit-private-proprietary/actions/runs/47012748492) |
| Frankfurt staging | The frozen archive started successfully in an isolated staging run on attempt 2. | [Frankfurt staging results, restricted logs](https://github.com/apesoft-official/nulladit-private-proprietary/actions/runs/47017844167/attempts/2) |
| Packaged browser tests | Chromium, Firefox and WebKit transferred and reopened 16 committed messages and reported zero partial imports after interruption. WebKit missed a slot on the original attempt and passed on retry. The tests used loopback. | [Packaged browser results, restricted logs](https://github.com/apesoft-official/nulladit-private-proprietary/actions/runs/47019147817) |
| Open-source client integration | The history-transfer review adapter and browser capability checks have separate public evidence. | [Review adapter](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/126) · [Capability checks](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/127) |
| Earlier VORTICAVIUM research | The public research record summarizes transfer correctness and observer-measurement experiments on earlier candidates. | [Public research evidence](https://github.com/apesoft-official/nulladit-pelavium/blob/e0891e6f4faee04e1771676d555eb89615578ee6/research/CRYPTOTHERMAL-POOL-COST-HYPOTHESIS.md#prior-project-evidence-not-a-result-of-the-proposed-pool) |

Public Frankfurt delivery verification and independent network concealment measurements are pending.
