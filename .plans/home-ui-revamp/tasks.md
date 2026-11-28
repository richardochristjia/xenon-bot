# Agents home revamp

## Plane CLI contract
- [x] Create isolated companion checkout under Xenon’s .git from upstream default branch; preserve dirty sibling checkout.
- [x] Add validated optional creation timestamp to JSON model and issue adapter; assert separate timestamps and preserved excerpt in loopback CLI test.
- [x] Capture commit and tested patch for parent delivery; record CLI upgrade prerequisite. Companion `home-ui-created-at@4bf5131ec751710dae04f9aec03f30d3de26f591`; apply `plane-cli-created-at.patch` and upgrade CLI before Xenon.

## Dashboard data
- [x] Migrate SQLite, sync/persist dates while preserving local seen, derive plain-text excerpt, expose validated state and measured sync/stale status.
- [x] Mark seen only on actual detail open or accepted draft; cover existing rows, old CLI, unknown dates, resync and failure.
- [x] Expose wait transition time, slot recovery and exit metadata; keep Queue sort intact.

## Actions and session state
- [x] Keep gate, review, generic waiting and recovery targets accurate; scope shortcuts to home.
- [x] Establish terminal fallback; reject legacy HTTP input, reconcile on existing events; no notification acknowledged by unsupported replies.
- [x] Cover stale, concurrent, generic wait and unavailable runner with fake runner tests; browser fallback and WS reconciliation in Home UI verification. Confirmed-binary case not applicable to current runner.

## Home UI
- [x] Build honeycomb, adaptive roster, status legend/meter and peek from shared live state; preserve shell themes and unrelated screens.
- [x] Build Needs you view and all-open Plane feed with counts, priority, creation order, filters, unseen marker, excerpt and real actions.
- [x] Support first/empty/loading/stale/failed/full states, focus, reduced motion, keyboard and phone reflow; extend fixture deterministically.

## Verify and roll out preparation
- [ ] Run companion and Xenon checks and update CLI-before-Xenon deployment documentation; never deploy to a real host.
- [ ] Carry companion result/dependency into Xenon PR and leave no unrelated planning artifacts staged.

## Verification
- [ ] Verify CLI timestamps/excerpt, persistent seen vs undrafted, creation order and unchanged Queue.
- [ ] Verify request routing, exactly-once eligible reply or honest fallback, rejection cases and WS state/notification reconciliation.
- [ ] Verify first run, all clear, loading/sync failure/stale, full capacity, failed/reused slot, notification, auth and recovery behavior.
- [ ] Verify visual layout, touch/keyboard, wrapping, focus/contrast, reduced motion and themes at named widths.
- [ ] Verify design gate, axe, production fixture snapshots and non-home regression suite.
- [ ] Record Updates: review complete implementation; write exact approved entries from plan.md only where behavior matches; do not write wrong entries and report any divergence in final summary.

## Manual checks
- [ ] manual: On deployed host verify updated CLI creation time against Plane; Sync and compare order. Upgrade CLI before deploy.
- [ ] manual: In a real session check terminal fallback and verify actual input/status for each supported binary type before enabling.
