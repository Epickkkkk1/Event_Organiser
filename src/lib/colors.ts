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

export function pickNextUnusedColor(usedColors: string[]): string {
  const normalized = new Set(usedColors.map((c) => c.toLowerCase()));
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
 * Pick the least-used preset color among shared-server peers,
 * tie-broken deterministically by userId.
 */
export function assignInitialAccountColor(userId: string, peerColors: string[]): string {
  const counts = new Map<string, number>();
  for (const preset of PRESET_COLORS) {
    counts.set(preset.toLowerCase(), 0);
  }
  for (const raw of peerColors) {
    const norm = normalizeHexColor(raw);
    if (counts.has(norm)) {
      counts.set(norm, (counts.get(norm) ?? 0) + 1);
    }
  }

  let minCount = Infinity;
  for (const c of counts.values()) {
    if (c < minCount) minCount = c;
  }

  const candidates = PRESET_COLORS.filter(
    (c) => (counts.get(c.toLowerCase()) ?? 0) === minCount
  );
  if (candidates.length === 0) return PRESET_COLORS[0];
  return candidates[stableHash(userId) % candidates.length];
}
