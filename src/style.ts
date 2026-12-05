export interface Style {
  bold(text: string): string;
  dim(text: string): string;
  red(text: string): string;
  green(text: string): string;
  yellow(text: string): string;
  cyan(text: string): string;
}

export function createStyle(enabled: boolean): Style {
  const wrap = (code: string) => (text: string) =>
    enabled ? `\u001b[${code}m${text}\u001b[0m` : text;
  return {
    bold: wrap("1"),
    dim: wrap("2"),
    red: wrap("31"),
    green: wrap("32"),
    yellow: wrap("33"),
    cyan: wrap("36"),
  };
}

export function shouldUseColor(requested: boolean | undefined): boolean {
  if (requested === false) return false;
  if (Deno.env.get("NO_COLOR") !== undefined) return false;
  if (Deno.env.get("FORCE_COLOR") !== undefined) return true;
  return Deno.stdout.isTerminal();
}
