import { execFileSync } from 'node:child_process';
import { isAllowedDependency } from './licenses.ts';

type LicenseReport = Record<string, { name: string; versions: string[] }[]>;

const output = execFileSync('pnpm', ['licenses', 'list', '--json'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024
});
const report = JSON.parse(output) as LicenseReport;
const entries = Object.entries(report);

if (entries.length === 0) {
  console.error('No dependencies found. Run pnpm install first.');
  process.exit(1);
}

const rejected = entries
  .map(
    ([license, packages]) =>
      [license, packages.filter(({ name }) => !isAllowedDependency(name, license))] as const
  )
  .filter(([, packages]) => packages.length > 0);

if (rejected.length > 0) {
  console.error('These dependencies have a license that is not cleared for AGPL-3.0:');
  for (const [license, packages] of rejected) {
    for (const { name, versions } of packages) {
      console.error(`  ${name}@${versions.join(', ')}: ${license}`);
    }
  }
  process.exit(1);
}

const count = entries.reduce((sum, [, packages]) => sum + packages.length, 0);
console.log(`Licenses of ${count} dependencies are compatible with AGPL-3.0.`);
