export const PRESET_COLORS = [
  '#3b82f6', // Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#f43f5e', // Rose
  '#8b5cf6', // Violet
  '#22d3ee', // Bright Cyan
  '#a3e635', // Lime
  '#e879f9', // Fuchsia
  '#c07a48', // Warm Copper
  '#94a3b8', // Cool Silver
  '#ef4444', // Red
  '#f97316', // Orange
  '#eab308', // Yellow
  '#14b8a6', // Teal
  '#6366f1', // Indigo
  '#ec4899', // Pink
] as const;

export function isValidHexColor(val: string | null | undefined): boolean {
  return typeof val === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(val.trim());
}

export function normalizeHexColor(val: string): string {
  const trimmed = (val || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return '#3b82f6';
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    const color = light - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`.toLowerCase();
}

export function pickNextUnusedColor(usedColors: string[]): string {
  const normalized = new Set(usedColors.filter(isValidHexColor).map(normalizeHexColor));
  for (const color of PRESET_COLORS) {
    if (!normalized.has(color.toLowerCase())) {
      return color;
    }
  }
  return PRESET_COLORS[usedColors.length % PRESET_COLORS.length];
}

function stableHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Pick a guaranteed unique preset color (falling back to distinct HSL-spaced hex values
 * if all presets are occupied), tie-broken deterministically by userId.
 */
export function pickUniqueAccountColor(userId: string, takenColors: Iterable<string>): string {
  const taken = new Set<string>();
  for (const raw of takenColors) {
    if (isValidHexColor(raw)) {
      taken.add(normalizeHexColor(raw));
    }
  }

  const unusedPresets = PRESET_COLORS.filter((c) => !taken.has(c.toLowerCase()));
  if (unusedPresets.length > 0) {
    return unusedPresets[stableHash(userId) % unusedPresets.length];
  }

  const baseHue = stableHash(userId) % 360;
  const lightnessSteps = [54, 44, 62];
  for (let step = 0; step < 720; step++) {
    const hue = (baseHue + step * 137.508) % 360;
    const lightness = lightnessSteps[step % lightnessSteps.length];
    const candidate = hslToHex(hue, 72, lightness);
    if (!taken.has(candidate)) {
      return candidate;
    }
  }

  return PRESET_COLORS[stableHash(userId) % PRESET_COLORS.length];
}

/**
 * Pick an unused preset color among shared-server peers,
 * tie-broken deterministically by userId.
 */
export function assignInitialAccountColor(userId: string, peerColors: string[]): string {
  return pickUniqueAccountColor(userId, peerColors);
}
