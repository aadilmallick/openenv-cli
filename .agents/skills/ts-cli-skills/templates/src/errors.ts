/** Stable process exit codes. Commands and docs must use this table, never ad-hoc numbers. */
export const ExitCode = {
  Ok: 0,
  Usage: 1,
  Config: 2,
  NotFound: 3,
  State: 4,
  IO: 5,
} as const;

export type ExitCodeValue = (typeof ExitCode)[keyof typeof ExitCode];

/**
 * Every expected failure is a CliError: the top-level renderer prints the message plus an optional
 * hint and returns `exitCode`. Anything else is a bug and becomes exit 5.
 */
export class CliError extends Error {
  readonly exitCode: ExitCodeValue;
  hint?: string;

  constructor(
    message: string,
    exitCode: ExitCodeValue = ExitCode.Usage,
    hint?: string,
  ) {
    super(message);
    this.name = new.target.name;
    this.exitCode = exitCode;
    if (hint) this.hint = hint;
  }
}

export class UsageError extends CliError {
  constructor(message: string, hint?: string) {
    super(message, ExitCode.Usage, hint);
  }
}

export class ConfigError extends CliError {
  constructor(
    message: string,
    exitCode: ExitCodeValue = ExitCode.Config,
    hint?: string,
  ) {
    super(message, exitCode, hint);
  }
}

export class NotFoundError extends CliError {
  constructor(message: string, hint?: string) {
    super(message, ExitCode.NotFound, hint);
  }
}

export class StateError extends CliError {
  constructor(message: string, hint?: string) {
    super(message, ExitCode.State, hint);
  }
}

export class IOError extends CliError {
  constructor(message: string, hint?: string) {
    super(message, ExitCode.IO, hint);
  }
}
