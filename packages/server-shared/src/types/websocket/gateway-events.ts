/** Broad cue class; `motion` and `vfx` must not be mapped to facial morphs. */
export type CueKind = 'emotion' | 'motion' | 'vfx'

/**
 * Stable topic name carried by a server-initiated gateway event.
 *
 * Subscribe/unsubscribe RPC actions send these strings verbatim.
 */
export type EventTopic
  = | 'lip_sync.rms'
    | 'emotion.tag'
    | 'token.delta'
    | 'presence.changed'
    | 'status.changed'

/** Payload of a `lip_sync.rms` event: one amplitude sample in `[0, 1]` (~15–40 Hz). */
export interface LipSyncRmsData {
  /** Character/actor id the sample belongs to. */
  actor_id: string
  /** RMS level, clamped to `[0, 1]` by the producer. */
  level: number
  /** Monotonic publication sequence (stamped by the bus). */
  seq: number
  /** Producer timestamp, unix epoch milliseconds (stamped by the bus). */
  ts_ms: number
}

/** Payload of an `emotion.tag` event: a discrete emotion/cue for an actor. */
export interface EmotionTagData {
  /** Character/actor id the tag belongs to. */
  actor_id: string
  /** Normalized emotion key or raw model-specific pass-through tag. Never a morph name or DSL command. */
  tag: string
  /** Broad cue class; `motion`/`vfx` must not be mapped to facial morphs. */
  kind: CueKind
  /** Strength of the cue in `[0, 1]`. */
  intensity: number
  /** Optional return-to-neutral duration in milliseconds; `undefined` lets the renderer use its own default decay. */
  duration_ms?: number
  /** Monotonic publication sequence (stamped by the bus). */
  seq: number
  /** Producer timestamp, unix epoch milliseconds (stamped by the bus). */
  ts_ms: number
}

/** Payload of a `token.delta` event: one streamed assistant token for a chat turn. */
export interface TokenDeltaData {
  /** Chat session id the turn belongs to. */
  session_id: string
  /** Message id the token stream belongs to. */
  message_id: string
  /** Raw token text (may be empty only on the terminal event). */
  delta: string
  /** Zero-based token index within the turn. */
  index: number
  /** `true` on the final token of the turn. */
  final: boolean
  /** Monotonic publication sequence (stamped by the bus). */
  seq: number
  /** Producer timestamp, unix epoch milliseconds (stamped by the bus). */
  ts_ms: number
}

/** Payload of a `presence.changed` event: a coarse connectivity/presence transition. */
export interface PresenceChangedData {
  /** Subject whose presence changed (actor id, service name, etc.). */
  subject: string
  /** New coarse state (e.g. `online`, `away`, `offline`). */
  state: string
  /** Monotonic publication sequence (stamped by the bus). */
  seq: number
  /** Producer timestamp, unix epoch milliseconds (stamped by the bus). */
  ts_ms: number
}

/**
 * Payload of a `status.changed` event: coarse, secret-free core health update.
 *
 * MUST NOT carry auth tokens, provider configs, API keys, prompts, secret-revealing paths, or raw memory.
 */
export interface StatusChangedData {
  /** Whether the core service is available. */
  core_available: boolean
  /** Whether the underlying store is available. */
  store_available: boolean
  /** Coarse store health (`"ok"` or `"unavailable"`). */
  store_health: string
  /** Monotonic publication sequence (stamped by the bus). */
  seq: number
  /** Producer timestamp, unix epoch milliseconds (stamped by the bus). */
  ts_ms: number
}

/** Maps each `EventTopic` to its typed payload shape. */
export interface EventTopicPayloadMap {
  'lip_sync.rms': LipSyncRmsData
  'emotion.tag': EmotionTagData
  'token.delta': TokenDeltaData
  'presence.changed': PresenceChangedData
  'status.changed': StatusChangedData
}

/** Union of all gateway event payloads. */
export type EventPayload = EventTopicPayloadMap[EventTopic]

/** Discriminated server-initiated gateway event envelope. */
export type GatewayEvent<T extends EventTopic = EventTopic> = {
  [K in T]: {
    /** Stable topic selecting the payload shape. */
    topic: K
    /** Typed payload matching `topic`. */
    data: EventTopicPayloadMap[K]
    /** Optional producer correlation id, echoed verbatim to clients. */
    id?: unknown
  }
}[T]

/** Payload of `event:subscribe` / `event:unsubscribe` requests. */
export interface EventSubscriptionRequest {
  /** Topics to add or remove from the session subscription set. */
  topics: EventTopic[]
}

/** Reply of `event:subscribe` / `event:unsubscribe`: the resulting topic set. */
export interface EventSubscriptionReply {
  /** Topics the session is subscribed to after the action, in wire order. */
  topics: EventTopic[]
}

/** Additive WebSocket event map entries for the topic-based gateway event lane. */
export interface GatewayProtocolEvents {
  'event:subscribe': EventSubscriptionRequest
  'event:unsubscribe': EventSubscriptionRequest
  'event:subscribed': EventSubscriptionReply
  'event:unsubscribed': EventSubscriptionReply
  'gateway:event': GatewayEvent
  'lip_sync.rms': LipSyncRmsData
  'emotion.tag': EmotionTagData
  'token.delta': TokenDeltaData
  'presence.changed': PresenceChangedData
  'status.changed': StatusChangedData
}
