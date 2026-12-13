/**
 * camelRun durable agents over the Claude Managed Agents-compatible API.
 *
 * camelRun serves that API at https://run.camelai.com/anthropic/v1/*, so the
 * SDK base URL stops before /v1 (the SDK adds it). The key is a camelRun
 * tenant key (cr_live_...) and stays on the server: set CAMELRUN_API_KEY in
 * server/.env. Nothing here is ever sent to the React client.
 *
 * A turn is one `user.message`. The runtime answers with `agent.message`
 * events and ends in `session.status_idle` (or `session.error` /
 * `session.status_terminated`). The session lives on camelRun, so a follow-up
 * message continues the same conversation. Run `npm run camelrun:check` for a
 * live round trip.
 */
const Anthropic = require('@anthropic-ai/sdk');

// No /v1 here: the SDK appends /v1/... to the base URL.
const BASE_URL = 'https://run.camelai.com/anthropic';
// camelRun model id. The $1 starter credit runs "azure/gpt-6-luna";
// set CAMELRUN_MODEL to e.g. "claude-sonnet-5-5" for a funded tenant.
const DEFAULT_MODEL = 'azure/gpt-6-luna';
const DEFAULT_TURN_TIMEOUT_MS = 180000;
const DEFAULT_POLL_INTERVAL_MS = 1500;
const TURN_EVENT_TYPES = [
  'agent.message',
  'session.error',
  'session.status_idle',
  'session.status_terminated',
];
const SYSTEM_PROMPT = [
  'You are the FreeBuff operations assistant for a food donation platform.',
  'FreeBuff connects food donors, restaurants, NGOs and volunteer delivery partners.',
  'Answer in short, plain sentences and do not invent data you were not given.',
].join(' ');

/** True when the server has a camelRun tenant key, so the integration is on. */
function isConfigured() {
  return Boolean(process.env.CAMELRUN_API_KEY);
}

/** Builds the SDK client pointed at camelRun instead of api.anthropic.com. */
function createClient({ apiKey } = {}) {
  const key = apiKey || process.env.CAMELRUN_API_KEY;
  if (!key) {
    throw new Error('CAMELRUN_API_KEY is not set. Add the camelRun tenant key to server/.env.');
  }
  return new Anthropic({ apiKey: key, baseURL: BASE_URL, maxRetries: 2 });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function textOf(event) {
  return (event.content || [])
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('');
}

/**
 * Creates the durable trio: a cloud environment (the sandbox), an agent (model,
 * prompt, tools) and a session (the conversation that survives between turns).
 */
async function createSession(client, { name, model, instructions } = {}) {
  const baseName = name || `freebuff-agent-${Date.now()}`;

  const environment = await client.beta.environments.create({
    name: `${baseName}-environment`,
    description: 'FreeBuff operations assistant sandbox',
    config: { type: 'cloud' },
  });

  const agent = await client.beta.agents.create({
    name: baseName,
    description: 'FreeBuff operations assistant',
    model: model || process.env.CAMELRUN_MODEL || DEFAULT_MODEL,
    system: instructions || SYSTEM_PROMPT,
    tools: [{ type: 'agent_toolset_20260401' }],
  });

  const session = await client.beta.sessions.create({
    agent: agent.id,
    environment_id: environment.id,
    metadata: { source: 'freebuff-server' },
  });

  return { environment, agent, session };
}

/** Sends one `user.message` and returns the event camelRun echoed back. */
async function sendUserMessage(client, sessionId, text) {
  const response = await client.beta.sessions.events.send(sessionId, {
    events: [{ type: 'user.message', content: [{ type: 'text', text }] }],
  });
  return (response.data || [])[0] || null;
}

/**
 * Polls the session events until the turn ends. `after` is the cursor of the
 * previous turn (the idle event's processed_at), so a follow-up only sees its
 * own events. Returns the reply, the terminal status and the next cursor.
 */
async function waitForTurn(client, sessionId, { after, timeoutMs, pollIntervalMs } = {}) {
  const timeout =
    timeoutMs || Number(process.env.CAMELRUN_TURN_TIMEOUT_MS) || DEFAULT_TURN_TIMEOUT_MS;
  const interval = pollIntervalMs || DEFAULT_POLL_INTERVAL_MS;
  const deadline = Date.now() + timeout;
  const seen = new Set();
  const events = [];
  let reply = '';

  for (;;) {
    const page = await client.beta.sessions.events.list(sessionId, {
      types: TURN_EVENT_TYPES,
      order: 'asc',
      limit: 100,
      ...(after ? { 'created_at[gt]': after } : {}),
    });

    for (const event of page.data || []) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      events.push(event);

      if (event.type === 'agent.message') {
        reply += textOf(event);
      } else if (event.type === 'session.error') {
        return { status: 'error', error: event.error, reply, events, cursor: event.processed_at };
      } else if (event.type === 'session.status_idle') {
        return {
          status: 'idle',
          stopReason: event.stop_reason,
          reply,
          events,
          cursor: event.processed_at,
        };
      } else if (event.type === 'session.status_terminated') {
        return { status: 'terminated', reply, events, cursor: event.processed_at };
      }
    }

    if (Date.now() >= deadline) {
      throw new Error(`camelRun turn did not finish within ${timeout} ms (session ${sessionId}).`);
    }
    await sleep(interval);
  }
}

/** Sends a message and waits for that turn to end. */
async function runTurn(client, sessionId, text, options = {}) {
  const message = await sendUserMessage(client, sessionId, text);
  const turn = await waitForTurn(client, sessionId, options);
  return { ...turn, message };
}

/**
 * Requires a clean turn: an agent.message reply and idle with `end_turn`.
 * Returns the reply text, or throws with the reason the turn was not clean.
 */
function assertTurnSucceeded(turn, label = 'camelRun turn') {
  if (turn.status !== 'idle') {
    const reason = turn.error?.message || turn.status;
    throw new Error(`${label} did not end idle (${reason}).`);
  }
  const stopReason = turn.stopReason?.type || 'unknown';
  if (stopReason !== 'end_turn') {
    throw new Error(`${label} ended idle with stop reason "${stopReason}", not "end_turn".`);
  }
  const reply = (turn.reply || '').trim();
  if (!reply) {
    throw new Error(`${label} ended idle without an agent.message reply.`);
  }
  return reply;
}

module.exports = {
  BASE_URL,
  DEFAULT_MODEL,
  isConfigured,
  createClient,
  createSession,
  sendUserMessage,
  waitForTurn,
  runTurn,
  assertTurnSucceeded,
};
