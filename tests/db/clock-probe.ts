// Runs before the app, see `startApp`. Only the clock of the app is wrong, not the one of the
// computer. The address names the difference in seconds.
const difference = Number(new URL(import.meta.url).searchParams.get('seconds')) * 1000;
const RealDate = Date;
const now = () => RealDate.now() + difference;
globalThis.Date = new Proxy(RealDate, {
  // `new Date()` reads the clock, `new Date(value)` does not.
  construct: (target, values, newTarget) =>
    Reflect.construct(target, values.length > 0 ? values : [now()], newTarget) as Date,
  apply: () => new RealDate(now()).toString(),
  get: (target, name) => (name === 'now' ? now : (Reflect.get(target, name) as unknown))
});
