#!/usr/bin/env node
/**
 * Live check of the camelRun durable agent integration (Claude Managed
 * Agents-compatible API). It creates a cloud environment, an agent and a
 * session, sends a first message, requires `agent.message` plus idle, then
 * sends a follow-up in the SAME session.
 *
 *   PowerShell:  $env:CAMELRUN_API_KEY = '<camelRun tenant key>'
 *   Then:        npm run camelrun:check
 *
 * Without a key the rest of the API keeps working; only this check is skipped.
 */
require('dotenv').config();
const camelrun = require('../services/camelrunService');

let passed = 0;
const check = (condition, label) => {
  if (!condition) throw new Error(`FAIL: ${label}`);
  passed += 1;
  console.log(`  ok  ${label}`);
};

async function main() {
  if (!camelrun.isConfigured()) {
    console.error('CAMELRUN_API_KEY is not set. Add your camelRun tenant key to server/.env and try again.');
    process.exit(1);
  }

  console.log(`camelRun managed agents -> ${camelrun.BASE_URL}\n`);

  const client = camelrun.createClient();
  const { environment, agent, session } = await camelrun.createSession(client, {
    name: `freebuff-check-${Date.now()}`,
  });
  check(Boolean(environment.id && agent.id && session.id), `created cloud environment, agent and session ${session.id}`);

  const first = await camelrun.runTurn(
    client,
    session.id,
    'In one short sentence, greet the FreeBuff operations team.'
  );
  check(first.stopReason?.type === 'end_turn', 'first turn ended in session.status_idle with end_turn');
  const firstReply = camelrun.assertTurnSucceeded(first, 'first turn');
  check(firstReply.length > 0, 'agent.message arrived with text');
  console.log(`  reply: ${firstReply}`);

  const followUp = await camelrun.runTurn(
    client,
    session.id,
    'Reply with one short sentence that says you are ready for the next donation task.',
    { after: first.cursor }
  );
  check(
    followUp.events.some((event) => event.type === 'session.status_idle'),
    'follow-up turn ended in its own session.status_idle'
  );
  const followUpReply = camelrun.assertTurnSucceeded(followUp, 'follow-up turn');
  console.log(`  reply: ${followUpReply}`);

  console.log(`\nAll ${passed} camelRun checks passed in session ${session.id}.`);
}

main().catch((err) => {
  console.error(`\n${err.message}`);
  process.exit(1);
});
