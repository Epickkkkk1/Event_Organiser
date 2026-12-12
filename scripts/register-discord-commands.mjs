import fs from 'node:fs';
import path from 'node:path';

function loadDotEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnvLocal();

const args = process.argv.slice(2);
const isGlobal = args.includes('--global');
const guildFlagIdx = args.indexOf('--guild');
const explicitGuildId =
  guildFlagIdx !== -1 && args[guildFlagIdx + 1] ? args[guildFlagIdx + 1].trim() : '';

const clientId = process.env.DISCORD_CLIENT_ID?.trim();
const botToken = process.env.DISCORD_BOT_TOKEN?.trim();
const allowedFirst = (process.env.DISCORD_ALLOWED_GUILD_IDS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)[0];
const guildId = isGlobal
  ? ''
  : explicitGuildId || process.env.DISCORD_GUILD_ID?.trim() || allowedFirst || '';

if (!clientId || !botToken) {
  console.error(
    'Missing DISCORD_CLIENT_ID or DISCORD_BOT_TOKEN. Set them in .env.local or your environment.'
  );
  process.exit(1);
}

const commands = [
  {
    name: 'syncslot',
    description: 'Open SyncSlot or view active server polling and confirmed events',
    type: 1,
    options: [
      {
        type: 1,
        name: 'open',
        description: 'Open SyncSlot dashboard and active server events',
        options: [
          {
            type: 5,
            name: 'share',
            description: 'Post publicly in this channel instead of only visible to you',
            required: false,
          },
        ],
      },
      {
        type: 1,
        name: 'events',
        description: 'List active polling and upcoming confirmed events in this server',
        options: [
          {
            type: 5,
            name: 'share',
            description: 'Post publicly in this channel instead of only visible to you',
            required: false,
          },
        ],
      },
    ],
  },
];

const endpoint = guildId
  ? `https://discord.com/api/v10/applications/${encodeURIComponent(clientId)}/guilds/${encodeURIComponent(guildId)}/commands`
  : `https://discord.com/api/v10/applications/${encodeURIComponent(clientId)}/commands`;

const scopeLabel = guildId ? `guild ${guildId}` : 'global (may take up to 1 hour to propagate)';
console.log(`Registering /syncslot command to ${scopeLabel}...`);

const res = await fetch(endpoint, {
  method: 'PUT',
  headers: {
    Authorization: `Bot ${botToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(commands),
});

const text = await res.text();
if (!res.ok) {
  console.error(`Failed (${res.status}):`, text);
  process.exit(1);
}

console.log('Successfully registered commands:', text);
