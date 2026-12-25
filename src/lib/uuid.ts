const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

/** True for an ID as this app writes it. Postgres reports an error for every other text. */
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);
