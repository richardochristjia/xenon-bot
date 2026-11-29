## Build
- [x] Round `left` and `top` in `at()` in `src/app/login/page.tsx` to 2 decimals, with a one-line why comment

## Test
- [x] Add an e2e test in `e2e/app.spec.ts` that loads `/login` and asserts no console message matches `didn't match` or `hydration-mismatch`

## Verification
- [x] Loading `/login` in dev Chromium logs no hydration-mismatch warning (new e2e test passes)
- [x] Existing e2e tests (`npm run e2e`) and unit tests (`npm test`) pass
- [x] Rounded coordinates match between Node and Chromium for all 118 electron and rider values and survive the browser style round trip (throwaway probe, not left in the repo)
