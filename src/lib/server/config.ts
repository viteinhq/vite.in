import path from 'node:path';

type Env = Record<string, string | undefined>;

export interface Config {
  /** The public address of this instance, without a trailing slash. All links start with it. */
  origin: string;
  databaseUrl: string;
  retentionDays: number;
  /** The folder for pictures. */
  dataDir: string;
  /** The largest request in bytes, as the Node adapter reads it. */
  bodySizeLimit: number;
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

/** Whether the app can write there only decides about pictures, so it does not matter here. */
function parseDataDir(value: string | undefined): string {
  if (!value) return '/data';
  if (!path.isAbsolute(value) || value.includes('\0')) {
    throw invalid('DATA_DIR', 'must be the full path of a folder', '/data');
  }
  return path.resolve(value);
}

// The Node adapter reads the next settings itself. They are only checked here.

function checkPort(value: string | undefined): void {
  if (value === undefined) return;
  const port = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(port >= 1 && port <= 65535)) {
    throw invalid('PORT', 'must be a whole number from 1 to 65535', '3000');
  }
}

const UNITS: Record<string, number> = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 };

/** Without a value, the adapter takes 512 KB. */
function parseBodySizeLimit(value = '512K'): number {
  if (!/^0*[1-9]\d*[KMG]?$/i.test(value)) {
    throw invalid('BODY_SIZE_LIMIT', 'must be a number of bytes, or one with K, M or G', '12M');
  }
  return parseInt(value) * (UNITS[value.slice(-1).toUpperCase()] ?? 1);
}

/** The adapter ignores an empty value. */
function checkSeconds(name: string, value: string | undefined): void {
  if (value && !/^\d+$/.test(value)) throw invalid(name, 'must be a whole number of seconds', '60');
}

/** Set by systemd when it opens the port for the app. Follows the way the adapter reads them. */
function checkSocketActivation(pid = '0', sockets = '0'): void {
  if (![0, process.pid].includes(parseInt(pid))) {
    throw invalid('LISTEN_PID', 'must be 0 or the process ID of the app', '0');
  }
  if (parseInt(sockets) > 1) throw invalid('LISTEN_FDS', 'must be 0 or 1', '1');
}

/** Reads and checks the settings in one place. Throws an error that is safe to log. */
export function readConfig(env: Env = process.env): Config {
  checkPort(env.PORT);
  checkSeconds('KEEP_ALIVE_TIMEOUT', env.KEEP_ALIVE_TIMEOUT);
  checkSeconds('HEADERS_TIMEOUT', env.HEADERS_TIMEOUT);
  checkSocketActivation(env.LISTEN_PID, env.LISTEN_FDS);
  return {
    origin: parseOrigin(env.ORIGIN),
    databaseUrl: parseDatabaseUrl(env.DATABASE_URL),
    retentionDays: parseRetentionDays(env.RETENTION_DAYS),
    dataDir: parseDataDir(env.DATA_DIR),
    bodySizeLimit: parseBodySizeLimit(env.BODY_SIZE_LIMIT)
  };
}
