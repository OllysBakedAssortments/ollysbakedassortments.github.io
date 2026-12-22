# Phase 04A — shared pack configuration
Replace the included files at their matching repository paths. Deploy the production Worker from your normal source (both production copies are identical), then publish the browser JS. Staging Worker is a separate optional staging deployment; do not deploy it to production. Keep ENABLE_GIRAFFE_PACK_CHECKOUT disabled. No SQL migration or inventory changes.

Rules v1: Lil 3/$10, Tall 6/$18, Feast 13/$40, Specialty +$1 each. Menu, quote, cart planning and checkout validation share the production rules. Browser uses menu configuration, with no hardcoded numeric fallback. Staging legacy catalog and hold routes use matching rules. Version is exposed in menu/quote/plan/preview, not yet persisted in reservation records; future rule changes require snapshot migration/version-aware validation before changing v1. Existing single-pack cart limitations remain for 04B. Static marketing labels unchanged.

Local checks: node --experimental-sqlite tests/test_03d_fix_routes.mjs; python -m pytest -q tests; node --check js/giraffe-pack-builder.js. No live D1, Square or browser testing performed.

Acceptance: verify draft menu remains blocked, November stock zero, September active inventory unchanged, payments disabled. In an isolated ready menu with sufficient stock, compare all three pack sizes and specialty pricing with server quotes. Do not activate the November draft just to test. Verify individual-cookie checkout remains unchanged in sandbox. Rollback: restore these files from the uploaded baseline and redeploy the previous Worker if necessary.
