// Runs Playwright with the staging stack locally via infisical, but bare when
// the environment is already supplied another way: CI runners have no
// infisical binary, and ci.yml injects the same variables through the Infisial
// secrets action plus E2E_WEB_SERVER_COMMAND instead.
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const playwrightArgs = ['test', ...process.argv.slice(2)];
const inCi = process.env.CI === 'true' || process.env.CI === '1';

function hasInfisical() {
  const probe = spawnSync('infisical', ['--version'], { stdio: 'ignore' });
  return !probe.error;
}

let command = 'playwright';
let args = playwrightArgs;
if (!inCi && hasInfisical()) {
  command = 'infisical';
  args = ['run', '--env=staging', '--', 'playwright', ...playwrightArgs];
} else if (!inCi) {
  console.warn('infisical not found; running playwright with the current environment.');
}

const result = spawnSync(command, args, { stdio: 'inherit' });
process.exit(result.error ? 1 : (result.status ?? 1));
