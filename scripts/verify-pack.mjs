#!/usr/bin/env node
/**
 * Fail if npm pack would ship test files. Run after `npm pack --dry-run`.
 */
import { execSync } from 'node:child_process';

const out = execSync('npm pack --dry-run 2>&1', { encoding: 'utf8' });
const bad = out
  .split('\n')
  .filter((line) => line.includes('npm notice') && /\.test\.js|engine\/test\//.test(line));
if (bad.length) {
  console.error('Pack verification failed — test paths would ship:\n' + bad.join('\n'));
  process.exit(1);
}
console.log('Pack verification OK (no test files in tarball listing)');