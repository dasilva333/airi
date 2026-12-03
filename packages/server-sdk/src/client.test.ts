import type {
  CardInfo,
  EmotionTagData,
  GatewayEvent,
  JournalEntry,
  LipSyncRmsData,
  SessionExportReply,
  SessionInfo,
  StmmSummary,
  TokenDeltaData,
} from './index'

import { describe, expect, it, vi } from 'vitest'

import { Client } from './client'

function createConnectedClient() {
  const sentPayloads: any[] = []
  const client = new Client({
    name: 'test-gateway-client',
    autoConnect: false,
    autoReconnect: false,
  })

  // Inject mock socket state for unit testing without live WS server
  const mockWs = {
    send: vi.fn((raw: string) => {
      sentPayloads.push(JSON.parse(raw))
    }),
    close: vi.fn(),
    readyState: 1,
  }
  ;(client as any).websocket = mockWs
  ;(client as any).connected = true

  return { client, sentPayloads, mockWs }
}

describe('Client gateway event lane', () => {
  it('tracks subscribed topics without duplicates and sends event:subscribe / event:unsubscribe', () => {
    const { client, sentPayloads } = createConnectedClient()

    client.subscribeEvents(['lip_sync.rms', 'emotion.tag', 'lip_sync.rms'])
    expect(client.getSubscribedTopics()).toEqual(['lip_sync.rms', 'emotion.tag'])
    expect(sentPayloads).toHaveLength(1)
    expect(sentPayloads[0].json.type).toBe('event:subscribe')
    expect(sentPayloads[0].json.data).toEqual({ topics: ['lip_sync.rms', 'emotion.tag'] })

    // Subscribing to already-subscribed topics is a no-op
    client.subscribeEvents(['emotion.tag'])
    expect(sentPayloads).toHaveLength(1)

    client.unsubscribeEvents(['lip_sync.rms', 'status.changed'])
    expect(client.getSubscribedTopics()).toEqual(['emotion.tag'])
    expect(sentPayloads).toHaveLength(2)
    expect(sentPayloads[1].json.type).toBe('event:unsubscribe')
    expect(sentPayloads[1].json.data).toEqual({ topics: ['lip_sync.rms'] })
  })

  it('re-subscribes to active topics on tryAnnounce', () => {
    const { client, sentPayloads } = createConnectedClient()
    client.subscribeEvents(['token.delta', 'presence.changed'])
    sentPayloads.length = 0

    ;(client as any).tryAnnounce()
    expect(sentPayloads).toHaveLength(2)
    expect(sentPayloads[0].json.type).toBe('module:announce')
    expect(sentPayloads[1].json.type).toBe('event:subscribe')
    expect(sentPayloads[1].json.data).toEqual({ topics: ['token.delta', 'presence.changed'] })
  })

  it('dispatches wrapped gateway:event envelopes and direct topic frames to typed listeners', async () => {
    const { client } = createConnectedClient()
    const lipSyncEvents: GatewayEvent<'lip_sync.rms'>[] = []
    const emotionEvents: GatewayEvent<'emotion.tag'>[] = []
    const tokenEvents: GatewayEvent<'token.delta'>[] = []

    const offLipSync = client.onGatewayEvent('lip_sync.rms', (ev) => {
      lipSyncEvents.push(ev)
    })
    client.onGatewayEvent('emotion.tag', (ev) => {
      emotionEvents.push(ev)
    })
    client.onGatewayEvent('token.delta', (ev) => {
      tokenEvents.push(ev)
    })

    const lipSyncSample: LipSyncRmsData = {
      actor_id: 'airi',
      level: 0.72,
      seq: 1,
      ts_ms: 1700000000000,
    }
    await (client as any).handleMessage({
      data: JSON.stringify({
        type: 'gateway:event',
        data: {
          topic: 'lip_sync.rms',
          data: lipSyncSample,
          id: 'corr-1',
        },
        metadata: {
          source: { kind: 'plugin', plugin: { id: 'daemon' }, id: '1' },
          event: { id: 'e-1' },
        },
      }),
    })

    const emotionSample: EmotionTagData = {
      actor_id: 'airi',
      tag: 'joy',
      kind: 'emotion',
      intensity: 0.85,
      duration_ms: 1500,
      seq: 2,
      ts_ms: 1700000000100,
    }
    await (client as any).handleMessage({
      data: JSON.stringify({
        type: 'emotion.tag',
        data: emotionSample,
        metadata: {
          source: { kind: 'plugin', plugin: { id: 'daemon' }, id: '1' },
          event: { id: 'e-2' },
        },
      }),
    })

    const tokenSample: TokenDeltaData = {
      session_id: 'sess-1',
      message_id: 'msg-1',
      delta: 'Hello',
      index: 0,
      final: false,
      seq: 3,
      ts_ms: 1700000000200,
    }
    await (client as any).handleMessage({
      data: JSON.stringify({
        type: 'gateway:event',
        data: {
          topic: 'token.delta',
          data: tokenSample,
        },
        metadata: {
          source: { kind: 'plugin', plugin: { id: 'daemon' }, id: '1' },
          event: { id: 'e-3' },
        },
      }),
    })

    expect(lipSyncEvents).toEqual([{ topic: 'lip_sync.rms', data: lipSyncSample, id: 'corr-1' }])
    expect(emotionEvents).toEqual([{ topic: 'emotion.tag', data: emotionSample, id: 'e-2' }])
    expect(tokenEvents).toEqual([{ topic: 'token.delta', data: tokenSample }])

    // Disposer removes only that listener
    offLipSync()
    await (client as any).handleMessage({
      data: JSON.stringify({
        type: 'lip_sync.rms',
        data: { ...lipSyncSample, seq: 4 },
        metadata: {
          source: { kind: 'plugin', plugin: { id: 'daemon' }, id: '1' },
          event: { id: 'e-4' },
        },
      }),
    })
    expect(lipSyncEvents).toHaveLength(1)
  })

  it('exports STMM, journal, session, and card DTO types cleanly', () => {
    const summary: StmmSummary = {
      id: 'stmm-1',
      day: '2026-12-03',
      content: 'Discussed gateway event bus.',
      source_session_ids: ['sess-1'],
      token_estimate: 12,
      created_at: 1700000000000,
    }
    const entry: JournalEntry = {
      id: 'j-1',
      kind: 'milestone',
      content: 'Adopted TypeScript event lane DTOs.',
      embedding: null,
      created_at: 1700000000000,
      updated_at: 1700000000000,
    }
    const session: SessionInfo = {
      id: 'sess-1',
      title: 'Main',
      created_at: 1700000000000,
      updated_at: 1700000000000,
      metadata: {},
    }
    const card: CardInfo = { id: 'airi', name: 'AIRI' }
    const exported: SessionExportReply = { jsonl: '{"role":"user","content":"hi"}\n' }

    expect(summary.day).toBe('2026-12-03')
    expect(entry.kind).toBe('milestone')
    expect(session.id).toBe('sess-1')
    expect(card.name).toBe('AIRI')
    expect(exported.jsonl).toContain('hi')
  })
})
