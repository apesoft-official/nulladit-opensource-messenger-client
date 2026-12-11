# Messaging registration on ZKsync Era

NULLADITMessagingRegistration was deployed on chain 324 at block 73,166,897. The deployment receipt succeeded. The deployment calldata, runtime bytecode, pricing and treasury addresses, and all five constructor exemptions were checked against the prepared release.

| Component | Mainnet address |
| --- | --- |
| Messaging registrar | `0x18918563bf8876db7951321ee5ef7318d8685706` |
| NVSPRegistrationPricing | `0xdEbbc5932516c6FC083b2F2B8aAd823402f148B5` |
| Registration treasury | `0x36D65A0c504FF318Be9eE6C04531D2ebc8217906` |

[Deployment transaction](https://explorer.zksync.io/tx/0x54f43c006cdbac9acab7fb21b87d81c16696f57b84170bb05960e2f608611117)

## What happens when a wallet registers

The browser reads the standard US$10 registration price and its ETH equivalent. The ETH quote changes with the pricing feed. A quote is read-only. The user approves the registration transaction in their wallet. The registrar enforces a maximum fee and a deadline, records one registration per wallet, forwards the fee in native ETH to the treasury, and refunds any excess to the payer. Network gas is separate. The five constructor-exempt wallets register with zero fee and pay their own gas. Quotes and individual registrations require no panel vote. The contract's fee exemptions are separate from personal contact approvals.

## Finishing setup after ZKsync confirmation

Use the same wallet and browser profile that submitted the transaction. A successful receipt and a matching registration on ZKsync Era let you continue on a compatible gateway. Select **Use account** on the name screen or **Finish account setup** after reconnecting. Review the name and sign the request to reserve it. This step does not require a second payment. Once active, open **Whitelist** and select **Show my public encryption key**.

Gateways supporting early access advertise `messaging_registration: "era-included-v1"` in `GET /health`. They check chain 324, the wallet and its fee or exemption independently. Messaging and contact access are provisional until Ethereum finalization. A missing or unverifiable registration can interrupt access. A reserved name remains exclusive to its original wallet. Earlier gateways still require finalization. The browser checks again automatically when it has a saved receipt. Existing signed-in accounts retain their normal login flow.

The public wallet address and registrar are used to verify enrollment. The gateway may repeat blockchain queries while provisional access is in use. The RPC provider may observe the requested wallet and timing. The client adds no new analytics, wallet storage or message content to these checks. Installer builds with an older bundled client may still wait for finalization until updated.

## Deployment checks

Frankfurt deployed gateway revision `c8a50c022b19dc9ddf13983979a9fea707004459`. A disposable wallet completed a live setup challenge, obtained a name offer, and submitted a wallet-signed and device-signed request without paying. The gateway returned the deployed registrar address during setup and rejected that unpaid request. This check did not spend user funds. A successful paid end-to-end production signup has yet to be verified.

[Browser integration](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/49) · [Mainnet client configuration](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/50)
