// Runs before the app. With every SIGUSR2, a quarter of an hour passes for everything that measures
// how long ago something was. The time of day stays as it is.

const QUARTER = 15 * 60_000;
const original = performance.now.bind(performance);
let passed = 0;
performance.now = () => original() + passed;
process.on('SIGUSR2', () => {
  passed += QUARTER;
  console.log('A quarter of an hour has passed');
});
