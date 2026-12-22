type Env = Record<string, string | undefined>;

export interface Config {
  databaseUrl: string;
  retentionDays: number;
}

/** Never contains the rejected value, because it may include a password. */
function invalid(name: string, reason: string, example: string): Error {
  return new Error(`${name} ${reason}. Example: ${name}=${example}`);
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

/** Reads and checks all settings in one place. Throws an error that is safe to log. */
export function readConfig(env: Env = process.env): Config {
  return {
    databaseUrl: parseDatabaseUrl(env.DATABASE_URL),
    retentionDays: parseRetentionDays(env.RETENTION_DAYS)
  };
}
