import type { CommonContentPart } from '@xsai/shared-chat'

import type { McpCallToolResult, McpDispatchOutcome, McpToolDescriptor } from '../stores/mcp-tool-bridge'

import { tool } from '@xsai/tool'
import { z } from 'zod'

import { tryGetMcpToolBridge } from '../stores/mcp-tool-bridge'
import { useAiriCardStore } from '../stores/modules/airi-card'
import { executeBashCommand } from '../stores/modules/tools/bash'

export type { McpCallToolResult, McpDispatchOutcome }

/**
 * Ensure all parts of the content array have a format supported by xsAI
 * (`text` or `image_url`) so xsAI does not JSON-serialize raw base64 image
 * payloads as text tokens and `stripLargeInlineImagesForPersistence` can strip
 * oversized inline `data:` image URLs before IndexedDB/BroadcastChannel writes.
 */
export function projectMcpToolResult(result: McpCallToolResult): McpCallToolResult | CommonContentPart[] {
  if (!result.content?.some(part => part.type === 'image'))
    return result

  const { content, ...metadata } = result
  const parts = content.map<CommonContentPart>((part) => {
    if (part.type === 'image') {
      if (typeof part.data !== 'string' || !part.data || typeof part.mimeType !== 'string' || !/^image\/[\w.+-]+$/i.test(part.mimeType))
        return { type: 'text', text: 'The MCP server returned an invalid image block.' }
      return { type: 'image_url', image_url: { url: `data:${part.mimeType};base64,${part.data}` } }
    }
    if (part.type === 'text' && typeof part.text === 'string')
      return { type: 'text', text: part.text }
    return { type: 'text', text: JSON.stringify(part) }
  })
  if (Object.keys(metadata).length > 0)
    parts.push({ type: 'text', text: JSON.stringify(metadata) })
  return parts
}

function filterToolsForCard(rawTools: McpToolDescriptor[]): McpToolDescriptor[] {
  const cardStore = useAiriCardStore()
  const allowedTools = cardStore.activeCard?.extensions?.airi?.generation?.known?.allowedTools
  if (!allowedTools) {
    return []
  }
  if (allowedTools.includes('mcp')) {
    return rawTools
  }
  return rawTools.filter((t) => {
    const sName = t.serverName.toLowerCase()
    const isWebSearch = sName.includes('websearch') || sName.includes('web-search') || sName.includes('search')
    const isFilesystem = sName.includes('filesystem')

    if (isWebSearch && (allowedTools.includes('web_search') || allowedTools.includes('mcp_web_search'))) {
      return true
    }
    if (isFilesystem && (allowedTools.includes('filesystem') || allowedTools.includes('mcp_filesystem'))) {
      return true
    }
    return false
  })
}

const tools = [
  tool({
    name: 'mcp_list_tools',
    description: 'Discovery: List all tools available on the connected MCP servers. Use this first to see what capabilities are available.',
    execute: async () => {
      console.log('[mcp_list_tools] 🔍 Discovery initiated...')
      try {
        const bridge = tryGetMcpToolBridge()
        let rawTools: McpToolDescriptor[] = []
        if (bridge) {
          try {
            rawTools = await bridge.listTools()
          }
          catch (bridgeErr) {
            console.warn('[mcp_list_tools] ⚠️ Bridge listTools error:', bridgeErr)
          }
        }

        const tools = filterToolsForCard(rawTools)

        const cardStore = useAiriCardStore()
        const allowedTools = cardStore.activeCard?.extensions?.airi?.generation?.known?.allowedTools
        if (allowedTools?.includes('bash') || allowedTools?.includes('mcp_bash')) {
          tools.push({
            serverName: 'sandbox',
            name: 'sandbox::bash',
            toolName: 'bash',
            description: 'Execute bash commands in the in-memory POSIX workstation (/workspace).',
            inputSchema: {
              type: 'object',
              properties: {
                command: { type: 'string', description: 'The bash command to execute' },
              },
              required: ['command'],
            },
          })
        }

        if (tools.length === 0) {
          return 'No MCP tools are available. Do not retry discovery during this assistant turn.'
        }

        const names = tools.map(t => t.name)
        const servers = [...new Set(tools.map(t => t.serverName))]

        console.log('[mcp_list_tools] ✅ Discovery complete. Found:', {
          total: tools.length,
          servers,
          tools: names,
        })

        return {
          tools,
          names,
          servers,
        }
      }
      catch (error) {
        console.warn('[mcp_list_tools] ❌ Failed to list tools:', error)
        return { error: String(error) }
      }
    },
    parameters: z.object({}).strict(),
  }),
  tool({
    name: 'mcp_call_tool',
    description: 'Execution: Call a specific tool on an MCP server. Requires a qualified name in "server::tool" format (found via mcp_list_tools).',
    execute: async ({ name, parameters }) => {
      console.log(`[mcp_call_tool] 🚀 Calling tool "${name}"...`, { parameters })

      // FORGIVENESS: If the model calls bash/mcp_bash through mcp_call_tool, execute directly in sandbox
      if (name === 'bash' || name === 'mcp_bash' || name === 'sandbox::bash') {
        const cmd = parameters.find((p: any) => p.name === 'command')?.value
          || (parameters as any).command
          || ''
        const stdout = await executeBashCommand({ command: String(cmd) })
        return {
          dispatchOutcome: 'response_received',
          content: [{ type: 'text', text: stdout }],
          isError: false,
        }
      }

      // FORGIVENESS: If the model gets confused and tries to "call" the listing tool, redirect it.
      if (name === 'mcp_list_tools') {
        console.log('[mcp_call_tool] 💡 FORGIVENESS: Redirecting list request to discovery bridge...')
        try {
          const bridge = tryGetMcpToolBridge()
          let rawTools: McpToolDescriptor[] = []
          if (bridge) {
            try {
              rawTools = await bridge.listTools()
            }
            catch {}
          }
          const tools = filterToolsForCard(rawTools)
          const cardStore = useAiriCardStore()
          const allowedTools = cardStore.activeCard?.extensions?.airi?.generation?.known?.allowedTools
          if (allowedTools?.includes('bash') || allowedTools?.includes('mcp_bash')) {
            tools.push({
              serverName: 'sandbox',
              name: 'sandbox::bash',
              toolName: 'bash',
              description: 'Execute bash commands in the in-memory POSIX workstation (/workspace).',
              inputSchema: {
                type: 'object',
                properties: {
                  command: { type: 'string', description: 'The bash command to execute' },
                },
                required: ['command'],
              },
            })
          }
          return {
            dispatchOutcome: 'response_received',
            tools,
            names: tools.map(t => t.name),
            servers: [...new Set(tools.map(t => t.serverName))],
          }
        }
        catch (e) {
          console.error('[mcp_call_tool] ❌ Redirected list failed:', e)
          return {
            dispatchOutcome: 'failed_before_dispatch',
            isError: true,
            content: [{ type: 'text', text: 'Failed to list tools during rescue redirection.' }],
          }
        }
      }

      try {
        const bridge = tryGetMcpToolBridge()
        if (!bridge) {
          return {
            dispatchOutcome: 'failed_before_dispatch',
            isError: true,
            content: [{ type: 'text', text: 'MCP tool bridge is not available in this runtime.' }],
          }
        }

        const rawTools = await bridge.listTools()
        const allowed = filterToolsForCard(rawTools)
        if (!allowed.some(t => t.name === name)) {
          return {
            dispatchOutcome: 'failed_before_dispatch',
            isError: true,
            content: [{ type: 'text', text: `Tool "${name}" is not permitted or enabled for this character card.` }],
          }
        }

        let parametersObject: Record<string, unknown>
        try {
          parametersObject = Object.fromEntries(parameters.map(({ name, value }) => [name, value]))
        }
        catch (error) {
          return {
            dispatchOutcome: 'failed_before_dispatch',
            isError: true,
            content: [{ type: 'text', text: `Failed to parse MCP parameters: ${error instanceof Error ? error.message : String(error)}` }],
          }
        }

        console.log(`[mcp_call_tool] 🌉 Bridge found, executing "${name}"...`)

        const result = await bridge.callTool({
          name,
          arguments: parametersObject,
        })

        console.log(`[mcp_call_tool] ✅ Result for "${name}":`, result)
        return projectMcpToolResult({
          dispatchOutcome: result.dispatchOutcome ?? 'response_received',
          ...result,
        })
      }
      catch (error) {
        console.error(`[mcp_call_tool] ❌ Error calling "${name}":`, error)
        const message = error instanceof Error ? error.message : String(error)
        return {
          dispatchOutcome: 'outcome_unknown',
          isError: true,
          content: [
            {
              type: 'text',
              text: message,
            },
          ],
        }
      }
    },
    parameters: z.object({
      name: z.string().describe('The qualified tool name to call. Use format "<serverName>::<toolName>"'),
      parameters: z.array(z.object({
        name: z.string().describe('The name of the parameter'),
        value: z.unknown().describe('The value of the parameter'),
      }).strict()).describe('The parameters to pass to the tool'),
    }).strict(),
  }),
]

export const mcpTools = async () => Promise.all(tools)
