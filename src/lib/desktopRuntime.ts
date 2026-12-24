'use client';

import desktopRequirements from '../../config/desktop-required-capabilities.json';

export const MAX_DESKTOP_FILE_BYTES = 64 * 1024 * 1024;
export const DESKTOP_CHUNK_BYTES = 256 * 1024;
const PRODUCTION_APP_ORIGIN = 'https://keco-studio-main.vercel.app';
const PRODUCT_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export type DesktopCapability =
  | 'desktop.begin_google_oauth'
  | 'desktop.open_external_url'
  | 'desktop.save_file.v1'
  | 'desktop.skills.v1'
  | 'desktop.mcp.v1';

export type DesktopRuntimeState =
  | { kind: 'browser' }
  | { kind: 'legacy-unknown' }
  | {
      kind: 'desktop';
      productVersion: string;
      protocolVersion: number;
      platform: 'windows' | 'macos';
      arch: 'x64' | 'arm64';
      capabilities: DesktopCapability[];
    };

export type DesktopSkillView = {
  id: string;
  activeVersion: string;
  enabled: boolean;
  status: string;
};

export type DesktopAgentStatus =
  | { kind: 'connected'; skillsRuntime: 'available'; skills: DesktopSkillView[] }
  | {
      kind: 'unavailable';
      skillsRuntime: 'unavailable';
      reason: 'agent_unavailable' | 'invalid_agent_response';
    }
  | { kind: 'legacy-unknown' };

export type DesktopMcpErrorReason =
  | 'login_required'
  | 'network_unavailable'
  | 'service_unavailable'
  | 'invalid_server_response';

export type DesktopMcpStatus =
  | { status: 'disconnected' }
  | { status: 'connecting' }
  | { status: 'connected'; toolCount: number }
  | { status: 'error'; reason: DesktopMcpErrorReason };

export type ExternalPurpose = 'payment' | 'support' | 'content';
export type WebTarget = 'same-window' | 'new-tab';
export type OpenResult = { status: 'opened' | 'cancelled' };
export type SaveResult = { status: 'saved' | 'cancelled' };

export type DesktopCommand =
  | 'desktop.get_runtime_info'
  | 'desktop.get_agent_status'
  | 'desktop.begin_google_oauth'
  | 'desktop.open_external_url'
  | 'desktop.save_file_begin'
  | 'desktop.save_file_chunk'
  | 'desktop.save_file_finish'
  | 'desktop.save_file_cancel'
  | 'desktop.mcp_status'
  | 'desktop.mcp_connect'
  | 'desktop.mcp_disconnect'
  | 'desktop.skills_list'
  | 'desktop.skills_refresh_catalog'
  | 'desktop.skills_install'
  | 'desktop.skills_upgrade'
  | 'desktop.skills_set_enabled'
  | 'desktop.skills_uninstall';

export type DesktopBridge = {
  invoke<T = unknown>(command: DesktopCommand, payload: Record<string, unknown>): Promise<T>;
};

declare global {
  interface Window {
    zero?: DesktopBridge;
  }
}

type BeginResult =
  | { status: 'cancelled' }
  | { status: 'ready'; transferId: string };

const knownCapabilities = new Set<DesktopCapability>(
  [
    ...desktopRequirements.capabilities,
    ...desktopRequirements.optionalCapabilities,
  ] as DesktopCapability[],
);

export class DesktopRuntimeContractError extends Error {
  constructor() {
    super('Keco Desktop returned invalid runtime information.');
    this.name = 'DesktopRuntimeContractError';
  }
}

export class DesktopAgentStatusContractError extends Error {
  constructor() {
    super('Keco Desktop returned invalid Agent status.');
    this.name = 'DesktopAgentStatusContractError';
  }
}

export class DesktopMcpStatusContractError extends Error {
  constructor() {
    super('Keco Desktop returned invalid MCP status.');
    this.name = 'DesktopMcpStatusContractError';
  }
}

export type DesktopSkillErrorCode =
  | 'desktop_required'
  | 'invalid_request'
  | 'catalog_unavailable'
  | 'catalog_replayed'
  | 'unknown_skill'
  | 'invalid_signature'
  | 'hash_mismatch'
  | 'invalid_package'
  | 'incompatible_runtime'
  | 'missing_dependency'
  | 'permission_denied'
  | 'disk_full'
  | 'operation_busy'
  | 'cancelled'
  | 'recovery_required'
  | 'agent_unavailable'
  | 'invalid_agent_response';

export class DesktopSkillError extends Error {
  constructor(public readonly code: DesktopSkillErrorCode) {
    super(skillErrorMessage(code));
    this.name = 'DesktopSkillError';
  }
}

export type DesktopSkillOperationResult = {
  status: 'completed' | 'cancelled';
  operationId: string;
};

export function getDesktopBridge(): DesktopBridge | undefined {
  if (typeof window === 'undefined' || typeof window.zero?.invoke !== 'function') return undefined;
  return window.zero;
}

export async function getDesktopRuntimeInfo(): Promise<DesktopRuntimeState> {
  const bridge = getDesktopBridge();
  if (!bridge) return { kind: 'browser' };

  let value: unknown;
  try {
    value = await bridge.invoke('desktop.get_runtime_info', {});
  } catch (error) {
    if (isUnknownCommandError(error)) return { kind: 'legacy-unknown' };
    throw new Error('Unable to read Keco Desktop runtime information.');
  }

  return parseDesktopRuntimeInfo(value);
}

export async function getDesktopAgentStatus(): Promise<DesktopAgentStatus> {
  const bridge = getDesktopBridge();
  if (!bridge) throw new Error('Keco Desktop bridge is unavailable.');

  let value: unknown;
  try {
    value = await bridge.invoke('desktop.get_agent_status', {});
  } catch (error) {
    if (isUnknownCommandError(error)) return { kind: 'legacy-unknown' };
    throw new Error('Unable to read Keco Desktop Agent status.');
  }

  return parseDesktopAgentStatus(value);
}

export async function getDesktopMcpStatus(): Promise<DesktopMcpStatus> {
  const value = await invokeDesktopMcpCommand('desktop.mcp_status');
  return parseDesktopMcpStatus(value);
}

export async function connectDesktopMcp(): Promise<{ status: 'started' }> {
  const value = await invokeDesktopMcpCommand('desktop.mcp_connect');
  if (!isRecord(value) || !hasExactKeys(value, ['status']) || value.status !== 'started') {
    throw new DesktopMcpStatusContractError();
  }
  return { status: 'started' };
}

export async function disconnectDesktopMcp(): Promise<{
  status: 'disconnected' | 'cancelled';
}> {
  const value = await invokeDesktopMcpCommand('desktop.mcp_disconnect');
  if (!isRecord(value)
    || !hasExactKeys(value, ['status'])
    || (value.status !== 'disconnected' && value.status !== 'cancelled')) {
    throw new DesktopMcpStatusContractError();
  }
  return { status: value.status };
}

async function invokeDesktopMcpCommand(
  command: Extract<DesktopCommand, `desktop.mcp_${string}`>,
): Promise<unknown> {
  const bridge = getDesktopBridge();
  if (!bridge) throw new Error('Keco Desktop bridge is unavailable.');
  try {
    return await bridge.invoke(command, {});
  } catch {
    throw new Error('Unable to read Keco Desktop MCP status.');
  }
}

export async function refreshSkillCatalog(): Promise<{ status: 'refreshed' }> {
  const value = await invokeSkillCommand('desktop.skills_refresh_catalog', {});
  if (!isRecord(value) || !hasExactKeys(value, ['status']) || value.status !== 'refreshed') {
    throw new DesktopSkillError('invalid_agent_response');
  }
  return { status: 'refreshed' };
}

export async function installSkill(skillId: string): Promise<DesktopSkillOperationResult> {
  return invokePreparedSkillCommand('desktop.skills_install', skillId);
}

export async function upgradeSkill(skillId: string): Promise<DesktopSkillOperationResult> {
  return invokePreparedSkillCommand('desktop.skills_upgrade', skillId);
}

export async function setSkillEnabled(
  skillId: string,
  enabled: boolean,
): Promise<{ status: 'completed' }> {
  validateSkillId(skillId);
  const value = await invokeSkillCommand('desktop.skills_set_enabled', { skillId, enabled });
  if (!isRecord(value) || !hasExactKeys(value, ['status']) || value.status !== 'completed') {
    throw new DesktopSkillError('invalid_agent_response');
  }
  return { status: 'completed' };
}

export async function uninstallSkill(
  skillId: string,
): Promise<{ status: 'completed' | 'cancelled'; skillId: string }> {
  validateSkillId(skillId);
  const value = await invokeSkillCommand('desktop.skills_uninstall', { skillId });
  if (!isRecord(value)
    || !hasExactKeys(value, ['status', 'skillId'])
    || (value.status !== 'completed' && value.status !== 'cancelled')
    || value.skillId !== skillId) {
    throw new DesktopSkillError('invalid_agent_response');
  }
  return { status: value.status, skillId };
}

async function invokePreparedSkillCommand(
  command: 'desktop.skills_install' | 'desktop.skills_upgrade',
  skillId: string,
): Promise<DesktopSkillOperationResult> {
  validateSkillId(skillId);
  const value = await invokeSkillCommand(command, { skillId });
  if (!isRecord(value)
    || !hasExactKeys(value, ['status', 'operationId'])
    || (value.status !== 'completed' && value.status !== 'cancelled')
    || typeof value.operationId !== 'string'
    || !/^[0-9a-f]{32}$/.test(value.operationId)) {
    throw new DesktopSkillError('invalid_agent_response');
  }
  return { status: value.status, operationId: value.operationId };
}

async function invokeSkillCommand(
  command: Extract<DesktopCommand, `desktop.skills_${string}`>,
  payload: Record<string, unknown>,
): Promise<unknown> {
  const bridge = getDesktopBridge();
  if (!bridge) throw new DesktopSkillError('desktop_required');
  try {
    return await bridge.invoke(command, payload);
  } catch (error) {
    throw nativeSkillError(error);
  }
}

function validateSkillId(skillId: string): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillId) || skillId.length > 64) {
    throw new DesktopSkillError('invalid_request');
  }
}

function nativeSkillError(error: unknown): DesktopSkillError {
  if (isRecord(error)) {
    const candidates = [error.message, error.detail];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && stableSkillErrors.has(candidate as DesktopSkillErrorCode)) {
        return new DesktopSkillError(candidate as DesktopSkillErrorCode);
      }
    }
  }
  if (error instanceof Error && stableSkillErrors.has(error.message as DesktopSkillErrorCode)) {
    return new DesktopSkillError(error.message as DesktopSkillErrorCode);
  }
  return new DesktopSkillError('agent_unavailable');
}

const stableSkillErrors = new Set<DesktopSkillErrorCode>([
  'invalid_request',
  'catalog_unavailable',
  'catalog_replayed',
  'unknown_skill',
  'invalid_signature',
  'hash_mismatch',
  'invalid_package',
  'incompatible_runtime',
  'missing_dependency',
  'permission_denied',
  'disk_full',
  'operation_busy',
  'cancelled',
  'recovery_required',
  'agent_unavailable',
  'invalid_agent_response',
]);

function skillErrorMessage(code: DesktopSkillErrorCode): string {
  const messages: Record<DesktopSkillErrorCode, string> = {
    desktop_required: 'Use Keco Desktop to manage local Skills.',
    invalid_request: 'The Skill request is invalid.',
    catalog_unavailable: 'The official Skills catalog is not available yet.',
    catalog_replayed: 'The official Skills catalog is older than the trusted catalog.',
    unknown_skill: 'This Skill is not available.',
    invalid_signature: 'The Skill signature could not be verified.',
    hash_mismatch: 'The downloaded Skill did not match its signed catalog entry.',
    invalid_package: 'The Skill package is invalid.',
    incompatible_runtime: 'This Skill requires a newer Agent runtime.',
    missing_dependency: 'A required MCP connection is missing.',
    permission_denied: 'The Skill operation was not approved.',
    disk_full: 'There is not enough disk space to complete this operation.',
    operation_busy: 'Another Skill operation is already running.',
    cancelled: 'The Skill operation was cancelled.',
    recovery_required: 'The Agent must recover an interrupted Skill operation.',
    agent_unavailable: 'The local Agent is unavailable.',
    invalid_agent_response: 'Keco Desktop returned an invalid Skill response.',
  };
  return messages[code];
}

export function hasDesktopCapability(
  state: DesktopRuntimeState,
  capability: DesktopCapability,
): boolean {
  return state.kind === 'desktop' && state.capabilities.includes(capability);
}

export function isDesktopRuntime(): boolean {
  return getDesktopBridge() !== undefined;
}

export function isInAppUrl(value: string): boolean {
  if (value.startsWith('#') || (value.startsWith('/') && !value.startsWith('//'))) return true;
  try {
    const url = new URL(value, PRODUCTION_APP_ORIGIN);
    if (url.origin === PRODUCTION_APP_ORIGIN) return true;
    return typeof window !== 'undefined' && url.origin === window.location.origin;
  } catch {
    return false;
  }
}

export async function openExternalUrl(
  url: string,
  purpose: ExternalPurpose,
  webTarget: WebTarget,
): Promise<OpenResult> {
  const bridge = getDesktopBridge();
  if (bridge) {
    try {
      const result = await bridge.invoke<OpenResult>('desktop.open_external_url', { url, purpose });
      if (result?.status !== 'opened' && result?.status !== 'cancelled') {
        throw new Error('Invalid native response');
      }
      return result;
    } catch {
      throw new Error('Unable to open this link from Keco Studio. Please try again.');
    }
  }

  if (webTarget === 'new-tab') {
    window.open(url, '_blank', 'noopener,noreferrer');
  } else {
    window.location.assign(url);
  }
  return { status: 'opened' };
}

export async function saveBlob(
  blob: Blob,
  suggestedName: string,
  mimeType?: string,
): Promise<SaveResult> {
  const bridge = getDesktopBridge();
  const safeName = sanitizeSuggestedName(suggestedName);
  if (!bridge) return saveBlobInBrowser(blob, safeName);
  if (blob.size > MAX_DESKTOP_FILE_BYTES) {
    throw new Error('This file is larger than the 64 MiB desktop download limit.');
  }

  let transferId: string | undefined;
  try {
    const begun = await bridge.invoke<BeginResult>('desktop.save_file_begin', {
      suggestedName: safeName,
      mimeType: mimeType || blob.type || 'application/octet-stream',
      totalBytes: blob.size,
    });
    if (begun.status === 'cancelled') return { status: 'cancelled' };
    if (begun.status !== 'ready' || !begun.transferId) throw new Error('Invalid native response');
    transferId = begun.transferId;

    for (let offset = 0; offset < blob.size; offset += DESKTOP_CHUNK_BYTES) {
      const bytes = new Uint8Array(
        await blob.slice(offset, offset + DESKTOP_CHUNK_BYTES).arrayBuffer(),
      );
      await bridge.invoke('desktop.save_file_chunk', {
        transferId,
        offset,
        data: bytesToBase64(bytes),
      });
    }

    const finished = await bridge.invoke<SaveResult>('desktop.save_file_finish', { transferId });
    if (finished?.status !== 'saved') throw new Error('Invalid native response');
    return finished;
  } catch {
    if (transferId) {
      await bridge.invoke('desktop.save_file_cancel', { transferId }).catch(() => undefined);
    }
    throw new Error('Unable to save the file. Please try again.');
  }
}

export async function saveUrl(
  url: string,
  suggestedName: string,
  mimeType?: string,
): Promise<SaveResult> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: 'include' });
  } catch {
    throw new Error('Unable to download the file. Please check your connection and try again.');
  }
  if (!response.ok) throw new Error(`Unable to download the file (${response.status}).`);
  const blob = await response.blob();
  return saveBlob(blob, suggestedName, mimeType || blob.type);
}

function parseDesktopRuntimeInfo(value: unknown): DesktopRuntimeState {
  if (!isRecord(value)) throw new DesktopRuntimeContractError();
  const keys = Object.keys(value).sort();
  const expectedKeys = ['arch', 'capabilities', 'platform', 'productVersion', 'protocolVersion'];
  if (keys.length !== expectedKeys.length || keys.some((key, index) => key !== expectedKeys[index])) {
    throw new DesktopRuntimeContractError();
  }
  if (typeof value.productVersion !== 'string' || !PRODUCT_VERSION_PATTERN.test(value.productVersion)) {
    throw new DesktopRuntimeContractError();
  }
  if (
    !Number.isInteger(value.protocolVersion)
    || (value.protocolVersion as number) < desktopRequirements.minimumProtocolVersion
  ) {
    throw new DesktopRuntimeContractError();
  }
  if (value.platform !== 'windows' && value.platform !== 'macos') {
    throw new DesktopRuntimeContractError();
  }
  if (value.arch !== 'x64' && value.arch !== 'arm64') {
    throw new DesktopRuntimeContractError();
  }
  if (
    !Array.isArray(value.capabilities)
    || value.capabilities.some((capability) => (
      typeof capability !== 'string' || !knownCapabilities.has(capability as DesktopCapability)
    ))
    || new Set(value.capabilities).size !== value.capabilities.length
  ) {
    throw new DesktopRuntimeContractError();
  }

  return {
    kind: 'desktop',
    productVersion: value.productVersion,
    protocolVersion: value.protocolVersion as number,
    platform: value.platform,
    arch: value.arch,
    capabilities: value.capabilities as DesktopCapability[],
  };
}

function parseDesktopAgentStatus(value: unknown): DesktopAgentStatus {
  if (!isRecord(value)) throw new DesktopAgentStatusContractError();

  if (value.status === 'connected') {
    if (!hasExactKeys(value, ['status', 'skillsRuntime', 'skills'])
      || value.skillsRuntime !== 'available'
      || !Array.isArray(value.skills)) {
      throw new DesktopAgentStatusContractError();
    }

    const ids = new Set<string>();
    const skills = value.skills.map((skill) => {
      if (!isRecord(skill)
        || !hasExactKeys(skill, ['id', 'activeVersion', 'enabled', 'status'])
        || !isBoundedNonEmptyString(skill.id)
        || !isBoundedNonEmptyString(skill.activeVersion)
        || typeof skill.enabled !== 'boolean'
        || !isBoundedNonEmptyString(skill.status)
        || ids.has(skill.id)) {
        throw new DesktopAgentStatusContractError();
      }
      ids.add(skill.id);
      return {
        id: skill.id,
        activeVersion: skill.activeVersion,
        enabled: skill.enabled,
        status: skill.status,
      };
    });

    return { kind: 'connected', skillsRuntime: 'available', skills };
  }

  if (value.status === 'unavailable'
    && hasExactKeys(value, ['status', 'skillsRuntime', 'reason'])
    && value.skillsRuntime === 'unavailable'
    && (value.reason === 'agent_unavailable' || value.reason === 'invalid_agent_response')) {
    return {
      kind: 'unavailable',
      skillsRuntime: 'unavailable',
      reason: value.reason,
    };
  }

  throw new DesktopAgentStatusContractError();
}

function parseDesktopMcpStatus(value: unknown): DesktopMcpStatus {
  if (!isRecord(value) || typeof value.status !== 'string') {
    throw new DesktopMcpStatusContractError();
  }
  if (value.status === 'disconnected' || value.status === 'connecting') {
    if (!hasExactKeys(value, ['status'])) throw new DesktopMcpStatusContractError();
    return { status: value.status };
  }
  if (value.status === 'connected') {
    if (!hasExactKeys(value, ['status', 'toolCount'])
      || !Number.isInteger(value.toolCount)
      || (value.toolCount as number) < 0
      || (value.toolCount as number) > 1000) {
      throw new DesktopMcpStatusContractError();
    }
    return { status: 'connected', toolCount: value.toolCount as number };
  }
  if (value.status === 'error') {
    if (!hasExactKeys(value, ['status', 'reason']) || !isDesktopMcpErrorReason(value.reason)) {
      throw new DesktopMcpStatusContractError();
    }
    return { status: 'error', reason: value.reason };
  }
  throw new DesktopMcpStatusContractError();
}

function isDesktopMcpErrorReason(value: unknown): value is DesktopMcpErrorReason {
  return value === 'login_required'
    || value === 'network_unavailable'
    || value === 'service_unavailable'
    || value === 'invalid_server_response';
}

function hasExactKeys(value: Record<string, unknown>, expectedKeys: string[]): boolean {
  const actualKeys = Object.keys(value).sort();
  const sortedExpected = [...expectedKeys].sort();
  return actualKeys.length === sortedExpected.length
    && actualKeys.every((key, index) => key === sortedExpected[index]);
}

function isBoundedNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isUnknownCommandError(error: unknown): boolean {
  return isRecord(error) && error.code === 'unknown_command';
}

function saveBlobInBrowser(blob: Blob, suggestedName: string): SaveResult {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = suggestedName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
  return { status: 'saved' };
}

function sanitizeSuggestedName(value: string): string {
  const sanitized = value
    .replace(/[\\/\u0000-\u001f\u007f]/g, '_')
    .trim()
    .slice(0, 255);
  return sanitized || 'download';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const blockSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += blockSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + blockSize));
  }
  return btoa(binary);
}
