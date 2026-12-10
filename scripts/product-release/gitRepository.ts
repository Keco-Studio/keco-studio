import type { CommandRunner } from './commandRunner';

const commitPattern = /^[0-9a-f]{40}$/;

export interface ReleaseGitRepository {
  refreshMain(): Promise<void>;
  resolveRef(ref: string): Promise<string>;
  readMainHead(): Promise<string>;
  findFirstControllerCommitAfter(commit: string): Promise<string>;
  listFirstParentCommitsAfter(commit: string): Promise<string[]>;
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

  async resolveRef(ref: string): Promise<string> {
    const result = await this.runner.run('git', ['rev-parse', `${ref}^{commit}`]);
    return parseCommit(result.stdout, ref);
  }

  async readMainHead(): Promise<string> {
    const result = await this.runner.run('git', ['rev-parse', 'origin/main']);
    return parseCommit(result.stdout, 'origin/main');
  }

  async findFirstControllerCommitAfter(commit: string): Promise<string> {
    const candidates = await this.listFirstParentCommitsAfter(commit);
    for (const candidate of candidates) {
      try {
        await this.runner.run('git', ['cat-file', '-e', `${candidate}:.github/workflows/product-release.yml`]);
        return candidate;
      } catch {
        // The controller did not exist at this first-parent commit yet.
      }
    }
    throw new Error('No controller-capable commit exists on the origin/main first-parent chain');
  }

  async listFirstParentCommitsAfter(commit: string): Promise<string[]> {
    parseCommit(commit, 'last published web commit');
    try {
      await this.runner.run('git', ['merge-base', '--is-ancestor', commit, 'origin/main']);
    } catch {
      throw new Error(`Published web commit ${commit} is not an ancestor of origin/main`);
    }
    const historyResult = await this.runner.run('git', ['rev-list', '--first-parent', 'origin/main']);
    const firstParentHistory = historyResult.stdout.split(/\r?\n/).filter(Boolean).map(value => parseCommit(value, 'main first-parent commit'));
    if (!firstParentHistory.includes(commit)) {
      throw new Error(`Published web commit ${commit} is not on the origin/main first-parent chain`);
    }
    const result = await this.runner.run('git', ['rev-list', '--first-parent', '--reverse', `${commit}..origin/main`]);
    return result.stdout.split(/\r?\n/).filter(Boolean).map(value => parseCommit(value, 'first-parent commit'));
  }
}
