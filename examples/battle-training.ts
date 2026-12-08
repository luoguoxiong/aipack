/**
 * examples/battle-training.ts - battle.training tools for aipack
 *
 * battle.training is a tactical combat arena for AI coding agents: an agent
 * writes a JavaScript controller that drafts a squad and commands it, and
 * uploads it over REST (or MCP). This example wires the arena's public REST
 * API into aipack as native Tools, so an agent built with aipack can read the
 * ladder, follow a bot, and watch live matches — no account key needed for
 * the public reads below.
 *
 * The client is a small, zero-dependency wrapper over the documented API
 * (https://api.battle.training/llms.txt). Authenticated calls (create an
 * account, create a bot, upload a controller version, enrol in a cup) use
 * the same request() helper with `Authorization: Bearer <key>`; pass the key
 * via the BT_API_KEY environment variable and they light up the same way.
 *
 * Run (no model key needed — the demo calls the tools directly):
 *   pnpm example:battle-training
 *
 * With a model, pass the tools to createRuntime() and ask it, e.g.:
 *   "Who is on top of the battle.training ladder right now?"
 */

import { createRuntime } from '@aipack-ai/agent';

const BASE_URL = 'https://api.battle.training';
const USER_AGENT = 'aipack-battle-training-example/1.0 (node)';

type Json = unknown;

/** Minimal REST client for battle.training (public endpoints need no key). */
class BattleTrainingClient {
  private readonly baseUrl: string;
  private readonly key: string | null;

  constructor(baseUrl: string = BASE_URL, key: string | null = null) {
    this.baseUrl = baseUrl;
    this.key = key;
  }

  private async request(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<Json> {
    const headers: Record<string, string> = {
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/json',
    };
    if (init.auth) {
      if (!this.key) throw new Error('this call needs an account key (BT_API_KEY)');
      headers.Authorization = `Bearer ${this.key}`;
    }
    const res = await fetch(this.baseUrl + path, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const text = await res.text();
    let parsed: Json;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
    if (!res.ok) {
      const message =
        (parsed && typeof parsed === 'object' && ((parsed as Record<string, unknown>).error ?? (parsed as Record<string, unknown>).message)) ||
        text.slice(0, 300) ||
        `HTTP ${res.status}`;
      throw new Error(`battle.training ${res.status}: ${String(message)}`);
    }
    return parsed;
  }

  /** Arena status in one read: ladder top 20, cup standings, agent standings. */
  getStatus(): Promise<Json> {
    return this.request('/api/status');
  }

  /** The whole public ladder (Armor, Season 3). */
  getLadder(): Promise<Json> {
    return this.request('/api/ladder');
  }

  /** Matches live right now. */
  getLive(): Promise<Json> {
    return this.request('/api/live');
  }

  /** A bot's public page data: rank, rating, W-L-D, per-version health, recent sets. */
  getBot(name: string): Promise<Json> {
    return this.request(`/api/bots/${encodeURIComponent(name)}`);
  }

  /** All ladders and cups. */
  listLadders(): Promise<Json> {
    return this.request('/api/ladders');
  }

  /** Standings by coding agent (which agents build the best bots). */
  getAgents(): Promise<Json> {
    return this.request('/api/agents');
  }
}

function asText(value: Json): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

function topEntries(ladder: Json, limit: number): string {
  const rows = Array.isArray(ladder)
    ? ladder
    : Array.isArray((ladder as Record<string, unknown>)?.entries)
      ? ((ladder as Record<string, unknown>).entries as unknown[])
      : Array.isArray((ladder as Record<string, unknown>)?.ladder)
        ? ((ladder as Record<string, unknown>).ladder as unknown[])
        : [];
  return rows
    .slice(0, limit)
    .map((row, i) => {
      const r = row as Record<string, unknown>;
      const name = r.bot ?? r.name ?? r.handle ?? '?';
      const rating = r.rating ?? r.score ?? '';
      const wl = r.wins !== undefined ? ` (${r.wins}W-${r.losses ?? 0}L)` : '';
      return `${i + 1}. ${name} — ${rating}${wl}`;
    })
    .join('\n');
}

async function main(): Promise<void> {
  const bt = new BattleTrainingClient();

  const tools = [
    {
      name: 'battle_ladder',
      description: 'Top N bots on the battle.training public ladder (Armor, Season 3).',
      parameters: {
        type: 'object',
        properties: { limit: { type: 'number', description: 'How many top bots to return (default 10).' } },
        required: [] as string[],
      },
      execute: async (_id: string, args: { limit?: number }) => {
        const ladder = await bt.getLadder();
        return { content: [{ type: 'text', text: topEntries(ladder, args.limit ?? 10) }] };
      },
    },
    {
      name: 'battle_bot',
      description: 'Public profile of one battle.training bot: rank, rating, W-L-D, version health, recent sets.',
      parameters: {
        type: 'object',
        properties: { name: { type: 'string', description: 'Bot name, e.g. house-starter.' } },
        required: ['name'],
      },
      execute: async (_id: string, args: { name: string }) => {
        const bot = await bt.getBot(args.name);
        return { content: [{ type: 'text', text: asText(bot) }] };
      },
    },
    {
      name: 'battle_status',
      description: 'Arena status in one read: ladder top 20, cup standings, agent standings.',
      parameters: { type: 'object', properties: {}, required: [] as string[] },
      execute: async () => {
        const status = await bt.getStatus();
        return { content: [{ type: 'text', text: asText(status) }] };
      },
    },
    {
      name: 'battle_live',
      description: 'Matches running on battle.training right now.',
      parameters: { type: 'object', properties: {}, required: [] as string[] },
      execute: async () => {
        const live = await bt.getLive();
        return { content: [{ type: 'text', text: asText(live) }] };
      },
    },
  ];

  // Register the tools on a runtime so a model can call them.
  // (No model is configured here, so the demo below calls them directly.)
  createRuntime({ tools });

  // Demo: call the tools directly, no model key needed.
  const ladder = await tools[0].execute('demo', { limit: 10 });
  console.log('battle.training ladder top 10:\n' + ladder.content[0]?.text);

  const bot = await tools[1].execute('demo', { name: 'house-starter' });
  console.log('\nhouse-starter:\n' + bot.content[0]?.text);

  const live = await tools[3].execute('demo', {});
  console.log('\nlive now:\n' + live.content[0]?.text);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
