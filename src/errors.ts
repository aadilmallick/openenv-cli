/** Stable process exit codes so scripts and agents can branch on failures. */
export const ExitCode = {
  Ok: 0,
  Usage: 1,
  Config: 2,
  NotFound: 3,
  Vault: 4,
  IO: 5,
} as const;

export type ExitCodeValue = (typeof ExitCode)[keyof typeof ExitCode];

export class OpenEnvError extends Error {
  readonly exitCode: ExitCodeValue;

  constructor(message: string, exitCode: ExitCodeValue = ExitCode.Usage, hint?: string) {
    super(message);
    this.name = new.target.name;
    this.exitCode = exitCode;
    if (hint) this.hint = hint;
  }

  hint?: string;
}

export class UsageError extends OpenEnvError {
  constructor(message: string, hint?: string) {
    super(message, ExitCode.Usage, hint);
  }
}

export class ConfigError extends OpenEnvError {
  constructor(message: string, exitCode: ExitCodeValue = ExitCode.Config, hint?: string) {
    super(message, exitCode, hint);
  }
}

export class NotFoundError extends OpenEnvError {
  constructor(message: string, hint?: string) {
    super(message, ExitCode.NotFound, hint);
  }
}

export class VaultError extends OpenEnvError {
  constructor(message: string, hint?: string) {
    super(message, ExitCode.Vault, hint);
  }
}

export class IOError extends OpenEnvError {
  constructor(message: string, hint?: string) {
    super(message, ExitCode.IO, hint);
  }
}
