# Phase 03D.4T — Owner Sandbox payment acceptance

- Deploy `oba-checkout/worker.js` to the EXISTING main Worker only after backing up the active version and checking that this package matches your deployed source.
- Deploy `crew/giraffe-pack-acceptance.html` to GitHub Pages.
- Do not apply D1 SQL or add a root README.
- Bind `OBA_DB` to production and `OBA_ACCEPTANCE_DB` to distinct `oba-orders-staging`.
- Keep `ENABLE_GIRAFFE_PACK_CHECKOUT=false`. Existing `ENABLE_OWNER_PACK_ACCEPTANCE=true` is needed for holds.
- NEW `ENABLE_OWNER_PACK_PAYMENT_ACCEPTANCE` must be exactly `true` to enable the separate owner-only payment endpoint; default absent/false is disabled. Set true only once safe testing is intended; turn off afterward.
- Verify `SQUARE_ENVIRONMENT=sandbox`, `SQUARE_ACCESS_TOKEN` Sandbox, and `SQUARE_LOCATION_ID` belongs to the same Sandbox seller.
- Existing reservation release page is disabled for a payment-linked hold. The new payment endpoint uses Square Sandbox `cnon:card-nonce-ok` internally, not any card details.
- To test: Create a fresh isolated Lil hold, then click `Execute $11 Sandbox payment` once; verify payment ID, converted reservation, three sale movements and sold=1 per flavor in acceptance D1.
- Do NOT press the payment button multiple times if a result is unclear. The same reservation ID is used as a stable idempotency key, but manual Square/D1 inspection is necessary after unknown failures.
- Tagged Square webhook `payment.reference_id` events are ignored by the production DB path. Settlement is synchronous and retried only via the same reservation ID; this is not a fully generalized acceptance-webhook implementation. Verify webhook payload reference IDs in Sandbox.
- No live payment or database test was executed when creating this package. JS syntax and static assertions only.
- Warning: The acceptance route deliberately does not process actual credit cards, only the Sandbox fixture token.
