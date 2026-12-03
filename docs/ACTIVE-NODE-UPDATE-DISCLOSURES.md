# Active Nodes update disclosures

The public client can display optional operator-reported update information from the node's existing HTTPS `/health` response. Availability of a node, its software inventory, and the status of a reported order are separate claims. The status page treats update disclosures as endpoint reports. It does not use them to approve releases or select nodes.

The optional `installed_updates` array supports up to 64 entries. An entry has a plain-text `title` of at most 120 characters and an optional plain-text `version` of at most 80 characters. `government_ordered: true` displays **Government-ordered update** on that entry. Optional `claimed_jurisdiction` is plain text of at most 120 characters. The client displays the flag for any jurisdiction, including when the jurisdiction is unspecified. Only publish information authorized for public disclosure. Omit order documents, case files, personal identifiers, and private operational data.

An absent or incompatible report leaves installation and government-order status unavailable. A reported false flag describes what the endpoint reported. It does not establish the absence of an order. An endpoint report does not establish the authenticity, validity, or scope of an order.
