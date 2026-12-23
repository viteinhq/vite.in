// Runs before the app, see `startApp`. Only the clock of the app is wrong, not the one of the
// computer. The address names the difference in seconds.
const difference = Number(new URL(import.meta.url).searchParams.get('seconds')) * 1000;
const now = Date.now.bind(Date);
Date.now = () => now() + difference;
