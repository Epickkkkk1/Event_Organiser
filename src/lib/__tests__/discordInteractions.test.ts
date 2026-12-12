import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { POST as interactionsPost } from '@/app/api/discord/interactions/route';
import { verifyDiscordInteractionSignature } from '@/lib/server/discordInteractions';
import { getRepo } from '@/lib/server/eventService';

function makeSignedRequest(params: {
  body: unknown;
  privateKey: crypto.KeyObject;
  timestamp?: string;
}): Request {
  const rawBody = JSON.stringify(params.body);
  const timestamp = params.timestamp ?? '1700000000';
  const signatureHex = crypto
    .sign(null, Buffer.from(`${timestamp}${rawBody}`, 'utf8'), params.privateKey)
    .toString('hex');

  return new Request('http://localhost:3000/api/discord/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-signature-ed25519': signatureHex,
      'x-signature-timestamp': timestamp,
    },
    body: rawBody,
  });
}

describe('Discord Slash Commands Interactions Endpoint (/syncslot)', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncslot-interactions-'));
  const tempDb = path.join(tempDir, 'interactions.db');
  const origEnv = { ...process.env };
  const keypair = crypto.generateKeyPairSync('ed25519');
  const spkiDer = keypair.publicKey.export({ format: 'der', type: 'spki' }) as Buffer;
  const publicKeyHex = spkiDer.subarray(spkiDer.length - 32).toString('hex');

  beforeAll(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.EVENTS_DB_PATH = tempDb;
    process.env.DISCORD_PUBLIC_KEY = publicKeyHex;
    process.env.NEXT_PUBLIC_APP_URL = 'https://syncslot.test';
  });

  afterEach(() => {
    process.env = {
      ...origEnv,
      EVENTS_DB_PATH: tempDb,
      DISCORD_PUBLIC_KEY: publicKeyHex,
      NEXT_PUBLIC_APP_URL: 'https://syncslot.test',
    };
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
  });

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  it('verifies valid Ed25519 signatures and rejects tampered payloads', () => {
    const rawBody = '{"type":1}';
    const timestamp = '1700000123';
    const sigHex = crypto
      .sign(null, Buffer.from(`${timestamp}${rawBody}`, 'utf8'), keypair.privateKey)
      .toString('hex');

    expect(
      verifyDiscordInteractionSignature({
        publicKeyHex,
        signatureHex: sigHex,
        timestamp,
        rawBody,
      })
    ).toBe(true);

    expect(
      verifyDiscordInteractionSignature({
        publicKeyHex,
        signatureHex: sigHex,
        timestamp,
        rawBody: '{"type":2}',
      })
    ).toBe(false);

    expect(
      verifyDiscordInteractionSignature({
        publicKeyHex,
        signatureHex: sigHex,
        timestamp: '1700000999',
        rawBody,
      })
    ).toBe(false);

    expect(
      verifyDiscordInteractionSignature({
        publicKeyHex: 'not-hex',
        signatureHex: sigHex,
        timestamp,
        rawBody,
      })
    ).toBe(false);
  });

  it('rejects invalid signatures with 401 and replies { type: 1 } to signed PING', async () => {
    const badReq = new Request('http://localhost:3000/api/discord/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-signature-ed25519': '00'.repeat(64),
        'x-signature-timestamp': '1700000000',
      },
      body: JSON.stringify({ type: 1 }),
    });
    const badRes = await interactionsPost(badReq);
    expect(badRes.status).toBe(401);

    const pingReq = makeSignedRequest({
      body: { type: 1 },
      privateKey: keypair.privateKey,
    });
    const pingRes = await interactionsPost(pingReq);
    expect(pingRes.status).toBe(200);
    expect(await pingRes.json()).toEqual({ type: 1 });
  });

  it('serves /syncslot open (ephemeral) and /syncslot events (shared) with guild links', async () => {
    const repo = await getRepo();
    await repo.insertEventAndHost(
      {
        id: 'ev-slash-poll',
        host_token_hash: 'h1',
        host_participant_id: 'p-slash-1',
        host_user_id: 'u-slash-host',
        discord_guild_id: 'guild-slash-1',
        discord_guild_name: 'Slash Squad',
        restrict_to_guild: 1,
        discord_channel_id: null,
        discord_announcement_message_id: null,
        discord_scheduled_event_id: null,
        discord_event_url: null,
        title: 'Friday Board Games',
        mode: 'timeSlot',
        status: 'polling',
        search_start: '2026-12-18',
        search_end: '2026-12-20',
        day_start_min: 1080,
        day_end_min: 1320,
        duration_mode: 'fixed',
        duration_value: 4,
        location: 'Discord VC',
        description: '',
        deadline: null,
        view_mode_override: null,
        confirmed_json: null,
        created_at: 1000,
        updated_at: 2000,
      },
      {
        id: 'p-slash-1',
        event_id: 'ev-slash-poll',
        name: 'Host',
        color: '#3b82f6',
        status: 'responded',
        required_by_host: 1,
        pin_hash: null,
        edit_tokens_json: '[]',
        manual_busy_json: '[]',
        discord_user_id: 'u-slash-host',
        avatar_url: null,
        created_at: 1000,
      }
    );

    const openReq = makeSignedRequest({
      body: {
        type: 2,
        guild_id: 'guild-slash-1',
        data: {
          name: 'syncslot',
          options: [{ type: 1, name: 'open', options: [] }],
        },
      },
      privateKey: keypair.privateKey,
    });
    const openRes = await interactionsPost(openReq);
    expect(openRes.status).toBe(200);
    const openJson = await openRes.json();
    expect(openJson.type).toBe(4);
    expect(openJson.data.flags).toBe(64);
    expect(openJson.data.embeds[0].fields[0].name).toBe('Polling Events');
    expect(openJson.data.embeds[0].fields[0].value).toContain('Friday Board Games');
    expect(openJson.data.embeds[0].fields[0].value).toContain('https://syncslot.test/e/ev-slash-poll');
    expect(openJson.data.components[0].components.map((c: { url: string }) => c.url)).toEqual([
      'https://syncslot.test/',
      'https://syncslot.test/new',
      'https://syncslot.test/account',
    ]);
    expect(openJson.data.components[1].components[0]).toMatchObject({
      type: 2,
      style: 5,
      label: 'Friday Board Games',
      url: 'https://syncslot.test/e/ev-slash-poll',
    });

    // share: true omits ephemeral flag 64
    const sharedReq = makeSignedRequest({
      body: {
        type: 2,
        guild_id: 'guild-slash-1',
        data: {
          name: 'syncslot',
          options: [
            {
              type: 1,
              name: 'events',
              options: [{ type: 5, name: 'share', value: true }],
            },
          ],
        },
      },
      privateKey: keypair.privateKey,
    });
    const sharedRes = await interactionsPost(sharedReq);
    expect(sharedRes.status).toBe(200);
    const sharedJson = await sharedRes.json();
    expect(sharedJson.data.flags).toBeUndefined();
    expect(sharedJson.data.embeds[0].title).toBe('SyncSlot Server Events');
  });
});
