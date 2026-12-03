import type { McpToolBridge } from '../stores/mcp-tool-bridge'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stripLargeInlineImagesForPersistence } from '../stores/chat/message-sanitizer'
import { clearMcpToolBridge, setMcpToolBridge } from '../stores/mcp-tool-bridge'
import { mcpTools } from './mcp'

const mockActiveCard = {
  extensions: {
    airi: {
      generation: {
        known: {
          allowedTools: [] as string[],
        },
      },
    },
  },
}

vi.mock('../stores/modules/airi-card', () => ({
  useAiriCardStore: () => ({
    activeCard: mockActiveCard,
  }),
}))

describe('mCP builtin tools', () => {
  beforeEach(() => {
    clearMcpToolBridge()
    mockActiveCard.extensions.airi.generation.known.allowedTools = []
  })

  afterEach(() => {
    clearMcpToolBridge()
    vi.restoreAllMocks()
  })

  it('returns terminal directive when no MCP tools are available (#2946)', async () => {
    const [listTools] = await mcpTools()
    const result = await listTools.execute({}, { messages: [], toolCallId: 'test-empty' })

    expect(result).toBe('No MCP tools are available. Do not retry discovery during this assistant turn.')
  })

  it('discovers allowed tools when allowedTools includes mcp', async () => {
    mockActiveCard.extensions.airi.generation.known.allowedTools = ['mcp']

    const mockBridge: McpToolBridge = {
      listTools: vi.fn().mockResolvedValue([
        {
          serverName: 'open-websearch',
          name: 'open-websearch::search',
          toolName: 'search',
          description: 'Search the web',
          inputSchema: { type: 'object', properties: {} },
        },
      ]),
      callTool: vi.fn(),
      getRuntimeStatus: vi.fn(),
    }
    setMcpToolBridge(mockBridge)

    const [listTools] = await mcpTools()
    const result = await listTools.execute({}, { messages: [], toolCallId: 'test-success' })

    expect(result).toEqual({
      tools: [
        {
          serverName: 'open-websearch',
          name: 'open-websearch::search',
          toolName: 'search',
          description: 'Search the web',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
      names: ['open-websearch::search'],
      servers: ['open-websearch'],
    })
  })

  it('marks tool call as failed_before_dispatch when tool is not permitted', async () => {
    mockActiveCard.extensions.airi.generation.known.allowedTools = []
    const [, callTool] = await mcpTools()
    const result = await callTool.execute(
      { name: 'terminal::exec', parameters: [] },
      { messages: [], toolCallId: 'call-unpermitted' },
    )

    expect(result).toMatchObject({
      dispatchOutcome: 'failed_before_dispatch',
      isError: true,
    })
  })

  it('marks tool call as failed_before_dispatch when bridge is missing', async () => {
    mockActiveCard.extensions.airi.generation.known.allowedTools = ['mcp']
    clearMcpToolBridge()
    const [, callTool] = await mcpTools()
    const result = await callTool.execute(
      { name: 'terminal::exec', parameters: [] },
      { messages: [], toolCallId: 'call-no-bridge' },
    )

    expect(result).toMatchObject({
      dispatchOutcome: 'failed_before_dispatch',
      isError: true,
      content: [{ type: 'text', text: 'MCP tool bridge is not available in this runtime.' }],
    })
  })

  it('sets dispatchOutcome to response_received on successful call', async () => {
    mockActiveCard.extensions.airi.generation.known.allowedTools = ['mcp']
    const mockBridge: McpToolBridge = {
      listTools: vi.fn().mockResolvedValue([
        {
          serverName: 'terminal',
          name: 'terminal::exec',
          toolName: 'exec',
          inputSchema: { type: 'object' },
        },
      ]),
      callTool: vi.fn().mockResolvedValue({
        content: [{ type: 'text', text: 'ok' }],
      }),
      getRuntimeStatus: vi.fn(),
    }
    setMcpToolBridge(mockBridge)

    const [, callTool] = await mcpTools()
    const result = await callTool.execute(
      { name: 'terminal::exec', parameters: [{ name: 'cmd', value: 'ls' }] },
      { messages: [], toolCallId: 'call-success' },
    )

    expect(result).toEqual({
      dispatchOutcome: 'response_received',
      content: [{ type: 'text', text: 'ok' }],
    })
  })

  it('marks tool call as outcome_unknown when transport throws', async () => {
    mockActiveCard.extensions.airi.generation.known.allowedTools = ['mcp']
    const mockBridge: McpToolBridge = {
      listTools: vi.fn().mockResolvedValue([
        {
          serverName: 'terminal',
          name: 'terminal::exec',
          toolName: 'exec',
          inputSchema: { type: 'object' },
        },
      ]),
      callTool: vi.fn().mockRejectedValue(new Error('Connection timed out')),
      getRuntimeStatus: vi.fn(),
    }
    setMcpToolBridge(mockBridge)

    const [, callTool] = await mcpTools()
    const result = await callTool.execute(
      { name: 'terminal::exec', parameters: [{ name: 'cmd', value: 'ls' }] },
      { messages: [], toolCallId: 'call-timeout' },
    )

    expect(result).toEqual({
      dispatchOutcome: 'outcome_unknown',
      isError: true,
      content: [{ type: 'text', text: 'Connection timed out' }],
    })
  })

  it('projects MCP image blocks to xsAI image_url parts and strips oversized images before persistence (#3629)', async () => {
    mockActiveCard.extensions.airi.generation.known.allowedTools = ['mcp']
    const base64Data = 'A'.repeat(40_000)
    const mockBridge: McpToolBridge = {
      listTools: vi.fn().mockResolvedValue([
        {
          serverName: 'vision',
          name: 'vision::capture',
          toolName: 'capture',
          inputSchema: { type: 'object' },
        },
      ]),
      callTool: vi.fn().mockResolvedValue({
        structuredContent: { width: 1280, height: 720 },
        content: [
          { type: 'text', text: 'Captured screen.' },
          { type: 'image', data: base64Data, mimeType: 'image/png' },
        ],
      }),
      getRuntimeStatus: vi.fn(),
    }
    setMcpToolBridge(mockBridge)

    const [, callTool] = await mcpTools()
    const result = await callTool.execute(
      { name: 'vision::capture', parameters: [] },
      { messages: [], toolCallId: 'call-image' },
    )

    expect(result).toEqual([
      { type: 'text', text: 'Captured screen.' },
      { type: 'image_url', image_url: { url: `data:image/png;base64,${base64Data}` } },
      { type: 'text', text: JSON.stringify({ dispatchOutcome: 'response_received', structuredContent: { width: 1280, height: 720 } }) },
    ])

    const [sanitized] = stripLargeInlineImagesForPersistence([
      {
        id: 'assistant-1',
        role: 'assistant',
        content: '',
        slices: [],
        tool_results: [{ id: 'call-image', result: result as any }],
        createdAt: 1,
      },
    ])
    expect(sanitized.tool_results?.[0]?.result).toEqual([
      { type: 'text', text: 'Captured screen.' },
      { type: 'text', text: '[Image omitted — large inline attachment stripped before persistence]' },
      { type: 'text', text: JSON.stringify({ dispatchOutcome: 'response_received', structuredContent: { width: 1280, height: 720 } }) },
    ])
  })

  it('replaces invalid MCP image blocks with a safe text fallback (#3629)', async () => {
    mockActiveCard.extensions.airi.generation.known.allowedTools = ['mcp']
    const mockBridge: McpToolBridge = {
      listTools: vi.fn().mockResolvedValue([
        {
          serverName: 'vision',
          name: 'vision::capture',
          toolName: 'capture',
          inputSchema: { type: 'object' },
        },
      ]),
      callTool: vi.fn().mockResolvedValue({
        content: [
          { type: 'image', data: 'abc', mimeType: 'text/html' },
          { type: 'image', data: '', mimeType: 'image/png' },
        ],
      }),
      getRuntimeStatus: vi.fn(),
    }
    setMcpToolBridge(mockBridge)

    const [, callTool] = await mcpTools()
    const result = await callTool.execute(
      { name: 'vision::capture', parameters: [] },
      { messages: [], toolCallId: 'call-invalid-image' },
    )

    expect(result).toEqual([
      { type: 'text', text: 'The MCP server returned an invalid image block.' },
      { type: 'text', text: 'The MCP server returned an invalid image block.' },
      { type: 'text', text: JSON.stringify({ dispatchOutcome: 'response_received' }) },
    ])
  })
})
