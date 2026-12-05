import { UsageError } from "./errors.ts";

export type FlagValue = string | boolean | string[];

export interface OptionSpec {
  name: string;
  alias?: string;
  type: "string" | "boolean" | "string[]";
  description: string;
  placeholder?: string;
  default?: string | boolean;
}

export class Args {
  readonly positionals: string[];
  readonly rest: string[];
  readonly #flags: Map<string, FlagValue>;
  readonly #seen: Set<string>;

  constructor(
    positionals: string[],
    flags: Map<string, FlagValue>,
    rest: string[] = [],
    seen: Set<string> = new Set(),
  ) {
    this.positionals = positionals;
    this.rest = rest;
    this.#flags = flags;
    this.#seen = seen;
  }

  wasGiven(name: string): boolean {
    return this.#seen.has(name);
  }

  string(name: string): string | undefined {
    const value = this.#flags.get(name);
    return typeof value === "string" ? value : undefined;
  }

  requireString(name: string, hint?: string): string {
    const value = this.string(name);
    if (value === undefined || value === "") {
      throw new UsageError(`Missing required option --${name}.`, hint);
    }
    return value;
  }

  boolean(name: string): boolean {
    const value = this.#flags.get(name);
    return value === true;
  }

  list(name: string): string[] {
    const value = this.#flags.get(name);
    return Array.isArray(value) ? value : [];
  }

  positionalAt(index: number): string | undefined {
    return this.positionals[index];
  }

  requirePositional(index: number, label: string, hint?: string): string {
    const value = this.positionals[index];
    if (value === undefined || value === "") {
      throw new UsageError(`Missing required argument <${label}>.`, hint);
    }
    return value;
  }
}

export function parseArgs(argv: string[], specs: OptionSpec[]): Args {
  const byName = new Map<string, OptionSpec>();
  const byAlias = new Map<string, OptionSpec>();
  for (const spec of specs) {
    byName.set(spec.name, spec);
    if (spec.alias) byAlias.set(spec.alias, spec);
  }

  const flags = new Map<string, FlagValue>();
  const seen = new Set<string>();
  const positionals: string[] = [];
  const rest: string[] = [];

  for (const spec of specs) {
    if (spec.type === "string[]") flags.set(spec.name, []);
    else if (spec.default !== undefined) flags.set(spec.name, spec.default);
  }

  const setValue = (spec: OptionSpec, value: string) => {
    if (spec.type === "string[]") {
      (flags.get(spec.name) as string[]).push(value);
    } else {
      flags.set(spec.name, value);
    }
    seen.add(spec.name);
  };

  let index = 0;
  let passthrough = false;
  while (index < argv.length) {
    const arg = argv[index];
    if (passthrough) {
      rest.push(arg);
      index++;
      continue;
    }
    if (arg === "--") {
      passthrough = true;
      index++;
      continue;
    }
    if (arg.startsWith("--")) {
      let name = arg.slice(2);
      let inline: string | undefined;
      const equals = name.indexOf("=");
      if (equals !== -1) {
        inline = name.slice(equals + 1);
        name = name.slice(0, equals);
      }
      let spec = byName.get(name);
      let negated = false;
      if (!spec && name.startsWith("no-")) {
        const candidate = byName.get(name.slice(3));
        if (candidate && candidate.type === "boolean") {
          spec = candidate;
          negated = true;
        }
      }
      if (!spec) throw new UsageError(`Unknown option --${name}.`);
      if (spec.type === "boolean") {
        if (inline !== undefined && inline !== "true" && inline !== "false") {
          throw new UsageError(
            `Option --${spec.name} accepts only true or false.`,
          );
        }
        flags.set(
          spec.name,
          negated ? false : inline === undefined ? true : inline === "true",
        );
        seen.add(spec.name);
        index++;
        continue;
      }
      if (negated) {
        throw new UsageError(
          `--no-${spec.name} is only valid for boolean options.`,
        );
      }
      const value = inline ?? argv[++index];
      if (value === undefined) {
        throw new UsageError(`Option --${spec.name} requires a value.`);
      }
      setValue(spec, value);
      index++;
      continue;
    }
    if (arg.length > 1 && arg.startsWith("-") && arg !== "-") {
      const alias = arg[1];
      const spec = byAlias.get(alias);
      if (!spec) throw new UsageError(`Unknown option -${alias}.`);
      if (spec.type === "boolean") {
        flags.set(spec.name, true);
        seen.add(spec.name);
        index++;
        continue;
      }
      const inline = arg.length > 2 ? arg.slice(2) : undefined;
      const value = inline ?? argv[++index];
      if (value === undefined) {
        throw new UsageError(`Option -${alias} requires a value.`);
      }
      setValue(spec, value);
      index++;
      continue;
    }
    positionals.push(arg);
    index++;
  }

  return new Args(positionals, flags, rest, seen);
}
