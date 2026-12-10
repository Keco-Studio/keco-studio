import { generateKeyPairSync } from 'node:crypto';

import type { CommandOptions, CommandResult, CommandRunner } from '../../../scripts/product-release/commandRunner';
import { AppAuthenticatedCommandRunner, GitHubAppTokenProvider } from '../../../scripts/product-release/appToken';

class RecordingRunner implements CommandRunner {
  readonly calls: Array<{ command: string; args: string[]; options?: CommandOptions }> = [];

  async run(command: string, args: string[], options?: CommandOptions): Promise<CommandResult> {
    this.calls.push({ command, args, options });
    return { stdout: '', stderr: '', exitCode: 0 };
  }
}

test('renews an expiring GitHub App token between gh commands while leaving git unauthenticated', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  let now = Date.parse('2026-12-08T00:00:00.000Z');
  const responses = [
    new Response(JSON.stringify({ id: 42, account: { login: 'Keco-Studio' } }), { status: 200 }),
    new Response(JSON.stringify({ token: 'ghs_first', expires_at: '2026-12-08T01:00:00.000Z' }), { status: 201 }),
    new Response(JSON.stringify({ id: 42, account: { login: 'Keco-Studio' } }), { status: 200 }),
    new Response(JSON.stringify({ token: 'ghs_second', expires_at: '2026-12-08T02:00:00.000Z' }), { status: 201 }),
  ];
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const provider = new GitHubAppTokenProvider({
    appId: '1234',
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    owner: 'Keco-Studio',
    repositories: ['keco-studio', 'keco-desktop'],
    now: () => now,
    fetch: async (url, init) => {
      requests.push({ url: String(url), init });
      const response = responses.shift();
      if (!response) throw new Error('Unexpected token request');
      return response;
    },
  });
  const base = new RecordingRunner();
  const runner = new AppAuthenticatedCommandRunner(base, provider);

  await runner.run('gh', ['api', 'repos/Keco-Studio/keco-studio']);
  await runner.run('git', ['status']);
  now = Date.parse('2026-12-08T00:56:00.000Z');
  await runner.run('gh', ['api', 'repos/Keco-Studio/keco-desktop']);

  expect(requests).toHaveLength(4);
  expect(requests[0].url).toBe('https://api.github.com/orgs/Keco-Studio/installation');
  expect(JSON.parse(String(requests[1].init?.body))).toEqual({
    repositories: ['keco-studio', 'keco-desktop'],
    permissions: { actions: 'write', contents: 'write' },
  });
  expect(requests[1].init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
  expect(base.calls.map(call => call.options?.env?.GH_TOKEN)).toEqual(['ghs_first', undefined, 'ghs_second']);
});
