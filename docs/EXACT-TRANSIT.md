# Exact Transit and chat history

Exact Transit was developed by **NULLADIT**, an Apesoft Canada project. It is a proposed check for transferring chat history between enrolled devices. Both devices approve the same transfer and selected archive. The receiving device verifies that the decrypted segments match the approved bytes in order, then imports the complete archive after verification.

If a device approves messages A, B and C, a transfer containing A, C and B fails the import check even if the encrypted session is valid. A failure before the archive is committed leaves no partial import. This design concerns the history selected for transfer. It does not establish access to messages outside that selection.

This is a design note for client users and implementers. Any released client would need an approved public protocol, authenticated device selection, a clear approval step and a restore status based on committed storage. This note does not document a currently enabled web or installer feature. [PELAVIUM research note](https://github.com/apesoft-official/nulladit-pelavium/blob/1ee35a2b907af91b378ab48aaf36b73beb5f8730/research/EXACT-TRANSIT.md)

**Aurora Passage · CA: no separate address verified** is the software release. **Aurora Covenant · CA 0x738Ebf0d99D2a0c92d7A667b825ae8aa771E9e4e** is the release registry on ZKsync Era mainnet, chain ID 324. The history transfer is a software operation between devices.
