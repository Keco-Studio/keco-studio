import { execFile } from 'node:child_process';

export type CommandOptions = Readonly<{
  env?: Readonly<Record<string, string | undefined>>;
  stdin?: string;
}>;

export type CommandResult = Readonly<{
  stdout: string;
  stderr: string;
  exitCode: number;
}>;

export interface CommandRunner {
  run(command: string, args: string[], options?: CommandOptions): Promise<CommandResult>;
}

function redact(value: string, options?: CommandOptions): string {
  let redacted = value
    .replace(/Authorization:\s*(?:Bearer|token)\s+[^\s]+/gi, 'Authorization: [REDACTED]')
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]')
    .replace(/\bgh(?:p|o|u|s|r)_[A-Za-z0-9_]+\b/g, '[REDACTED]');

  for (const [name, secret] of Object.entries({ ...process.env, ...options?.env })) {
    if (!secret || !/(?:TOKEN|AUTHORIZATION|PRIVATE_KEY|SECRET)/i.test(name)) continue;
    redacted = redacted.split(secret).join('[REDACTED]');
  }
  return redacted;
}

export class ExecFileCommandRunner implements CommandRunner {
  async run(command: string, args: string[], options?: CommandOptions): Promise<CommandResult> {
    return new Promise((resolve, reject) => {
      const child = execFile(
        command,
        args,
        {
          env: { ...process.env, ...options?.env },
          maxBuffer: 10 * 1024 * 1024,
          encoding: 'utf8',
        },
        (error, stdout, stderr) => {
          if (error) {
            const exitCode = typeof error.code === 'number' ? error.code : 1;
            reject(new Error(redact(`Command failed with exit code ${exitCode}: ${command}\n${stderr || stdout}`, options)));
            return;
          }
          resolve({ stdout, stderr, exitCode: 0 });
        },
      );

      if (options?.stdin !== undefined) child.stdin?.end(options.stdin);
    });
  }
}
