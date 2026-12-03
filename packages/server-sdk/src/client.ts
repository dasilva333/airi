import type {
  EventTopic,
  EventTopicPayloadMap,
  GatewayEvent,
  GatewayProtocolEvents,
  MetadataEventSource,
  ModuleConfigSchema,
  ModuleDependency,
  WebSocketBaseEvent,
  WebSocketEvent,
  WebSocketEventBaseMetadata,
  WebSocketEventOptionalSource,
  WebSocketEvents,
} from '@proj-airi/server-shared/types'

import WebSocket from 'crossws/websocket'
import superjson from 'superjson'

import { sleep } from '@moeru/std'
import {
  MessageHeartbeat,
  MessageHeartbeatKind,
} from '@proj-airi/server-shared/types'

export interface ClientOptions<C = undefined> {
  url?: string
  name: string
  possibleEvents?: Array<keyof WebSocketEvents<C>>
  token?: string
  identity?: MetadataEventSource
  dependencies?: ModuleDependency[]
  configSchema?: ModuleConfigSchema
  heartbeat?: {
    readTimeout?: number
    message?: MessageHeartbeat | string
  }
  caller?: string
  purpose?: string
  onError?: (error: unknown) => void
  onClose?: () => void
  autoConnect?: boolean
  autoReconnect?: boolean
  maxReconnectAttempts?: number
  onAnyMessage?: (data: WebSocketEvent<C>) => void
  onAnySend?: (data: WebSocketEvent<C>) => void
}

type GatewayFrameOptionalSource = {
  [K in keyof GatewayProtocolEvents]: Omit<WebSocketBaseEvent<K, GatewayProtocolEvents[K]>, 'metadata'> & { metadata?: WebSocketEventBaseMetadata }
}[keyof GatewayProtocolEvents]

const GATEWAY_EVENT_TOPICS = new Set<string>([
  'lip_sync.rms',
  'emotion.tag',
  'token.delta',
  'presence.changed',
  'status.changed',
])

function createInstanceId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function createEventId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export class Client<C = undefined> {
  private connected = false
  private connecting = false
  private websocket?: WebSocket
  private shouldClose = false
  private connectAttempt?: Promise<void>
  private connectTask?: Promise<void>
  private heartbeatTimer?: ReturnType<typeof setInterval>
  private consecutiveAuthFailures = 0
  private readonly identity: MetadataEventSource

  private readonly opts: Required<Omit<ClientOptions<C>, 'token'>> & Pick<ClientOptions<C>, 'token'>
  private readonly eventListeners = new Map<
    keyof WebSocketEvents<C>,
    Set<(data: WebSocketBaseEvent<any, any>) => void | Promise<void>>
  >()

  private readonly subscribedTopics = new Set<EventTopic>()
  private readonly gatewayEventListeners = new Map<
    EventTopic,
    Set<(event: GatewayEvent<any>) => void | Promise<void>>
  >()

  constructor(options: ClientOptions<C>) {
    const identity = options.identity ?? {
      kind: 'plugin',
      plugin: { id: options.name },
      id: createInstanceId(),
    }

    this.opts = {
      url: 'ws://localhost:6121/ws',
      onAnyMessage: () => {},
      onAnySend: () => {},
      possibleEvents: [],
      dependencies: [],
      configSchema: undefined,
      onError: () => {},
      onClose: () => {},
      autoConnect: true,
      autoReconnect: true,
      maxReconnectAttempts: -1,
      heartbeat: {
        readTimeout: 30_000,
        message: MessageHeartbeat.Ping,
      },
      caller: undefined,
      purpose: undefined,
      ...options,
      identity,
    }

    this.identity = identity

    // Authentication listener is registered once only
    this.onEvent('module:authenticated', async (event) => {
      if (event.data.authenticated) {
        this.consecutiveAuthFailures = 0
        this.tryAnnounce()
      }
      else {
        await this.retryWithExponentialBackoff(() => this.tryAuthenticate())
      }
    })

    this.onEvent('error', async (event) => {
      if (event.data.message === 'not authenticated' || event.data.message === 'invalid token') {
        await this._reconnectDueToUnauthorized()
      }
    })

    this.onEvent('transport:connection:heartbeat', (event) => {
      if (event.data.kind === MessageHeartbeatKind.Ping) {
        this.sendHeartbeatPong()
      }
    })

    if (this.opts.autoConnect) {
      void this.connect()
    }
  }

  private async retryWithExponentialBackoff(fn: () => void | Promise<void>) {
    const { maxReconnectAttempts } = this.opts
    let attempts = 0

    // Loop until attempts exceed maxReconnectAttempts, or unlimited if -1
    while (true) {
      if (maxReconnectAttempts !== -1 && attempts >= maxReconnectAttempts) {
        console.error(`Maximum retry attempts (${maxReconnectAttempts}) reached`)
        return
      }

      try {
        await fn()
        return
      }
      catch (err) {
        this.opts.onError?.(err)
        const delay = Math.min(2 ** attempts * 1000, 30_000) // capped exponential backoff
        await sleep(delay)
        attempts++
      }
    }
  }

  private async tryReconnectWithExponentialBackoff() {
    if (this.shouldClose) {
      throw new Error('Client is closed')
    }

    await this.retryWithExponentialBackoff(() => this._connect())
  }

  private _connect(): Promise<void> {
    if (this.shouldClose || this.connected) {
      return Promise.resolve()
    }
    if (this.connecting) {
      return this.connectAttempt ?? Promise.resolve()
    }

    this.connectAttempt = new Promise((resolve, reject) => {
      this.connecting = true
      let settled = false

      const settle = (fn: () => void) => {
        if (settled)
          return

        settled = true
        this.connecting = false
        this.connectAttempt = undefined
        fn()
      }

      const ws = new WebSocket(this.opts.url)
      this.websocket = ws
      const isCurrentSocket = () => this.websocket === ws

      ws.onmessage = (event: MessageEvent) => {
        if (!isCurrentSocket()) {
          return
        }

        this.handleMessageBound(event)
      }
      ws.onerror = (event: any) => {
        if (!isCurrentSocket()) {
          return
        }

        settle(() => {
          this.stopHeartbeat()
          this.websocket = undefined
          this.connected = false

          this.opts.onError?.(event)
          reject(event?.error ?? new Error('WebSocket error'))
        })
      }
      ws.onclose = () => {
        if (!isCurrentSocket()) {
          return
        }

        this.stopHeartbeat()
        this.websocket = undefined

        if (!settled && !this.connected) {
          settle(() => {
            reject(new Error('WebSocket closed before open'))
          })
          return
        }

        if (this.connected) {
          this.connected = false
          this.opts.onClose?.()
        }
        if (this.opts.autoReconnect && !this.shouldClose) {
          void this.tryReconnectWithExponentialBackoff()
        }
      }
      ws.onopen = () => {
        if (!isCurrentSocket()) {
          return
        }

        settle(() => {
          this.connected = true

          this.startHeartbeat()

          if (this.opts.token)
            this.tryAuthenticate()
          else
            this.tryAnnounce()

          resolve()
        })
      }
    })

    return this.connectAttempt
  }

  async connect() {
    if (this.connected) {
      return
    }
    if (this.connectTask) {
      return this.connectTask
    }

    this.connectTask = this.tryReconnectWithExponentialBackoff().finally(() => (this.connectTask = undefined))

    return this.connectTask
  }

  private tryAnnounce() {
    this.send({
      type: 'module:announce',
      data: {
        name: this.opts.name,
        identity: this.identity,
        possibleEvents: this.opts.possibleEvents,
        dependencies: this.opts.dependencies,
        configSchema: this.opts.configSchema,
      },
    })

    if (this.subscribedTopics.size > 0) {
      this.send({
        type: 'event:subscribe',
        data: {
          topics: Array.from(this.subscribedTopics),
        },
      })
    }
  }

  private tryAuthenticate() {
    if (this.opts.token) {
      this.send({
        type: 'module:authenticate',
        data: {
          token: this.opts.token,
          caller: this.opts.caller,
          purpose: this.opts.purpose,
        },
      })
    }
  }

  // bound reference avoids new closure allocation on every connect
  private readonly handleMessageBound = (event: MessageEvent) => {
    void this.handleMessage(event)
  }

  private async handleMessage(event: MessageEvent) {
    try {
      // Try superjson first (used by SDK clients), fall back to plain JSON
      // for external clients that send standard JSON-encoded messages.
      const raw = event.data as string
      const parsed = superjson.parse<WebSocketEvent<C> | undefined>(raw)
      const data = (parsed && typeof parsed === 'object' && 'type' in parsed)
        ? parsed
        : JSON.parse(raw) as WebSocketEvent<C>
      if (!data || typeof data !== 'object' || !('type' in data)) {
        console.warn('Received empty message')
        return
      }

      this.opts.onAnyMessage?.(data)
      const executions: Promise<void>[] = []

      const listeners = this.eventListeners.get(data.type)
      if (listeners?.size) {
        for (const listener of listeners) {
          executions.push(Promise.resolve(listener(data as any)))
        }
      }

      const gatewayEvent = this.extractGatewayEvent(data)
      if (gatewayEvent) {
        const topicListeners = this.gatewayEventListeners.get(gatewayEvent.topic)
        if (topicListeners?.size) {
          for (const listener of topicListeners) {
            executions.push(Promise.resolve(listener(gatewayEvent)))
          }
        }
      }

      if (executions.length > 0) {
        await Promise.allSettled(executions)
      }
    }
    catch (err) {
      console.error('Failed to parse message:', err)
      this.opts.onError?.(err)
    }
  }

  onEvent<E extends keyof WebSocketEvents<C>>(
    event: E,
    callback: (data: WebSocketBaseEvent<E, WebSocketEvents<C>[E]>) => void | Promise<void>,
  ): void {
    let listeners = this.eventListeners.get(event)
    if (!listeners) {
      listeners = new Set()
      this.eventListeners.set(event, listeners)
    }
    listeners.add(callback as any)
  }

  offEvent<E extends keyof WebSocketEvents<C>>(
    event: E,
    callback?: (data: WebSocketBaseEvent<E, WebSocketEvents<C>[E]>) => void,
  ): void {
    const listeners = this.eventListeners.get(event)
    if (!listeners) {
      return
    }

    if (callback) {
      listeners.delete(callback as any)
      if (!listeners.size) {
        this.eventListeners.delete(event)
      }
    }
    else {
      this.eventListeners.delete(event)
    }
  }

  private extractGatewayEvent(data: WebSocketEvent<C> | GatewayFrameOptionalSource): GatewayEvent | undefined {
    if (data.type === 'gateway:event' && data.data && typeof data.data === 'object' && 'topic' in data.data) {
      return data.data as GatewayEvent
    }

    if (GATEWAY_EVENT_TOPICS.has(data.type as string)) {
      const topic = data.type as EventTopic
      return {
        topic,
        data: data.data as EventTopicPayloadMap[typeof topic],
        id: data.metadata?.event?.id,
      } as GatewayEvent
    }

    return undefined
  }

  /**
   * Subscribe to one or more server-initiated gateway event topics.
   *
   * Subscriptions are retained across automatic reconnects.
   */
  subscribeEvents(topics: EventTopic[]): void {
    const added: EventTopic[] = []
    for (const topic of topics) {
      if (!this.subscribedTopics.has(topic)) {
        this.subscribedTopics.add(topic)
        added.push(topic)
      }
    }

    if (added.length > 0 && this.connected) {
      this.send({
        type: 'event:subscribe',
        data: { topics: added },
      })
    }
  }

  /**
   * Unsubscribe from one or more server-initiated gateway event topics.
   */
  unsubscribeEvents(topics: EventTopic[]): void {
    const removed: EventTopic[] = []
    for (const topic of topics) {
      if (this.subscribedTopics.delete(topic)) {
        removed.push(topic)
      }
    }

    if (removed.length > 0 && this.connected) {
      this.send({
        type: 'event:unsubscribe',
        data: { topics: removed },
      })
    }
  }

  /** Return the currently registered gateway event topics in subscription order. */
  getSubscribedTopics(): EventTopic[] {
    return Array.from(this.subscribedTopics)
  }

  /**
   * Register a typed listener for a specific `EventTopic`.
   *
   * Receives both wrapped `gateway:event` envelopes and direct topic frames.
   * Returns an unsubscribe function.
   */
  onGatewayEvent<T extends EventTopic>(
    topic: T,
    callback: (event: GatewayEvent<T>) => void | Promise<void>,
  ): () => void {
    let listeners = this.gatewayEventListeners.get(topic)
    if (!listeners) {
      listeners = new Set()
      this.gatewayEventListeners.set(topic, listeners)
    }
    listeners.add(callback as any)

    return () => this.offGatewayEvent(topic, callback)
  }

  /** Remove a specific or all typed listeners for a given `EventTopic`. */
  offGatewayEvent<T extends EventTopic>(
    topic: T,
    callback?: (event: GatewayEvent<T>) => void | Promise<void>,
  ): void {
    const listeners = this.gatewayEventListeners.get(topic)
    if (!listeners) {
      return
    }

    if (callback) {
      listeners.delete(callback as any)
      if (!listeners.size) {
        this.gatewayEventListeners.delete(topic)
      }
    }
    else {
      this.gatewayEventListeners.delete(topic)
    }
  }

  send(data: WebSocketEventOptionalSource<C> | GatewayFrameOptionalSource): void {
    if (this.websocket && this.connected) {
      const payload = {
        ...data,
        metadata: {
          ...data?.metadata,
          source: data?.metadata?.source ?? this.identity,
          event: {
            id: data?.metadata?.event?.id ?? createEventId(),
            ...data?.metadata?.event,
          },
        },
      } as WebSocketEvent<C>

      this.opts.onAnySend?.(payload)

      this.websocket.send(superjson.stringify(payload))
    }
  }

  sendRaw(data: string | ArrayBufferLike | ArrayBufferView): void {
    if (this.websocket && this.connected) {
      this.websocket.send(data)
    }
  }

  close(): void {
    this.shouldClose = true
    this.stopHeartbeat()
    const websocket = this.websocket
    this.websocket = undefined
    if (websocket) {
      websocket.close()
      this.connected = false
    }
  }

  private startHeartbeat() {
    if (!this.opts.heartbeat?.readTimeout) {
      return
    }

    this.stopHeartbeat()

    const ping = () => this.sendHeartbeatPing()

    ping()
    this.heartbeatTimer = setInterval(ping, this.opts.heartbeat.readTimeout)
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = undefined
    }
  }

  private sendNativeHeartbeat(kind: 'ping' | 'pong') {
    const websocket = this.websocket as (WebSocket & {
      ping?: () => void
      pong?: () => void
    }) | undefined

    if (!websocket) {
      return
    }

    if (kind === 'ping') {
      websocket.ping?.()
    }
    else {
      websocket.pong?.()
    }
  }

  private sendHeartbeatPing() {
    if (!this.connected || !this.websocket) {
      return
    }

    this.send({
      type: 'transport:connection:heartbeat',
      data: {
        kind: MessageHeartbeatKind.Ping,
        message: this.opts.heartbeat?.message ?? MessageHeartbeat.Ping,
        at: Date.now(),
      },
    })
    this.sendNativeHeartbeat('ping')
  }

  private sendHeartbeatPong() {
    if (!this.connected || !this.websocket) {
      return
    }

    this.send({
      type: 'transport:connection:heartbeat',
      data: {
        kind: MessageHeartbeatKind.Pong,
        message: MessageHeartbeat.Pong,
        at: Date.now(),
      },
    })
    this.sendNativeHeartbeat('pong')
  }

  updateToken(token?: string): void {
    const changed = this.opts.token !== token
    this.opts.token = token
    if (changed) {
      this.consecutiveAuthFailures = 0
    }
    if (this.websocket && this.connected && token) {
      this.tryAuthenticate()
    }
    else if (!this.connected && !this.shouldClose && token) {
      void this.connect()
    }
  }

  getToken(): string | undefined {
    return this.opts.token
  }

  private async _reconnectDueToUnauthorized() {
    if (this.shouldClose)
      return

    this.stopHeartbeat()
    this.consecutiveAuthFailures += 1
    const ws = this.websocket
    this.connected = false
    this.websocket = undefined
    if (ws && ws.readyState !== WebSocket.CLOSED && ws.readyState !== WebSocket.CLOSING) {
      ws.close()
    }

    // Exponential backoff to avoid hammering server on invalid token,
    // and pause automatic reconnection after 5 consecutive failures until updateToken() is called.
    if (this.consecutiveAuthFailures > 5) {
      console.warn('[Client] Pausing reconnect due to repeated authentication failures with token. Awaiting updateToken().')
      return
    }

    const backoffMs = Math.min(5000 * (2 ** (this.consecutiveAuthFailures - 1)), 30000)
    await sleep(backoffMs)
    await this.connect()
  }
}
