type Env = Record<string, string | undefined>;

export interface Config {
  /** The public address of this instance, without a trailing slash. All links start with it. */
  origin: string;
  databaseUrl: string;
  retentionDays: number;
}

/** Never contains the rejected value, because it may include a password. */
function invalid(name: string, reason: string, example: string): Error {
  return new Error(`${name} ${reason}. Example: ${name}=${example}`);
}

function parseOrigin(value: string | undefined): string {
  const example = 'https://example.com';
  if (!value) throw invalid('ORIGIN', 'is missing', example);
  // The pattern leaves no room for a path, a query or a password.
  if (!/^https?:\/\/[^/\\?#@\s]+\/?$/i.test(value) || !URL.canParse(value)) {
    throw invalid(
      'ORIGIN',
      'must be a full address that starts with http:// or https:// and has no path',
      example
    );
  }
  return new URL(value).origin;
}

function parseDatabaseUrl(value: string | undefined): string {
  const example = 'postgres://USER:PASSWORD@localhost:5432/vitein';
  if (!value) throw invalid('DATABASE_URL', 'is missing', example);
  const protocol = URL.canParse(value) ? new URL(value).protocol : undefined;
  if (protocol !== 'postgres:' && protocol !== 'postgresql:') {
    throw invalid('DATABASE_URL', 'is not a valid Postgres address', example);
  }
  return value;
}

function parseRetentionDays(value: string | undefined): number {
  if (!value) return 30;
  const days = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(days >= 1 && days <= 365)) {
    throw invalid('RETENTION_DAYS', 'must be a whole number from 1 to 365', '30');
  }
  return days;
}

// The Node adapter reads the next two settings itself. They are only checked here.

function checkPort(value: string | undefined): void {
  if (value === undefined) return;
  const port = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(port >= 1 && port <= 65535)) {
    throw invalid('PORT', 'must be a whole number from 1 to 65535', '3000');
  }
}

function checkBodySizeLimit(value: string | undefined): void {
  if (value !== undefined && !/^0*[1-9]\d*[KMG]?$/i.test(value)) {
    throw invalid('BODY_SIZE_LIMIT', 'must be a number of bytes, or one with K, M or G', '12M');
  }
}

/** Reads and checks all settings in one place. Throws an error that is safe to log. */
export function readConfig(env: Env = process.env): Config {
  checkPort(env.PORT);
  checkBodySizeLimit(env.BODY_SIZE_LIMIT);
  return {
    origin: parseOrigin(env.ORIGIN),
    databaseUrl: parseDatabaseUrl(env.DATABASE_URL),
    retentionDays: parseRetentionDays(env.RETENTION_DAYS)
  };
}
