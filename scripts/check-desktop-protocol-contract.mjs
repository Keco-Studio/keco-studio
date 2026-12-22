import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const desktopPath = process.argv[2];
if (!desktopPath) fail('Usage: node scripts/check-desktop-protocol-contract.mjs <desktop-protocol.json>');

try {
  const [requirements, desktop] = await Promise.all([
    readJson(path.resolve('config/desktop-required-capabilities.json')),
    readJson(path.resolve(desktopPath)),
  ]);
  validateRequirements(requirements);
  validateDesktop(desktop);

  if (desktop.protocolVersion < requirements.minimumProtocolVersion) {
    fail(`protocolVersion ${desktop.protocolVersion} is older than required ${requirements.minimumProtocolVersion}`);
  }
  const available = new Set(desktop.capabilities);
  const missing = requirements.capabilities.filter((capability) => !available.has(capability));
  if (missing.length > 0) fail(`Missing desktop capabilities: ${missing.join(', ')}`);

  process.stdout.write('Desktop protocol contract is compatible.\n');
} catch (error) {
  fail(error instanceof Error ? error.message : 'Unable to check desktop protocol contract');
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

function validateRequirements(value) {
  if (!isRecord(value) || value.schemaVersion !== 1) fail('Invalid web schemaVersion');
  if (!Number.isInteger(value.minimumProtocolVersion) || value.minimumProtocolVersion < 1) {
    fail('Invalid web minimumProtocolVersion');
  }
  validateCapabilities(value.capabilities, 'web capabilities');
  validateCapabilities(value.optionalCapabilities, 'web optional capabilities', true);
  const overlap = value.optionalCapabilities.filter((capability) => value.capabilities.includes(capability));
  if (overlap.length > 0) fail(`Duplicate required and optional capabilities: ${overlap.join(', ')}`);
}

function validateDesktop(value) {
  if (!isRecord(value) || value.schemaVersion !== 1) fail('Invalid desktop schemaVersion');
  if (!Number.isInteger(value.protocolVersion) || value.protocolVersion < 1) {
    fail('Invalid desktop protocolVersion');
  }
  validateCapabilities(value.capabilities, 'desktop capabilities');
}

function validateCapabilities(value, label, allowEmpty = false) {
  if (
    !Array.isArray(value)
    || (!allowEmpty && value.length === 0)
    || value.some((capability) => typeof capability !== 'string' || capability.length === 0)
    || new Set(value).size !== value.length
  ) fail(`Invalid ${label}`);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
