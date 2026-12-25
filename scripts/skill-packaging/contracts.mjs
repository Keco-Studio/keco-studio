export const KNOWN_PERMISSIONS = Object.freeze([
  'prompt:inject', 'mcp:keco:read', 'mcp:keco:write',
]);
export const KNOWN_MCP_SERVERS = Object.freeze(['keco']);
export const SKILL_ID = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const OFFICIAL_SKILL_IDS = new Set([
  'keco-build-tables-from-document', 'keco-convert-document-to-script',
  'keco-create-character-animation', 'keco-create-map',
  'keco-develop-godot-slice-v2', 'keco-evaluate-game', 'keco-evaluate-gdd',
  'keco-godot-slice-assets', 'keco-godot-slice-delivery', 'keco-godot-slice-implementation',
  'keco-godot-slice-preflight', 'keco-godot-slice-verification', 'keco-import-local-assets',
  'keco-manage-game-design-system', 'keco-stage-script-scene', 'pixellab-map-assets',
]);

const STABLE_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const RFC3339_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|([+-])(\d{2}):(\d{2}))$/;
const METADATA_FIELDS = new Set([
  'id', 'version', 'description', 'requiredMcp', 'permissions', 'sharedReferences',
]);
const REGISTRY_FIELDS = new Set(['schemaVersion', 'sequence', 'generatedAt', 'skills']);
const REGISTRY_ENTRY_FIELDS = new Set([
  'id', 'name', 'description', 'latestVersion', 'archiveSha256', 'archiveUrl', 'signatureUrl', 'changelog',
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyFields(value, fields) {
  return Object.keys(value).every((key) => fields.has(key));
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function isKnownList(value, known) {
  return Array.isArray(value)
    && value.every((item) => known.includes(item))
    && new Set(value).size === value.length;
}

function isValidRfc3339DateTime(value) {
  const match = RFC3339_DATE_TIME.exec(value);
  if (!match) return false;

  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const offsetHour = offsetHourText === undefined ? 0 : Number(offsetHourText);
  const offsetMinute = offsetMinuteText === undefined ? 0 : Number(offsetMinuteText);
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  return month >= 1
    && month <= 12
    && day >= 1
    && day <= daysInMonth[month - 1]
    && hour <= 23
    && minute <= 59
    && second <= 59
    && offsetHour <= 23
    && offsetMinute <= 59;
}

export function validateStableSemver(value) {
  if (!STABLE_SEMVER.test(value)) throw new Error('invalid_version');
}

function validateSharedReference(value) {
  if (!isObject(value) || !hasOnlyFields(value, new Set(['source', 'destination', 'replace']))) {
    throw new Error('invalid_shared_reference');
  }
  if (!isNonEmptyString(value.source) || !isNonEmptyString(value.destination) || !isObject(value.replace)) {
    throw new Error('invalid_shared_reference');
  }
  if (!hasOnlyFields(value.replace, new Set(['from', 'to']))
    || !isNonEmptyString(value.replace.from)
    || !isNonEmptyString(value.replace.to)
    || !value.replace.to.startsWith('references/shared/')) {
    throw new Error('invalid_shared_reference');
  }
  const pluginReference = value.replace.from.startsWith('../../references/')
    && value.source === `references/${value.replace.from.slice('../../references/'.length)}`;
  const crossSkillReference = /^\.\.\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\/references\/(.+)$/u.exec(value.replace.from);
  const approvedCrossSkillReference = crossSkillReference !== null
    && OFFICIAL_SKILL_IDS.has(crossSkillReference[1])
    && value.source === `skills/${crossSkillReference[1]}/references/${crossSkillReference[2]}`;
  if (!pluginReference && !approvedCrossSkillReference
    || value.destination !== `references/shared/${value.replace.to.slice('references/shared/'.length)}`) {
    throw new Error('invalid_shared_reference');
  }
}

export function validateSkillMetadata(value) {
  if (!isObject(value) || !hasOnlyFields(value, METADATA_FIELDS)
    || Object.keys(value).length !== METADATA_FIELDS.size) {
    throw new Error('invalid_skill_metadata');
  }
  if (!isNonEmptyString(value.id) || Buffer.byteLength(value.id, 'utf8') > 64 || !SKILL_ID.test(value.id)) {
    throw new Error('invalid_skill_id');
  }
  validateStableSemver(value.version);
  if (!isNonEmptyString(value.description)) throw new Error('invalid_skill_metadata');
  if (!isKnownList(value.requiredMcp, KNOWN_MCP_SERVERS)) throw new Error('invalid_mcp_server');
  if (!isKnownList(value.permissions, KNOWN_PERMISSIONS)) throw new Error('invalid_permission');
  if (!Array.isArray(value.sharedReferences)) throw new Error('invalid_shared_reference');
  value.sharedReferences.forEach(validateSharedReference);
}

function validateRegistryEntry(value) {
  if (!isObject(value) || !hasOnlyFields(value, REGISTRY_ENTRY_FIELDS)
    || Object.keys(value).length !== REGISTRY_ENTRY_FIELDS.size
    || !isNonEmptyString(value.id)
    || Buffer.byteLength(value.id, 'utf8') > 64
    || !SKILL_ID.test(value.id)
    || !isNonEmptyString(value.name)
    || !isNonEmptyString(value.description)
    || !isNonEmptyString(value.changelog)
    || !SHA256.test(value.archiveSha256)
    || !isNonEmptyString(value.archiveUrl)
    || !isNonEmptyString(value.signatureUrl)) {
    throw new Error('invalid_registry_entry');
  }
  try {
    validateStableSemver(value.latestVersion);
    const archiveUrl = new URL(value.archiveUrl);
    const signatureUrl = new URL(value.signatureUrl);
    if (archiveUrl.protocol !== 'https:' || signatureUrl.protocol !== 'https:') throw new Error();
  } catch {
    throw new Error('invalid_registry_entry');
  }
}

export function validateRegistry(value) {
  if (!isObject(value) || !hasOnlyFields(value, REGISTRY_FIELDS)
    || Object.keys(value).length !== REGISTRY_FIELDS.size
    || value.schemaVersion !== 1
    || !Number.isSafeInteger(value.sequence)
    || value.sequence < 0
    || !Array.isArray(value.skills)
    || value.skills.length > 1000) {
    if (isObject(value) && Number.isInteger(value.sequence) && value.sequence < 0) {
      throw new Error('invalid_registry_sequence');
    }
    throw new Error('invalid_registry');
  }
  if (!isNonEmptyString(value.generatedAt)
    || !isValidRfc3339DateTime(value.generatedAt)) {
    throw new Error('invalid_registry');
  }
  const ids = new Set();
  for (const entry of value.skills) {
    validateRegistryEntry(entry);
    if (ids.has(entry.id)) throw new Error('invalid_registry');
    ids.add(entry.id);
  }
}
