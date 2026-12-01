# Phase 03D.4S — Owner acceptance synthetic stock

Deploy the updated main Worker and Crew acceptance page. Keep `OBA_DB` = production, `OBA_ACCEPTANCE_DB` = staging and confirm distinct Cloudflare database IDs. Keep public `ENABLE_GIRAFFE_PACK_CHECKOUT=false` and Square in Sandbox mode.

`GET /crew/giraffe-packs/acceptance-test` reads staged stock. `PATCH` with exact confirmation `PREPARE SYNTHETIC ACCEPTANCE STOCK` requires an authenticated Owner, the production/staging marker check, and `ENABLE_OWNER_PACK_ACCEPTANCE=true`. It creates one synthetic Online cookie for each of three specified flavors and ledger entries in the acceptance DB, only when those flavors have EMPTY, active inventory items (or none) and no holds. Missing staging catalog flavors block the operation. It is intentionally not a general-purpose inventory endpoint. `POST` creates an atomic Lil Giraffe hold; `DELETE` releases it.

**No Square charge and no payment webhook settlement are implemented in this phase.** Do not use this endpoint for real stock. No SQL migration. If an attempted seed is blocked, inspect the response and do not repeat blindly.
