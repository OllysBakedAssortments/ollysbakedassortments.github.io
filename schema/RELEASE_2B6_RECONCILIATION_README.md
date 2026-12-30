# Release 2B.6 — passive lifecycle reconciliation

Merge the four storefront files and this README. No Worker deployment or migration. Keep both pack flags disabled.

Recorded active/uncertain holds are checked on reconnect, foreground return, recovery storage changes and every 15 seconds while visible. Overlapping manager refreshes are suppressed. A lifecycle response cannot overwrite a marker changed during its request. Draft creation rechecks the marker after the asynchronous feature gate. Identical marker writes are suppressed to avoid storage event loops.

No automatic hold creation, extension or release mutation. Expiration is reconciled through server status. Uncertain absent records remain blocked. This is not a distributed lock; live concurrency and browser interaction tests remain necessary. Standalone pricing is unchanged.

Rollback: restore the four storefront files from the previous commit.
