export interface MaskOptions {
  character: string;
  keepStart: number;
  keepEnd: number;
  maxMasked?: number;
}

export const DEFAULT_MASK_OPTIONS: MaskOptions = {
  character: "•",
  keepStart: 3,
  keepEnd: 4,
  maxMasked: 12,
};

/**
 * Masks a secret while keeping just enough shape to recognize it.
 * Returns an empty string for empty values so "set but empty" stays distinguishable.
 */
export function maskValue(value: string, options: Partial<MaskOptions> = {}): string {
  const { character, keepStart, keepEnd, maxMasked } = { ...DEFAULT_MASK_OPTIONS, ...options };
  if (value === "") return "";
  const char = character.length > 0 ? character[0] : "•";
  if (value.length <= keepStart + keepEnd) {
    return char.repeat(Math.max(4, Math.min(value.length, maxMasked ?? 12)));
  }
  const hidden = Math.min(maxMasked ?? 12, value.length - keepStart - keepEnd);
  return value.slice(0, keepStart) + char.repeat(hidden) + value.slice(value.length - keepEnd);
}
