const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.]*$/;

export interface EnvEntry {
  key: string;
  value: string;
  /** Zero-based line where this entry starts. */
  line: number;
  /** Zero-based line where this entry ends (multi-line quoted values span lines). */
  endLine: number;
}

export function isValidKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

export function assertValidKey(key: string): void {
  if (!isValidKey(key)) {
    throw new Error(
      `Invalid environment variable name "${key}". Use letters, digits, underscores, and dots, starting with a letter or underscore.`,
    );
  }
}

/**
 * A dotenv file that keeps untouched lines (comments, ordering, spacing) intact.
 * Mutations splice only the affected lines, so hand-written files stay hand-written.
 */
export class DotenvDocument {
  #lines: string[];
  #entries: EnvEntry[];

  private constructor(lines: string[], entries: EnvEntry[]) {
    this.#lines = lines;
    this.#entries = entries;
  }

  static parse(text: string): DotenvDocument {
    const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
    const lines = normalized.length === 0 ? [] : normalized.split("\n");
    const entries: EnvEntry[] = [];
    let index = 0;
    while (index < lines.length) {
      const entry = parseEntry(lines, index);
      if (!entry) {
        index++;
        continue;
      }
      entries.push(entry);
      index = entry.endLine + 1;
    }
    return new DotenvDocument(lines, entries);
  }

  static fromRecord(record: Record<string, string>): DotenvDocument {
    const doc = DotenvDocument.parse("");
    for (const [key, value] of Object.entries(record)) {
      doc.set(key, value);
    }
    return doc;
  }

  get size(): number {
    return this.#entries.length;
  }

  entries(): EnvEntry[] {
    return this.#entries.map((entry) => ({ ...entry }));
  }

  keys(): string[] {
    return this.#entries.map((entry) => entry.key);
  }

  get(key: string): string | undefined {
    let found: string | undefined;
    for (const entry of this.#entries) {
      if (entry.key === key) found = entry.value;
    }
    return found;
  }

  has(key: string): boolean {
    return this.#entries.some((entry) => entry.key === key);
  }

  set(key: string, value: string): this {
    assertValidKey(key);
    const existing = this.#entries.filter((entry) => entry.key === key);
    const formatted = `${key}=${formatDotenvValue(value)}`;
    if (existing.length === 0) {
      const trailingBlank = this.#lines.length > 0 && this.#lines[this.#lines.length - 1] === "";
      if (trailingBlank) this.#lines.splice(this.#lines.length - 1, 0, formatted);
      else this.#lines.push(formatted);
    } else {
      const first = existing[0];
      const exported = /^\s*export\s+/.test(this.#lines[first.line]);
      for (let index = existing.length - 1; index >= 1; index--) {
        const duplicate = existing[index];
        this.#lines.splice(duplicate.line, duplicate.endLine - duplicate.line + 1);
      }
      this.#lines.splice(
        first.line,
        first.endLine - first.line + 1,
        `${exported ? "export " : ""}${formatted}`,
      );
    }
    this.#reparse();
    return this;
  }

  delete(key: string): boolean {
    const existing = this.#entries.filter((entry) => entry.key === key);
    if (existing.length === 0) return false;
    for (let index = existing.length - 1; index >= 0; index--) {
      const entry = existing[index];
      this.#lines.splice(entry.line, entry.endLine - entry.line + 1);
    }
    this.#reparse();
    return true;
  }

  toRecord(): Record<string, string> {
    const record: Record<string, string> = {};
    for (const entry of this.#entries) record[entry.key] = entry.value;
    return record;
  }

  toString(): string {
    const body = this.#lines.join("\n");
    if (body.length === 0) return "";
    return body.endsWith("\n") ? body : body + "\n";
  }

  clone(): DotenvDocument {
    return DotenvDocument.parse(this.toString());
  }

  #reparse(): void {
    const reparsed = DotenvDocument.parse(this.toString());
    this.#lines = reparsed.#lines;
    this.#entries = reparsed.#entries;
  }
}

export function formatDotenvValue(value: string): string {
  if (value === "") return '""';
  const needsQuotes = /[\s"'`#\\]/.test(value) || value.startsWith("#");
  if (!needsQuotes) return value;
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

function parseEntry(lines: string[], start: number): EnvEntry | null {
  const trimmed = lines[start].trim();
  if (trimmed === "" || trimmed.startsWith("#")) return null;
  const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*=(.*)$/.exec(trimmed);
  if (!match) return null;
  const key = match[1];
  const rest = match[2];
  if (rest.startsWith('"')) return parseDoubleQuoted(key, start, lines, rest);
  if (rest.startsWith("'")) return parseSingleQuoted(key, start, lines, rest);
  return { key, value: stripInlineComment(rest).trim(), line: start, endLine: start };
}

function parseDoubleQuoted(key: string, start: number, lines: string[], rest: string): EnvEntry {
  let buffer = rest.slice(1);
  let cursor = start;
  while (true) {
    const close = findUnescaped(buffer, '"');
    if (close !== -1) {
      return {
        key,
        value: unescapeDoubleQuoted(buffer.slice(0, close)),
        line: start,
        endLine: cursor,
      };
    }
    cursor++;
    if (cursor >= lines.length) {
      return {
        key,
        value: unescapeDoubleQuoted(buffer),
        line: start,
        endLine: lines.length - 1,
      };
    }
    buffer += "\n" + lines[cursor];
  }
}

function parseSingleQuoted(key: string, start: number, lines: string[], rest: string): EnvEntry {
  let buffer = rest.slice(1);
  let cursor = start;
  while (true) {
    const close = buffer.indexOf("'");
    if (close !== -1) {
      return { key, value: buffer.slice(0, close), line: start, endLine: cursor };
    }
    cursor++;
    if (cursor >= lines.length) {
      return { key, value: buffer, line: start, endLine: lines.length - 1 };
    }
    buffer += "\n" + lines[cursor];
  }
}

function findUnescaped(text: string, char: string): number {
  for (let index = 0; index < text.length; index++) {
    if (text[index] !== char) continue;
    let backslashes = 0;
    for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor--) backslashes++;
    if (backslashes % 2 === 0) return index;
  }
  return -1;
}

function unescapeDoubleQuoted(text: string): string {
  let output = "";
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char !== "\\" || index === text.length - 1) {
      output += char;
      continue;
    }
    const next = text[++index];
    switch (next) {
      case "n":
        output += "\n";
        break;
      case "r":
        output += "\r";
        break;
      case "t":
        output += "\t";
        break;
      case '"':
        output += '"';
        break;
      case "\\":
        output += "\\";
        break;
      case "$":
        output += "$";
        break;
      default:
        output += "\\" + next;
    }
  }
  return output;
}

function stripInlineComment(value: string): string {
  for (let index = 0; index < value.length; index++) {
    if (value[index] !== "#") continue;
    if (index === 0 || /\s/.test(value[index - 1])) return value.slice(0, index);
  }
  return value;
}
