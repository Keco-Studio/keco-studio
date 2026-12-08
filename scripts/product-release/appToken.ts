import { createSign } from 'node:crypto';

import type { CommandOptions, CommandResult, CommandRunner } from './commandRunner';

type TokenProviderOptions = Readonly<{
  appId: string;
  privateKey: string;
  owner: string;
  repositories: readonly string[];
  fetch?: typeof fetch;
  now?: () => number;
  maskSecret?: (secret: string) => void;
}>;

type CachedToken = Readonly<{ value: string; expiresAt: number }>;

function encode(value: string): string {
  return Buffer.from(value).toString('base64url');
}

function createAppJwt(appId: string, privateKey: string, now: number): string {
  const issuedAt = Math.floor(now / 1000) - 60;
  const header = encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = encode(JSON.stringify({ iat: issuedAt, exp: issuedAt + 600, iss: appId }));
  const unsigned = `${header}.${payload}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(privateKey, 'base64url');
  return `${unsigned}.${signature}`;
}

async function readJson(response: Response, label: string): Promise<unknown> {
  if (!response.ok) throw new Error(`${label} failed with HTTP ${response.status}: ${await response.text()}`);
  return response.json();
}

export class GitHubAppTokenProvider {
  private readonly request: typeof fetch;
  private readonly now: () => number;
  private readonly maskSecret: (secret: string) => void;
  private cached: CachedToken | null = null;

  constructor(private readonly options: TokenProviderOptions) {
    if (!options.appId || !options.privateKey || !options.owner || options.repositories.length === 0) {
      throw new Error('GitHub App ID, private key, owner, and repositories are required');
    }
    this.request = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.maskSecret = options.maskSecret ?? (secret => process.stdout.write(`::add-mask::${secret}\n`));
  }

  async getToken(): Promise<string> {
    const now = this.now();
    if (this.cached && this.cached.expiresAt - now > 5 * 60_000) return this.cached.value;

    const jwt = createAppJwt(this.options.appId, this.options.privateKey, now);
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const installationsResponse = await this.request('https://api.github.com/app/installations?per_page=100', { headers });
    const installations = await readJson(installationsResponse, 'List GitHub App installations');
    if (!Array.isArray(installations)) throw new Error('GitHub App installations response must be an array');
    const installation = installations.find(value => {
      if (!value || typeof value !== 'object') return false;
      const account = (value as { account?: unknown }).account;
      return account && typeof account === 'object' && (account as { login?: unknown }).login === this.options.owner;
    }) as { id?: unknown } | undefined;
    if (!installation || typeof installation.id !== 'number') {
      throw new Error(`GitHub App is not installed for ${this.options.owner}`);
    }

    const tokenResponse = await this.request(
      `https://api.github.com/app/installations/${installation.id}/access_tokens`,
      { method: 'POST', headers, body: JSON.stringify({ repositories: [...this.options.repositories] }) },
    );
    const tokenData = await readJson(tokenResponse, 'Create GitHub App installation token');
    if (!tokenData || typeof tokenData !== 'object') throw new Error('GitHub App token response must be an object');
    const { token, expires_at: expiresAt } = tokenData as { token?: unknown; expires_at?: unknown };
    if (typeof token !== 'string' || typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt))) {
      throw new Error('GitHub App token response is missing token or expires_at');
    }
    this.maskSecret(token);
    this.cached = { value: token, expiresAt: Date.parse(expiresAt) };
    return token;
  }
}

export class AppAuthenticatedCommandRunner implements CommandRunner {
  constructor(private readonly runner: CommandRunner, private readonly tokenProvider: GitHubAppTokenProvider) {}

  async run(command: string, args: string[], options?: CommandOptions): Promise<CommandResult> {
    if (command !== 'gh') return this.runner.run(command, args, options);
    const token = await this.tokenProvider.getToken();
    return this.runner.run(command, args, { ...options, env: { ...options?.env, GH_TOKEN: token } });
  }
}
