# Phase 03D.4R — Isolated Owner pack inventory hold

Deploy **only** `oba-checkout/worker.js` to the main `oba-checkout` Worker (after reviewing differences from currently deployed code); upload `crew/giraffe-pack-acceptance.html` to GitHub. Preserve `OBA_DB`=production and `OBA_ACCEPTANCE_DB`=staging. Confirm their D1 IDs differ.

The endpoint `GET /crew/giraffe-packs/acceptance-test` reads synthetic drop `stage-00c-test` and three product IDs. `POST` creates a D1-atomic 3-flavor test hold only if all three have 1 Online unit and required Owner/sandbox/isolation/flag conditions pass. `DELETE` releases only an unlinked acceptance-test reservation. Production pack checkout stays disabled.

**Required environment variable for POST only:** `ENABLE_OWNER_PACK_ACCEPTANCE=true` (keep false until verified). `ENABLE_GIRAFFE_PACK_CHECKOUT=false`, `SQUARE_ENVIRONMENT=sandbox`.

**No SQL migrations.** If `stage-00c-test` lacks the three inventory items or Online allocations, use approved staging inventory tools and **never** production D1.

**NOT A PAYMENT TEST:** No Square API, checkout attempts, or webhooks are exercised. Before adding real Sandbox payments, webhook and settlement operations must be explicitly isolated to `OBA_ACCEPTANCE_DB` end-to-end.
