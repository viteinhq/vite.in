/** Takes long enough to be interrupted by SIGTERM. */
export const GET = async () => {
  console.log('slow request started');
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  return new Response('finished');
};
