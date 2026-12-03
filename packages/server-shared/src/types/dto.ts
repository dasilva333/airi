/** A minimal character-card reference surfaced to plugins and secondary windows. */
export interface CardInfo {
  /** Card id. */
  id: string
  /** Card name. */
  name: string
}

/** A stored chat message surfaced across transport boundaries. */
export interface ChatMessage {
  /** Message id. */
  id: string
  /** Session id. */
  session_id: string
  /** Role (`user`, `assistant`, `system`, etc.). */
  role: string
  /** Message text content. */
  content: string
  /** Created timestamp (unix epoch milliseconds). */
  created_at: number
  /** Metadata JSON. */
  metadata: unknown
}

/** A stored chat session surfaced across transport boundaries. */
export interface SessionInfo {
  /** Session id. */
  id: string
  /** Session title. */
  title: string
  /** Created timestamp (unix epoch milliseconds). */
  created_at: number
  /** Updated timestamp (unix epoch milliseconds). */
  updated_at: number
  /** Metadata JSON. */
  metadata: unknown
}

/** Reply payload for `sessions.export`. */
export interface SessionExportReply {
  /** JSONL export of session messages. */
  jsonl: string
}

/** A short-term-memory (STMM) daily summary surfaced across transport boundaries. */
export interface StmmSummary {
  /** Summary id. */
  id: string
  /** Day key (e.g. `YYYY-MM-DD`). */
  day: string
  /** Summary body. */
  content: string
  /** Source session ids. */
  source_session_ids: string[]
  /** Estimated token count. */
  token_estimate: number
  /** Created timestamp (unix epoch milliseconds). */
  created_at: number
}

/** Journal entry kind. */
export type JournalEntryKind = 'note' | 'milestone' | 'dream' | (string & {})

/** A stored journal entry surfaced across transport boundaries. */
export interface JournalEntry {
  /** Entry id. */
  id: string
  /** Entry kind (`note`, `milestone`, `dream`, etc.). */
  kind: JournalEntryKind
  /** Entry body. */
  content: string
  /** Optional embedding vector. */
  embedding: (number | null)[] | null
  /** Created timestamp (unix epoch milliseconds). */
  created_at: number
  /** Updated timestamp (unix epoch milliseconds). */
  updated_at: number
}

/** Request payload for `stmm.list`. */
export interface StmmListRequest {
  /** Maximum number of summaries to return. */
  limit?: number
}

/** Reply payload for `stmm.list`. */
export interface StmmListReply {
  summaries: StmmSummary[]
}

/** Reply payload for `stmm.rebuild`. */
export interface StmmRebuildReply {
  ok: boolean
}

/** Request payload for `journal.append`. */
export interface JournalAppendRequest {
  /** Entry text content (must be non-empty). */
  content: string
  /** Entry kind (defaults to `'note'`). */
  kind?: JournalEntryKind
}

/** Reply payload for `journal.append`. */
export interface JournalAppendReply {
  id: string
}

/** Request payload for `journal.search`. */
export interface JournalSearchRequest {
  /** Substring or semantic query. */
  query?: string
  /** Maximum number of entries to return. */
  limit?: number
}

/** Reply payload for `journal.search`. */
export interface JournalSearchReply {
  entries: JournalEntry[]
}

/** Reply payload for `retrieval.status`. */
export interface RetrievalStatusReply {
  available: boolean
}
