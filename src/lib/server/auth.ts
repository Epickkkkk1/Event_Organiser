import crypto from 'node:crypto';

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function generateToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function verifyHostToken(hostTokenHash: string, rawToken: string | null | undefined): boolean {
  if (!rawToken || !hostTokenHash) return false;
  return sha256(rawToken) === hostTokenHash;
}

export function parseTokenHashes(editTokensJson: string): string[] {
  try {
    const parsed = JSON.parse(editTokensJson);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function verifyParticipantToken(editTokensJson: string, rawToken: string | null | undefined): boolean {
  if (!rawToken) return false;
  const target = sha256(rawToken);
  return parseTokenHashes(editTokensJson).includes(target);
}
