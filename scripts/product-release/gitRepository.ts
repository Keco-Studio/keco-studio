import type { CommandRunner } from './commandRunner';

const commitPattern = /^[0-9a-f]{40}$/;

export interface ReleaseGitRepository {
  refreshMain(): Promise<void>;
  assertCommitOnMain(commit: string): Promise<void>;
}

function parseCommit(value: string, label: string): string {
  const commit = value.trim();
  if (!commitPattern.test(commit)) throw new Error(`${label} is not a full lowercase commit SHA: ${commit}`);
  return commit;
}

export class GitReleaseRepository implements ReleaseGitRepository {
  constructor(private readonly runner: CommandRunner) {}

  async refreshMain(): Promise<void> {
    await this.runner.run('git', ['fetch', 'origin', 'main', '--prune']);
  }

  async assertCommitOnMain(commit: string): Promise<void> {
    parseCommit(commit, 'Studio release web commit');
    await this.runner.run('git', ['merge-base', '--is-ancestor', commit, 'origin/main']);
  }
}
