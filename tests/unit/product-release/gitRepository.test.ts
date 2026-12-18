import type { CommandOptions, CommandResult, CommandRunner } from '../../../scripts/product-release/commandRunner';
import { GitReleaseRepository } from '../../../scripts/product-release/gitRepository';

const commit = '1111111111111111111111111111111111111111';

test('refreshes main and verifies a Studio release commit is reachable from origin/main', async () => {
  const calls: string[][] = [];
  const runner: CommandRunner = {
    async run(_command: string, args: string[], _options?: CommandOptions): Promise<CommandResult> {
      calls.push(args);
      return { stdout: '', stderr: '', exitCode: 0 };
    },
  };
  const repository = new GitReleaseRepository(runner);

  await repository.refreshMain();
  await repository.assertCommitOnMain(commit);

  expect(calls).toEqual([
    ['fetch', 'origin', 'main', '--prune'],
    ['merge-base', '--is-ancestor', commit, 'origin/main'],
  ]);
});

test('rejects a malformed Studio release commit before invoking git', async () => {
  const runner: CommandRunner = {
    async run(): Promise<CommandResult> {
      throw new Error('git should not run for an invalid commit');
    },
  };

  await expect(new GitReleaseRepository(runner).assertCommitOnMain('1234')).rejects.toThrow('full lowercase commit SHA');
});
