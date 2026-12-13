/**
 * camelRun managed agents: SDK wiring and turn verification, no network.
 * Run with: npm test
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const camelrun = require('../services/camelrunService');

const processedAt = (n) => `2026-12-12T10:00:0${n}.000Z`;
const agentMessage = (text, n = 1) => ({
  id: `sevt_mp${n}`,
  type: 'agent.message',
  processed_at: processedAt(n),
  content: [{ type: 'text', text }],
});
const idle = (n = 1, stop = 'end_turn') => ({
  id: `sevt_hi${n}`,
  type: 'session.status_idle',
  processed_at: processedAt(n),
  stop_reason: { type: stop },
  stop_details: null,
});
const running = (n = 1) => ({
  id: `sevt_hr${n}`,
  type: 'session.status_running',
  processed_at: processedAt(n),
});

/** A fake client whose events.list returns one page per call (last page repeats). */
function fakeClient(pages) {
  const calls = [];
  let index = 0;
  return {
    calls,
    beta: {
      sessions: {
        events: {
          async list(sessionId, params) {
            calls.push({ sessionId, params });
            const page = pages[Math.min(index, pages.length - 1)];
            index += 1;
            return { data: page };
          },
        },
      },
    },
  };
}

describe('camelRun managed agents', () => {
  it('points the SDK at the camelRun base URL without /v1', () => {
    const client = camelrun.createClient({ apiKey: 'cr_live_test' });
    assert.equal(client.baseURL, 'https://run.camelai.com/anthropic');
    assert.ok(!client.baseURL.endsWith('/v1'));
  });

  it('refuses to build a client without CAMELRUN_API_KEY', () => {
    const saved = process.env.CAMELRUN_API_KEY;
    delete process.env.CAMELRUN_API_KEY;
    try {
      assert.throws(() => camelrun.createClient(), /CAMELRUN_API_KEY/);
      assert.equal(camelrun.isConfigured(), false);
    } finally {
      if (saved !== undefined) process.env.CAMELRUN_API_KEY = saved;
    }
  });

  it('waits across polls for the reply and the idle outcome', async () => {
    const client = fakeClient([[running(1)], [agentMessage('Hello FreeBuff team.'), idle(2)]]);
    const turn = await camelrun.waitForTurn(client, 'sesn_test', { pollIntervalMs: 1, timeoutMs: 1000 });

    assert.equal(turn.status, 'idle');
    assert.equal(turn.stopReason.type, 'end_turn');
    assert.equal(turn.reply, 'Hello FreeBuff team.');
    assert.equal(turn.cursor, processedAt(2));
    assert.equal(client.calls[0].params.types.includes('agent.message'), true);
    assert.equal(client.calls[0].params.types.includes('session.status_idle'), true);
    assert.equal(camelrun.assertTurnSucceeded(turn), 'Hello FreeBuff team.');
  });

  it('sends the previous turn cursor as an exclusive time filter', async () => {
    const client = fakeClient([[agentMessage('Second answer.', 3), idle(3)]]);
    const turn = await camelrun.waitForTurn(client, 'sesn_test', {
      after: processedAt(2),
      pollIntervalMs: 1,
      timeoutMs: 1000,
    });

    assert.equal(client.calls[0].sessionId, 'sesn_test');
    assert.equal(client.calls[0].params['created_at[gt]'], processedAt(2));
    assert.equal(camelrun.assertTurnSucceeded(turn), 'Second answer.');
  });

  it('reports a session.error instead of a reply', async () => {
    const client = fakeClient([
      [
        {
          id: 'sevt_se1',
          type: 'session.error',
          processed_at: processedAt(1),
          error: { type: 'billing_error', message: 'No balance on this tenant.' },
        },
      ],
    ]);
    const turn = await camelrun.waitForTurn(client, 'sesn_test', { pollIntervalMs: 1, timeoutMs: 1000 });

    assert.equal(turn.status, 'error');
    assert.throws(() => camelrun.assertTurnSucceeded(turn), /did not end idle \(No balance on this tenant\.\)/);
  });

  it('rejects an idle turn that paused for action or carried no reply', () => {
    assert.throws(
      () =>
        camelrun.assertTurnSucceeded({
          status: 'idle',
          stopReason: { type: 'requires_action' },
          reply: 'partial',
        }),
      /stop reason "requires_action"/
    );
    assert.throws(
      () => camelrun.assertTurnSucceeded({ status: 'idle', stopReason: { type: 'end_turn' }, reply: '   ' }),
      /without an agent.message reply/
    );
  });

  it('times out when the session never goes idle', async () => {
    const client = fakeClient([[running(1)]]);
    await assert.rejects(
      camelrun.waitForTurn(client, 'sesn_test', { pollIntervalMs: 1, timeoutMs: 10 }),
      /did not finish within 10 ms/
    );
  });
});
