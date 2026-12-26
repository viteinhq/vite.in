// Runs before the app and shortens the time that a download may stand still, which is five minutes.

const FIVE_MINUTES = 5 * 60_000;
const original = globalThis.setTimeout;
globalThis.setTimeout = Object.assign(
  (run: (...values: unknown[]) => void, time?: number, ...values: unknown[]) =>
    original(run, time === FIVE_MINUTES ? 1_000 : time, ...values),
  original
);
