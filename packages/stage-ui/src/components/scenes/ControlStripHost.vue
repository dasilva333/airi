<script setup lang="ts">
import type { Live2DLipSync, Live2DLipSyncOptions } from '@proj-airi/model-driver-lipsync'
import type { Profile } from '@proj-airi/model-driver-lipsync/shared/wlipsync'
import type { TtsRequest } from '@proj-airi/pipelines-audio'
import type { SpeechProviderWithExtraOptions } from '@xsai-ext/providers/utils'
import type { UnElevenLabsOptions } from 'unspeech'

import type { EmotionPayload } from '../../constants/emotions'

import { useElectronWindowResizeStateEvent } from '@proj-airi/electron-vueuse'
import { createLive2DLipSync } from '@proj-airi/model-driver-lipsync'
import { wlipsyncProfile } from '@proj-airi/model-driver-lipsync/shared/wlipsync'
import { alignSpokenSentences, createPlaybackManager, createSpeechPipeline } from '@proj-airi/pipelines-audio'
import { debug, isStageTamagotchi } from '@proj-airi/stage-shared'
import { useLive2d } from '@proj-airi/stage-ui-live2d'
import { useMmd } from '@proj-airi/stage-ui-mmd'
import { useSpine } from '@proj-airi/stage-ui-spine'
import { useCustomVrmAnimationsStore, useModelStore } from '@proj-airi/stage-ui-three'
import { createQueue } from '@proj-airi/stream-kit'
import { useBroadcastChannel, useEventListener } from '@vueuse/core'
import { generateSpeech } from '@xsai/generate-speech'
import { storeToRefs } from 'pinia'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { toast } from 'vue-sonner'

import ControlStrip from '../scenarios/layout/ControlStrip.vue'
import RendererStage from './RendererStage.vue'

import { applyVoiceProfileEffects } from '../../composables/audio/audio-effects'
import { parseActor, useSpecialTokenQueue } from '../../composables/queues'
import { categorizeResponse } from '../../composables/response-categoriser'
import { containsExplicitActToken, normalizeStrideText, useAutonomousCues } from '../../composables/use-autonomous-cues'
import { useTurnPacing } from '../../composables/use-turn-pacing'
import { llmInferenceEndToken } from '../../constants'
import { EMOTION_EmotionMotionName_value, EmotionThinkMotionName } from '../../constants/emotions'
import { createSpeechAudioCacheKey, speechAudioCache } from '../../services/speech/audio-cache'
import { getSpeechBusContext, speechSegmentPlaybackEvent } from '../../services/speech/bus'
import { useAudioContext, useSpeakingStore } from '../../stores/audio'
import { useCadenceDeliveryStore } from '../../stores/cadence-delivery'
import { useChatOrchestratorStore } from '../../stores/chat'
import { useChatSessionStore } from '../../stores/chat/session-store'
import { DisplayModelFormat, useDisplayModelsStore } from '../../stores/display-models'
import { useModsServerChannelStore } from '../../stores/mods/api/channel-server'
import { useAiriCardStore } from '../../stores/modules'
import { useAutonomousArtistryStore } from '../../stores/modules/artistry-autonomous'
import { useConsciousnessStore } from '../../stores/modules/consciousness'
import { useDiscordStore } from '../../stores/modules/discord'
import { useSpeechStore } from '../../stores/modules/speech'
import { useSystemOneStore } from '../../stores/modules/system-one'
import { useTextToMotionStore } from '../../stores/modules/text-to-motion'
import { slugifyMotionCue } from '../../stores/modules/tools/motion'
import { useProvidersStore } from '../../stores/providers'
import { useSettings } from '../../stores/settings'
import { useSettingsControlStrip } from '../../stores/settings/control-strip'
import { useSettingsUserProfile } from '../../stores/settings/user-profile'
import { useSpeechRuntimeStore } from '../../stores/speech-runtime'
import { useStickersStore } from '../../stores/stickers'
import { logMemoryProbe } from '../../utils/memory-sentinel'
import { StageWidgetsContainer } from '../widgets'

withDefaults(defineProps<{
  paused?: boolean
  focusAt: { x: number, y: number }
  xOffset?: number | string
  yOffset?: number | string
  scale?: number
}>(), { paused: false, scale: 1 })

const emits = defineEmits<{
  (e: 'hitAreaHover', value: { name: string, x: number, y: number, hovered: boolean } | null): void
  (e: 'scaleChange', value: number): void
  (e: 'offsetChange', value: { x: number, y: number }): void
}>()

const state = defineModel<'pending' | 'loading' | 'mounted'>('state', { default: 'pending' })

// const transformersProvider = createTransformers({ embedWorkerURL })

const settingsStore = useSettings()
const {
  stageModelRenderer,
  stageModelSelected,
} = storeToRefs(settingsStore)
const { mouthOpenSize } = storeToRefs(useSpeakingStore())
const { audioContext } = useAudioContext()
const currentAudioSource = ref<AudioBufferSourceNode>()
const currentOutputGain = ref<GainNode>()
const isPlaybackSuppressed = ref(false)

const {
  onBeforeMessageComposed,
  onBeforeSend,
  onTokenLiteral,
  onTokenSpecial,
  onStreamEnd,
  onAssistantResponseEnd,
  onGenerationStopped,
  onReasoningChunk,
  onDynamicAsideCue,
} = useChatOrchestratorStore()
const chatHookCleanups: Array<() => void> = []
// WORKAROUND: clear previous handlers on unmount to avoid duplicate calls when this component remounts.
//             We keep per-hook disposers instead of wiping the global chat hooks to play nicely with
//             cross-window broadcast wiring.

const providersStore = useProvidersStore()
const consciousnessStore = useConsciousnessStore()
const live2dStore = useLive2d()
const vrmStore = useModelStore()
const customVrmAnimationsStore = useCustomVrmAnimationsStore()
const viewUpdateCleanups: Array<() => void> = []

// ACT-first motion generation: coalesce concurrent misses for the same cue
// so a repeated `motion="jumping jacks"` while generation is in flight
// attaches to one job instead of burning duplicate diffusion passes.
const actMotionInflight = new Map<string, Promise<void>>()

/**
 * Fire-and-forget synthesis for an unmatched ACT motion cue.
 * Gate: card must allowlist `generate_motion` (Kinetic pack) — same rule as
 * the `generate_motion` tool. Cache: slugified cue id reuses the saved
 * `custom-vrma:` library entry, so the second identical cue plays instantly.
 */
function generateActMotionInBackground(rawCue: string, durationSeconds?: number) {
  if (stageModelRenderer.value !== 'vrm') {
    debug('[Stage] ACT auto-gen skipped: stage renderer is not vrm:', stageModelRenderer.value)
    return
  }
  const allowed = activeCard.value?.extensions?.airi?.generation?.known?.allowedTools
  if (!allowed?.includes('generate_motion')) {
    console.warn('[Stage] ACT auto-gen skipped: card does not allowlist generate_motion. Check the card Tools tab (Kinetic pack).')
    return
  }
  const slug = slugifyMotionCue(rawCue)
  if (!slug) {
    debug('[Stage] ACT auto-gen skipped: empty slug for cue:', rawCue)
    return
  }
  // `motion="stop"` is the stage stop sentinel, not a generatable motion.
  if (slug === 'stop' || slug === '__stop__') {
    vrmStore.triggerMotion('__STOP__')
    return
  }
  const existing = customVrmAnimationsStore.animationOptions.find(opt =>
    opt.value === slug
    || opt.label === slug
    || opt.value === `custom-vrma:${slug}`,
  )
  if (existing) {
    debug('[Stage] ACT auto-gen cache hit (no regen):', { cue: rawCue, slug })
    return
  }
  if (actMotionInflight.has(slug)) {
    debug('[Stage] ACT auto-gen already in flight:', { cue: rawCue, slug })
    return
  }

  const job = (async () => {
    try {
      await customVrmAnimationsStore.loadCustomAnimations()
      const cached = customVrmAnimationsStore.animationOptions.find(opt =>
        opt.value === slug
        || opt.label === slug
        || opt.value === `custom-vrma:${slug}`,
      )
      if (cached) {
        debug('[Stage] ACT auto-gen cache hit after load (no regen):', { cue: rawCue, slug })
        vrmStore.triggerMotion(cached.value)
        return
      }
      debug('[Stage] ACT auto-generating motion:', { cue: rawCue, slug })
      toast.info(`Generating motion "${slug.replace(/_/g, ' ')}"…`)
      const textToMotionStore = useTextToMotionStore()
      const outputLength = durationSeconds && durationSeconds > 0
        ? Math.min(Math.round(durationSeconds * 20), 196)
        : undefined
      const result = await textToMotionStore.generateMotion(rawCue.trim(), { format: 'vrma', outputLength })
      if (!result?.buffer) {
        console.warn('[Stage] ACT auto-gen failed: empty motion buffer for cue:', rawCue)
        return
      }
      // Play immediately via blob URL (same pattern as the Motion Studio
      // playground) so there is no library-index race, then save for reuse.
      const blob = new Blob([result.buffer.buffer as ArrayBuffer], { type: 'model/gltf-binary' })
      const blobUrl = URL.createObjectURL(blob)
      vrmStore.triggerMotion(blobUrl)
      result.fileName = `${slug}.vrma`
      const key = await textToMotionStore.saveResultToLibrary(
        result,
        file => customVrmAnimationsStore.addCustomAnimation(file),
      )
      debug('[Stage] ACT auto-generated motion ready:', { cue: rawCue, slug, key })
      toast.success(`Motion "${slug.replace(/_/g, ' ')}" playing on stage!`)
    }
    catch (err) {
      console.error('[Stage] ACT auto-generate motion failed:', { cue: rawCue, err })
      toast.error(`Motion generation failed: ${err instanceof Error ? err.message : String(err)}`)
    }
    finally {
      actMotionInflight.delete(slug)
    }
  })()
  actMotionInflight.set(slug, job)
}

// Caption + Presentation broadcast channels
interface CaptionSegment { text: string, color: string, actorId: string, isActive?: boolean }
type CaptionChannelEvent
  = | { type: 'caption-speaker', text: string }
    | { type: 'caption-assistant', segments: CaptionSegment[] }
// NOTICE: do NOT add 'caption-speaker' or user speech to captions. This is intentionally AI-only.
const { post: postCaption } = useBroadcastChannel<CaptionChannelEvent, CaptionChannelEvent>({ name: 'airi-caption-overlay' })

// NOTICE: Secondary broadcast channel to listen for turn-resets (user messages)
// This is a hardware-level fix because the 'airi-caption-overlay' empty string reset was failing.
const { data: sessionUpdate } = useBroadcastChannel<any, any>({ name: 'airi-chat-stream' })

const actorColors = new Map<string, string>()
const parserActorId = ref<string>('default')
const playbackActorId = ref<string>('default')

function getActorColor(id: string): string {
  try {
    const cardStore = useAiriCardStore()
    const activeCard = cardStore.activeCard
    const assets = activeCard?.extensions?.airi?.visual_assets
    if (assets && assets[id]?.textColor) {
      return assets[id].textColor
    }
  }
  catch (e) {
    // Pinia not initialized
  }

  if (!actorColors.has(id)) {
    // Generate a stable, vibrant HSL color from the actor ID
    let hash = 0
    for (let i = 0; i < id.length; i++) {
      hash = id.charCodeAt(i) + ((hash << 5) - hash)
    }

    const h = Math.abs(hash) % 360
    // We lock saturation and lightness into high ranges (90-100% sat, 70-80% light)
    // This ensures the text is always bright, punchy, and readable against dark backgrounds.
    const s = 90 + (Math.abs(hash >> 8) % 10)
    const l = 70 + (Math.abs(hash >> 16) % 10)

    const color = `hsl(${h}, ${s}%, ${l}%)`
    actorColors.set(id, color)
    debug(`[CaptionDebug] Assigned vibrant stable color to actor "${id}":`, color)
  }
  return actorColors.get(id)!
}

const assistantCaptionSegments = ref<CaptionSegment[]>([])

type PresentEvent
  = | { type: 'assistant-reset' }
    | { type: 'assistant-append', text: string }
const { post: postPresent } = useBroadcastChannel<PresentEvent, PresentEvent>({ name: 'airi-chat-present' })

viewUpdateCleanups.push(live2dStore.onShouldUpdateView((reason) => {
  // Live2D models already handle their own reload path inside the scene package.
  // We just sync the reason to the stage-model store for UI observability.
  if (reason)
    settingsStore.lastReloadReason = reason
}))

viewUpdateCleanups.push(vrmStore.onShouldUpdateView((reason) => {
  // VRM reloads are driven by modelSrc changes after updateStageModel().
  void settingsStore.updateStageModel(reason || 'vrm store update')
}))

const audioAnalyser = ref<AnalyserNode>()
const nowSpeaking = ref(false)
const lipSyncStarted = ref(false)
const lipSyncLoopId = ref<number>()
const live2dLipSync = ref<Live2DLipSync>()
const live2dLipSyncOptions: Live2DLipSyncOptions = { mouthUpdateIntervalMs: 50, mouthLerpWindowMs: 50 }

const isSpeechIntentActive = ref(false)

// Broadcast speaking state (mouthOpenSize, nowSpeaking, intentActive) to other windows (e.g., actor.vue)
interface SpeakingState {
  mouthOpenSize: number
  nowSpeaking: boolean
  intentActive?: boolean
}
const { post: postSpeakingState } = useBroadcastChannel<SpeakingState, SpeakingState>({ name: 'airi-speaking-state' })

watch([mouthOpenSize, nowSpeaking, isSpeechIntentActive], ([mouth, speaking, intent]) => {
  postSpeakingState({ mouthOpenSize: mouth, nowSpeaking: speaking, intentActive: intent })
})

const cardStore = useAiriCardStore()
const { activeCard } = storeToRefs(cardStore)
const speechStore = useSpeechStore()
const { ssmlEnabled, activeSpeechProvider, activeSpeechModel, activeSpeechVoice, activeSpeechVoiceId, pitch, outputVolume, speechEnabled } = storeToRefs(speechStore)

// Master speaker volume: live-follows the Voice & Audio panel slider so
// mid-utterance drags take effect on the currently playing item.
watch(outputVolume, (volume) => {
  const gain = currentOutputGain.value
  if (gain)
    gain.gain.setTargetAtTime(Math.max(0, Math.min(1, volume ?? 1)), audioContext.currentTime, 0.02)
})
const { activeProvider: activeChatProvider } = storeToRefs(consciousnessStore)
const activeCardId = computed(() => activeCard.value?.name ?? 'default')
const speechRuntimeStore = useSpeechRuntimeStore()
const cadenceDeliveryStore = useCadenceDeliveryStore()
const systemOneStore = useSystemOneStore()
const discordStore = useDiscordStore()
const artistryAutonomousStore = useAutonomousArtistryStore()
const displayModelsStore = useDisplayModelsStore()

const resizeStateEventName = useElectronWindowResizeStateEvent()
const isWindowResizing = ref(false)
// NOTICE: Structural desktop-vs-web host branching MUST include compile-time `isStageTamagotchi()`.
// Relying solely on runtime `window.electron` causes the desktop Control Strip window to fall
// back to web-mode `<RendererStage>` if a dev reload hits while preload is missing or rebuilding,
// rendering a miniature actor stage inside the 48px strip window. Keep `hasElectronBridge` strictly
// for Electron IPC guards.
const hasElectronBridge = computed(() => typeof window !== 'undefined' && !!(window as any).electron)
const isElectronHost = computed(() => isStageTamagotchi() || hasElectronBridge.value)
function handleResizeStateChange(event: Event) {
  const customEvent = event as CustomEvent<{ active?: boolean }>
  isWindowResizing.value = !!customEvent.detail?.active
}

useEventListener(typeof window !== 'undefined' ? window : null, 'vrm-node-visibility-toggle', (e: Event) => {
  const customEvent = e as CustomEvent<{ uuid: string, node: any }>
  const node = customEvent.detail.node
  if (!node)
    return
  node.visible = !node.visible
  vrmStore.setMeshVisibility(node.name || '', node.visible)
})

const { currentMotion } = storeToRefs(live2dStore)

const activeModelMetadata = computed(() => {
  return displayModelsStore.displayModels.find(m => m.id === stageModelSelected.value)
})

watch(activeModelMetadata, (model) => {
  if (model) {
    const motionMap: Record<string, string> = {}
    if (model.motionCapabilities) {
      for (const m of model.motionCapabilities) {
        if (m.label)
          motionMap[m.rawKey] = m.label
      }
    }
    const emotionMap: Record<string, string> = {}
    if (model.expressionCapabilities) {
      for (const e of model.expressionCapabilities) {
        if (e.label && e.label !== e.rawKey)
          emotionMap[e.rawKey] = e.label
      }
    }
    live2dStore.motionMap = motionMap
    live2dStore.emotionMappings = emotionMap
    debug('[Stage Host] Synced active model mappings to live2dStore:', {
      emotions: Object.keys(emotionMap).length,
      motions: Object.keys(motionMap).length,
    })
  }
}, { deep: true, immediate: true })

// Animation scheduling has been decoupled

const controlStripStore = useSettingsControlStrip()
const { stageMateEnabled } = storeToRefs(controlStripStore)

const emotionsQueue = createQueue<EmotionPayload>({
  handlers: [
    async (ctx) => {
      const emotionName = ctx.data.name
      const intensity = ctx.data.intensity
      const duration = ctx.data.duration

      // Forward ACT emotion cues to Stage-Mate sidecar if enabled
      if (stageMateEnabled.value && hasElectronBridge.value) {
        import('@proj-airi/electron-vueuse').then(({ useElectronEventaInvoke }) => {
          import('@proj-airi/stage-shared').then(({ electronStageMateTriggerExpression }) => {
            const triggerExpr = useElectronEventaInvoke(electronStageMateTriggerExpression)
            triggerExpr({ name: emotionName, weight: intensity, durationMs: (duration ?? 2.5) * 1000 })
          })
        }).catch(() => {})
      }

      if (stageModelRenderer.value === 'vrm') {
        debug('[Stage] VRM emotion/motion processing (standalone window active):', { name: emotionName, intensity: ctx.data.intensity, duration })
        if (emotionName === 'fire' || emotionName === 'electric' || emotionName === 'magic' || emotionName === 'verdant') {
          vrmStore.triggerVfx(emotionName, duration ?? 4.0)
        }

        const matchedOption = customVrmAnimationsStore.animationOptions.find(opt =>
          opt.value === emotionName
          || opt.label === emotionName
          || opt.value === `custom-vrma:${emotionName}`,
        )

        if (matchedOption) {
          vrmStore.triggerMotion(matchedOption.value)
        }
        else if (ctx.data.kind === 'motion' || (ctx.data.kind !== 'emotion' && (emotionName.includes(' ') || (emotionName.length > 15 && !['star_eyes', 'cat_mouth', 'small_x_eyes', 'arrow_eyes', 'shocked_eyes'].includes(emotionName))))) {
          // NOTICE: Unmatched kinetic/motion cues (e.g. LLM-hallucinated motions like "wiggle ears", "presses paw to glass", "tilt head thoughtfully")
          // must NEVER fall through to vrmStore.triggerEmotion — treating them as facial morphs causes ThreeScene warnings
          // and prematurely clears active expression reset timeouts.
          // ACT-first generation: when the card allowlists `generate_motion`, synthesize the
          // missing cue via the Text-to-Motion pipeline and play it on arrival (late trigger
          // while speech continues). Repeat cues hit the saved library entry by slugified id.
          debug('[Stage] Unmatched VRM motion cue, attempting ACT-first generation:', emotionName)
          generateActMotionInBackground(emotionName, ctx.data.duration)
        }
        else {
          vrmStore.triggerEmotion(emotionName, ctx.data.intensity)
        }
      }
      else if (stageModelRenderer.value === 'live2d') {
        const emotionName = ctx.data.name
        const intensity = ctx.data.intensity
        debug('[Stage] Live2D emotion processing:', { name: emotionName, intensity, duration })

        // Delegate to store (handles mappings, name-matched fallbacks, and robust resets)
        const triggered = live2dStore.triggerEmotion(emotionName, intensity, duration)
        if (!triggered) {
          // Final fallback: try motion mapping
          const motionGroup = (EMOTION_EmotionMotionName_value as any)[emotionName]
          if (motionGroup) {
            live2dStore.triggerMotion(motionGroup)
            currentMotion.value = { group: motionGroup }
          }
          else {
            // New fallback: try to find motion by name in availableMotions (Ground Truth)
            const displayModelId = (activeCard.value as any)?.extensions?.airi?.modules?.displayModelId
            const activeModel = displayModelId ? displayModelsStore.displayModels.find(m => m.id === displayModelId) : null
            const motionCapabilities = activeModel?.motionCapabilities || []

            // Normalize helper for robust key matching across dynamic suffixes/directories
            const normalize = (s: string) =>
              s.split(/[\\/]/).pop()?.replace(/_File_\d+/gi, '').replace(/\.(motion3\.)?json$/i, '').replace(/^(motions?|expressions?)[_-]/i, '').toLowerCase() || s.toLowerCase()

            const normEmotion = normalize(emotionName)
            debug('[Stage Debug] looking up motion mapping:', {
              emotionName,
              normEmotion,
              activeCardName: activeCard.value?.name,
              motionCapabilitiesCount: motionCapabilities.length,
              availableMotions: live2dStore.availableMotions.map((m: any) => ({
                motionName: m.motionName,
                fileName: m.fileName,
                name: m.fileName.split('/').pop(),
              })),
            })
            const matchedMotion = live2dStore.availableMotions.find((m: any) => {
              const name = m.fileName.split('/').pop() || m.fileName
              const cleanName = name.replace('.motion3.json', '').replace('.json', '')

              const mNorm = normalize(m.fileName)
              let mappedName: string | undefined
              for (const cap of motionCapabilities) {
                if (normalize(cap.rawKey) === mNorm) {
                  mappedName = cap.label
                  break
                }
              }

              const normName = normalize(name)
              const normClean = normalize(cleanName)
              const normMapped = mappedName ? normalize(mappedName) : undefined

              return normName === normEmotion
                || normalize(m.fileName) === normEmotion
                || normClean === normEmotion
                || normMapped === normEmotion
            })
            if (matchedMotion) {
              live2dStore.triggerMotion(matchedMotion.motionName, matchedMotion.motionIndex)
              currentMotion.value = { group: matchedMotion.motionName, index: matchedMotion.motionIndex }
              debug('[Stage] Triggered Live2D motion from dropdown name:', emotionName)
            }
            else {
              debug('[Stage] No Live2D explicit mapping, name match, or motion found for:', emotionName, {
                availableExpressions: live2dStore.availableExpressions.map(e => ({ name: e.name, fileName: e.fileName })),
                emotionMappings: live2dStore.emotionMappings,
                availableMotions: live2dStore.availableMotions.map(m => m.fileName),
                motionCapabilitiesCount: motionCapabilities.length,
              })
            }
          }
        }
      }
      else if (stageModelRenderer.value === 'spine') {
        const emotionName = ctx.data.name
        const intensity = ctx.data.intensity
        debug('[Stage] Spine emotion/motion processing:', { name: emotionName, intensity })
        const spineStore = useSpine()

        const match = emotionName.match(/^(.+?)\s*\[(.+?)\]$/)
        if (match) {
          const variant = match[1].trim()
          const skin = match[2].trim()
          spineStore.selectVariantAndSkin(variant, skin)
        }
        else if (spineStore.availableVariants.some(v => v.name === emotionName)) {
          spineStore.selectVariantAndSkin(emotionName, 'default')
        }
        else {
          spineStore.playOneShotAnimation(emotionName, false)
        }
      }
      else if (stageModelRenderer.value === 'mmd') {
        const emotionName = ctx.data.name
        const intensity = ctx.data.intensity
        debug('[Stage] MMD emotion/motion processing:', { name: emotionName, intensity })

        const mmdStore = useMmd()

        // 1. Check if it's a motion (fuzzy match without .vmd)
        const matchedMotion = mmdStore.availableMotions.find((m) => {
          const cleanName = m.replace('.vmd', '')
          return m === emotionName || cleanName === emotionName
        })

        if (matchedMotion) {
          mmdStore.currentMotion = matchedMotion
          debug('[Stage] Triggered MMD motion:', matchedMotion)
        }
        else {
          // 2. It's an expression (morph)
          // The LLM might emit the MAPPED name. We need to find the RAW name!
          const mappings = mmdStore.morphMappings || {}
          let rawMorphName = emotionName

          // Reverse lookup in mappings (raw -> mapped)
          for (const [raw, mapped] of Object.entries(mappings)) {
            if (mapped === emotionName) {
              rawMorphName = raw
              break
            }
          }

          mmdStore.previewExpression = rawMorphName
          debug('[Stage] Triggered MMD expression:', rawMorphName)
        }
      }
    },
  ],
})

const specialTokenQueue = useSpecialTokenQueue(emotionsQueue)
specialTokenQueue.onHandlerEvent('emotion', (emotion) => {
  debug('[Stage] Emotion token detected:', emotion)
})
specialTokenQueue.onHandlerEvent('delay', (delay) => {
  debug('[Stage] Delay token detected:', delay)
})
specialTokenQueue.onHandlerEvent('actor', (actorId: any) => {
  // NOTICE: Parser-level actor events fire for EVERY ACTOR token during streaming —
  // both the ones about to speak and the ones still queued. Writing the model here
  // pre-speech settles the stage on the LAST-token actor seconds before their audio
  // starts, which clobbers whoever is currently speaking. The playback-level handler
  // (playFunction, ~line 590) is the authoritative speaker moment and fires
  // activateConcept sequenced with audio; this handler only tracks the parsed actor
  // for caption-color hints. See docs/design-fix-actor-stage-desync.md (v4, Leg 1).
  debug('[Stage] Actor swap token detected (parser):', actorId)
  parserActorId.value = actorId
})
specialTokenQueue.onHandlerEvent('sticker', (payload: any) => {
  debug('[Stage] Sticker token detected in queue:', payload)
  try {
    const stickersStore = useStickersStore()
    if (payload.surface === 'widget' || payload.surface === 'both') {
      void stickersStore.slapSticker(payload.id, { weight: payload.weight, pos: payload.pos })
    }
    else if (payload.surface === 'chat') {
      void stickersStore.spawnSticker(payload.id)
    }
  }
  catch (err) {
    debug('[Stage] Failed to execute sticker token:', err)
  }
})

// Play special token: delay or emotion
function playSpecialToken(special: string) {
  debug('[Stage] Enqueueing special token:', special)
  specialTokenQueue.enqueue(special)
}

interface HeldAutonomousCue {
  id: string
  sentence: string
  norm: string
  rawKey: string
  token?: string
  intensity?: number
  status: 'held' | 'applied' | 'dropped'
  createdAt: number
}

function emitAutonomousSpecialToken(rawKey: string, intensity?: number) {
  if (intensity !== undefined && intensity !== null) {
    playSpecialToken(`<|ACT:{"emotion":{"name":"${rawKey}","intensity":${intensity}}}|>`)
  }
  else {
    playSpecialToken(`<|ACT:emotion="${rawKey}"|>`)
  }
}

const heldAutonomousCues = ref<HeldAutonomousCue[]>([])
const playedStrideNorms = ref<Set<string>>(new Set())

function resetHeldAutonomousCues() {
  heldAutonomousCues.value = []
  playedStrideNorms.value.clear()
}

function releaseAutonomousCue(text: string) {
  if (!text?.trim())
    return
  const norm = normalizeStrideText(text)
  if (!norm)
    return
  playedStrideNorms.value.add(norm)

  const held = heldAutonomousCues.value.filter(c => c.status === 'held')
  if (held.length === 0)
    return

  const match = held.find(c => c.norm && (norm.includes(c.norm) || c.norm.includes(norm)))
  if (match) {
    match.status = 'applied'
    console.log('[AutonomousCues:Playback] Releasing held cue on speech start:', {
      rawKey: match.rawKey,
      token: match.token,
      intensity: match.intensity,
      sentence: match.sentence,
      matchedText: text.slice(0, 60),
    })
    emitAutonomousSpecialToken(match.rawKey, match.intensity)
  }
}

function resolveActorModelId(actorId?: string | null): string | null {
  const card = activeCard.value
  const fallbackModelId = (card as any)?.extensions?.airi?.modules?.displayModelId || null

  if (!actorId || actorId === 'default') {
    return fallbackModelId
  }

  const airiExt = (card as any)?.extensions?.airi
  const visualAssets = airiExt?.visual_assets || {}
  const cardModules = airiExt?.modules || {}

  // 1. Check visual_assets[actorId].manifestation.modelId
  const asset = visualAssets[actorId] || cardModules[actorId]
  const manifestationModelId = asset?.manifestation?.modelId

  if (manifestationModelId && manifestationModelId !== 'inherit') {
    return manifestationModelId
  }

  // 2. Fallback to modules.displayModelId
  return fallbackModelId
}

function resolveActorModel(actorId?: string | null) {
  const modelId = resolveActorModelId(actorId)
  const model = modelId ? displayModelsStore.displayModels.find(m => m.id === modelId) : null
  return {
    modelId,
    expressionCapabilities: model?.expressionCapabilities || [],
    motionCapabilities: model?.motionCapabilities || [],
  }
}

const autoCuesAutoMode = ref<boolean | null>(true)

const autonomousCues = useAutonomousCues({
  activeCard: computed(() => activeCard.value),
  activeModelId: computed(() => resolveActorModelId(parserActorId.value)),
  currentActorId: computed(() => parserActorId.value),
  autoMode: computed(() => autoCuesAutoMode.value ?? undefined),
  expressionCapabilities: computed(() => resolveActorModel(parserActorId.value).expressionCapabilities),
  motionCapabilities: computed(() => resolveActorModel(parserActorId.value).motionCapabilities),
  resolveActorModel,
  actuateEmotion: (rawKey, meta) => {
    debug('[Stage] Autonomous System-1 cue firing (evaporates):', { rawKey, meta })

    // If speech provider is noop (silent / text-only) or playback suppressed, actuate immediately
    if (activeSpeechProvider.value === 'speech-noop' || isPlaybackSuppressed.value) {
      emitAutonomousSpecialToken(rawKey, meta?.intensity)
      return
    }

    const sentence = meta?.sentence || ''
    const norm = normalizeStrideText(sentence)

    if (norm && playedStrideNorms.value.has(norm)) {
      if (nowSpeaking.value) {
        console.log('[AutonomousCues:Playback] Cue arrived during active speech: firing immediately:', { rawKey, token: meta?.token, intensity: meta?.intensity, sentence })
        emitAutonomousSpecialToken(rawKey, meta?.intensity)
        return
      }
      console.log('[AutonomousCues:Playback] Cue arrived after speech slice ended (dropped):', { rawKey, token: meta?.token, sentence })
      return
    }

    heldAutonomousCues.value.push({
      id: `cue-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sentence,
      norm,
      rawKey,
      token: meta?.token,
      intensity: meta?.intensity,
      status: 'held',
      createdAt: Date.now(),
    })
    console.log('[AutonomousCues:Playback] Held Autonomous System-1 cue until speech playback:', { rawKey, token: meta?.token, intensity: meta?.intensity, sentence, norm })
  },
})

const modsServer = useModsServerChannelStore()

function processMarkers(content: string) {
  const markers = content.match(/<\|(?:ACT|DELAY|ACTOR|STICKER)[^\r\n]*?(?:\|>|>)/gi)
  if (markers) {
    debug('[Stage] Markers detected:', markers)
    for (const marker of markers) {
      playSpecialToken(marker)
    }
  }
}

// NOTICE: These modsServer listeners exist ONLY for external plugin/mod messages
// that bypass the normal chat orchestrator pipeline. Messages originating from
// the local chatOrchestrator are ALREADY processed token-by-token via the
// speechPipeline's onTokenSpecial hook. Blindly re-processing them here caused
// every ACT/DELAY/ACTOR token to execute TWICE — once during streaming and again
// when the full message was broadcast via the context bridge. The
// `stage-tamagotchi` and `stage-web` flags let us identify and skip local messages.
const modsServerCleanups: Array<() => void> = []

modsServerCleanups.push(modsServer.onEvent('output:gen-ai:chat:message', (event) => {
  // Skip messages that originated from this app's own chat pipeline
  if (event.data?.['stage-tamagotchi'] || event.data?.['stage-web']) {
    return
  }

  debug('[Stage] Received external message:', event.data)
  if (typeof event.data?.message?.content === 'string') {
    processMarkers(event.data.message.content)
  }
}))

modsServerCleanups.push(modsServer.onEvent('input:text', (event) => {
  // Skip messages that originated from this app's own input pipeline
  if (event.data?.['stage-tamagotchi'] || event.data?.['stage-web']) {
    return
  }

  debug('[Stage] Received external input:', event.data)
  if (event.data?.text) {
    processMarkers(event.data.text)
  }
}))

let currentChatIntent: ReturnType<typeof speechRuntimeStore.openIntent> | null = null
const currentChatIntentReceivedLiteral = ref(false)

const lipSyncNode = ref<AudioNode>()

if (typeof window !== 'undefined') {
  (window as any).testEmotion = (emotion: string) => {
    debug('[DEBUG] Manually triggering emotion:', emotion)
    processMarkers(`<|ACT:{"emotion":"${emotion}"}|>`)
  }

  (window as any).listExpressions = () => {
    debug('[DEBUG] Available Expressions: []')
    return []
  }

  (window as any).setRawExpression = (name: string, value: number) => {
    debug('[DEBUG] Setting raw expression (3s reset):', name, value)
  }

  (window as any).setPersistentExpression = (name: string, value: number) => {
    debug('[DEBUG] Setting persistent expression (NO reset):', name, value)
  }

  (window as any).stopAnimations = () => {
    debug('[DEBUG] Stopping all animations')
  }

  (window as any).testMarker = (content: string) => {
    debug('[DEBUG] Manually testing marker:', content)
    playSpecialToken(content)
  }

  (window as any).setAutoCuesMode = (enabled: boolean) => {
    autoCuesAutoMode.value = enabled
    console.log('[AutonomousCues] autoMode manually set to:', enabled)
  }

  ;(window as any).simulateAssistant = (content: string) => {
    debug('[DEBUG] Simulating assistant response:', content)

    const intent = ensureSpeechIntent()

    // Split content into markers and text segments
    const parts = content.split(/(<\|(?:ACT|DELAY|ACTOR|STICKER)[^\r\n]*?(?:\|>|>))/gi)
    for (const part of parts) {
      if (!part)
        continue
      if (part.startsWith('<|')) {
        intent.writeSpecial(part)
      }
      else {
        intent.writeLiteral(part)
      }
    }
    intent.writeFlush()
    intent.end()
    currentChatIntent = null
  }

  ;(window as any).simulateStreamingAssistant = async (content: string, delayMs = 100) => {
    debug('[DEBUG] Simulating streaming assistant response:', content, 'with delay:', delayMs)

    const intent = ensureSpeechIntent()
    if (!intent)
      return

    const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

    // Split content into markers and text segments
    const parts = content.split(/(<\|(?:ACT|DELAY|ACTOR|STICKER)[^\r\n]*?(?:\|>|>))/gi)
    for (const part of parts) {
      if (!part)
        continue
      if (part.startsWith('<|')) {
        intent.writeSpecial(part)
      }
      else {
        // Stream text chunk by chunk to simulate token streaming
        const chunks = part.match(/[^ ]+ ?/g) || [part]
        for (const chunk of chunks) {
          intent.writeLiteral(chunk)
          await sleep(delayMs)
        }
      }
      await sleep(delayMs)
    }
    intent.writeFlush()
    intent.end()
    currentChatIntent = null
  }
}

async function resampleAudioBuffer(audioBuffer: AudioBuffer, targetSampleRate: number): Promise<AudioBuffer> {
  const offlineCtx = new OfflineAudioContext(
    audioBuffer.numberOfChannels,
    Math.round(audioBuffer.duration * targetSampleRate),
    targetSampleRate,
  )
  const bufferSource = offlineCtx.createBufferSource()
  bufferSource.buffer = audioBuffer
  bufferSource.connect(offlineCtx.destination)
  bufferSource.start()
  return await offlineCtx.startRendering()
}

function float32ToPcm16(float32Array: Float32Array): Int16Array {
  const pcm16 = new Int16Array(float32Array.length)
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]))
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF
  }
  return pcm16
}

async function streamAudioToDiscordVoice(audioBuffer: AudioBuffer) {
  try {
    const resampled = await resampleAudioBuffer(audioBuffer, 24000)
    const float32 = resampled.getChannelData(0)
    const pcm16 = float32ToPcm16(float32)
    const bytes = new Uint8Array(pcm16.buffer)
    let binary = ''
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i])
    }
    const base64 = btoa(binary)
    ;(window as any).electron?.ipcRenderer?.send('gemini-audio-chunk', base64)
  }
  catch (err) {
    console.error('[Stage:Playback] Failed to stream audio to Discord voice channel:', err)
  }
}

let scheduledPlaybackEndTime = 0

async function playFunction(item: Parameters<Parameters<typeof createPlaybackManager<AudioBuffer>>[0]['play']>[0], signal: AbortSignal): Promise<void> {
  // Conversational Cadence: hold answer playback behind bubble reveals.
  // Intents without an armed cadence turn pass through untouched, preserving
  // eager streaming for normal turns and pacing fillers.
  const cadenceGate = await cadenceDeliveryStore.gatePlaybackItem(item.intentId, item.segmentId, signal)
  if (cadenceGate === 'aborted' || signal.aborted)
    return

  if (!audioContext)
    return

  if (item.special) {
    const actorId = parseActor(item.special)
    if (actorId) {
      debug('[Stage:Playback] Actor swap token reached playback, activating concept:', actorId)

      playbackActorId.value = actorId

      // Trigger concept activation
      void artistryAutonomousStore.activateConcept(actorId)

      // Update the global speechStore settings so voice indicators, pitch, rate, etc. update precisely on speaking start
      const resolvedSpeech = artistryAutonomousStore.resolveSpeechConfigForActor(actorId)
      if (resolvedSpeech) {
        if (resolvedSpeech.provider)
          speechStore.activeSpeechProvider = resolvedSpeech.provider
        if (resolvedSpeech.model)
          speechStore.activeSpeechModel = resolvedSpeech.model
        if (resolvedSpeech.voiceId)
          speechStore.activeSpeechVoiceId = resolvedSpeech.voiceId
      }
    }
  }

  if (!item.audio)
    return

  // Ensure audio context is resumed (browsers suspend it by default until user interaction)
  if (audioContext.state === 'suspended') {
    try {
      await audioContext.resume()
    }
    catch {
      return
    }
  }

  const source = audioContext.createBufferSource()
  currentAudioSource.value = source
  source.buffer = item.audio

  let lastNode: AudioNode = source
  let effectsCleanup: (() => void) | undefined

  let provider = activeSpeechProvider.value
  let voice = activeSpeechVoice.value
  if (activeSpeechVoiceId.value && (voice?.id !== activeSpeechVoiceId.value || voice?.provider !== provider)) {
    voice = {
      id: activeSpeechVoiceId.value,
      name: activeSpeechVoiceId.value,
      provider,
      languages: [{ code: speechStore.selectedLanguage || 'en-US', title: '' }],
    }
  }
  const pitchVal = speechStore.pitch
  const rateVal = speechStore.rate

  if (item.actorId) {
    const resolvedSpeech = artistryAutonomousStore.resolveSpeechConfigForActor(item.actorId)
    if (resolvedSpeech) {
      provider = resolvedSpeech.provider || provider
      if (resolvedSpeech.voiceId) {
        const baseVoices = speechStore.getVoicesForProvider(provider)
        const found = baseVoices.find(v => v.id === resolvedSpeech.voiceId)
        if (found) {
          voice = found
        }
        else {
          voice = {
            id: resolvedSpeech.voiceId,
            name: resolvedSpeech.voiceId,
            provider,
            languages: [{ code: 'en', title: 'English' }],
          }
        }
      }
    }
  }

  if (provider === 'virtual-audio-studio' && voice) {
    const profile = speechStore.savedVoiceProfiles.find(p => p.id === voice.id || p.name === voice.id)
    if (profile) {
      const effectsResult = applyVoiceProfileEffects(audioContext, source, profile.effects)
      lastNode = effectsResult.lastNode
      effectsCleanup = effectsResult.cleanup
    }
  }
  else if (provider === 'kokoro-local') {
    // Apply pitch & rate adjustments via playbackRate for Kokoro Local
    const pitchFactor = 1 + (pitchVal / 100) * 0.5
    const speedFactor = rateVal || 1.0
    source.playbackRate.value = speedFactor * pitchFactor
  }

  // Master speaker volume (Voice & Audio panel). Taps below stay pre-gain
  // so analysers and lip-sync keep running at 0% per the panel copy.
  const outputGain = audioContext.createGain()
  outputGain.gain.value = Math.max(0, Math.min(1, outputVolume.value ?? 1))
  currentOutputGain.value = outputGain
  lastNode.connect(outputGain)

  // Ensure final audio is connected to output destination and analyser
  if (isPlaybackSuppressed.value) {
    debug('[Stage:Playback] Local speaker playback is suppressed (active Discord voice call).')
    void streamAudioToDiscordVoice(item.audio)
  }
  else {
    outputGain.connect(audioContext.destination)
  }
  if (audioAnalyser.value)
    lastNode.connect(audioAnalyser.value)

  // Explicitly ensure lip-sync setup is called if not already started
  if (!lipSyncStarted.value) {
    await setupLipSync()
  }

  if (lipSyncNode.value)
    source.connect(lipSyncNode.value)

  return new Promise<void>((resolve) => {
    let settled = false
    let sentenceSyncRafId: number | null = null

    const resolveOnce = () => {
      if (settled)
        return
      settled = true
      resolve()
    }

    const stopPlayback = () => {
      if (sentenceSyncRafId) {
        cancelAnimationFrame(sentenceSyncRafId)
        sentenceSyncRafId = null
      }
      try {
        source.stop()
        source.disconnect()
      }
      catch {}
      try {
        outputGain.disconnect()
      }
      catch {}
      if (effectsCleanup) {
        effectsCleanup()
      }
      if (currentAudioSource.value === source)
        currentAudioSource.value = undefined
      if (currentOutputGain.value === outputGain)
        currentOutputGain.value = undefined
      resolveOnce()
    }

    if (signal.aborted) {
      stopPlayback()
      return
    }

    signal.addEventListener('abort', stopPlayback, { once: true })
    source.onended = () => {
      signal.removeEventListener('abort', stopPlayback)
      stopPlayback()
    }

    try {
      const itemStartTime = audioContext.currentTime
      const itemDuration = item.audio.duration
      scheduledPlaybackEndTime = Math.max(scheduledPlaybackEndTime, itemStartTime) + itemDuration

      // Sentence-Sync: High-precision AudioContext clock listener for multi-sentence batches
      if (item.boundaries && item.boundaries.length > 1) {
        let currentBoundaryIdx = 0

        const updateSentenceHighlight = () => {
          if (signal.aborted || settled)
            return

          const elapsed = audioContext.currentTime - itemStartTime
          let matchingIdx = -1
          for (let i = 0; i < item.boundaries!.length; i++) {
            const b = item.boundaries![i]
            if (elapsed >= b.startSec && elapsed < b.endSec) {
              matchingIdx = i
              break
            }
          }
          if (matchingIdx === -1 && elapsed >= item.boundaries![item.boundaries!.length - 1].endSec) {
            matchingIdx = item.boundaries!.length - 1
          }

          if (matchingIdx !== currentBoundaryIdx && matchingIdx >= 0) {
            currentBoundaryIdx = matchingIdx
            const activeBoundary = item.boundaries![matchingIdx]
            const actorId = playbackActorId.value
            const color = getActorColor(actorId)

            assistantCaptionSegments.value.forEach(s => s.isActive = false)
            assistantCaptionSegments.value.push({
              text: activeBoundary.text,
              color,
              actorId,
              isActive: true,
            })

            // Sentence-Sync: release any held System-1 cue matching this sub-sentence boundary
            releaseAutonomousCue(activeBoundary.text)

            try {
              postCaption({
                type: 'caption-assistant',
                segments: JSON.parse(JSON.stringify(assistantCaptionSegments.value)),
              })
            }
            catch (err) {
              debug('[Stage] Failed to broadcast caption update:', err)
            }
          }

          sentenceSyncRafId = requestAnimationFrame(updateSentenceHighlight)
        }

        sentenceSyncRafId = requestAnimationFrame(updateSentenceHighlight)
      }

      // Tier 2 proving ground: announce slice audio start so listeners (e.g.
      // rehearsal room) can release held cues at the exact spoken moment.

      console.info('[Stage:Playback] slice audio start', { intentId: item.intentId, segmentId: item.segmentId, text: (item.text || '').slice(0, 80) })
      try {
        getSpeechBusContext().emit(speechSegmentPlaybackEvent, {
          originId: 'stage-host',
          intentId: item.intentId,
          streamId: item.streamId,
          segmentId: item.segmentId,
          text: item.text,
        })
      }
      catch (err) {
        debug('[Stage] Failed to broadcast segment playback:', err)
      }

      // Release any held System-1 autonomous cue synchronized with this slice audio start
      const firstSliceText = (item.boundaries && item.boundaries.length > 0)
        ? item.boundaries[0].text
        : item.text
      if (firstSliceText) {
        releaseAutonomousCue(firstSliceText)
      }

      source.start(0)
    }
    catch {
      stopPlayback()
    }
  })
}

try {
  getSpeechBusContext().on(speechSegmentPlaybackEvent, (evt: any) => {
    const payload = evt?.body
    if (payload?.originId !== 'stage-host' && payload?.text) {
      releaseAutonomousCue(payload.text)
    }
  })
}
catch (err) {
  debug('[Stage] Failed to register speechSegmentPlaybackEvent listener:', err)
}

const playbackManager = createPlaybackManager<AudioBuffer>({
  play: playFunction,
  maxVoices: 1,
  maxVoicesPerOwner: 1,
  overflowPolicy: 'queue',
  ownerOverflowPolicy: 'steal-oldest',
})

async function synthesizePacingAudio(text: string, signal: AbortSignal): Promise<ArrayBuffer> {
  if (!speechEnabled.value)
    throw new Error('TTS disabled')
  let targetProviderId = activeSpeechProvider.value
  let targetModel = activeSpeechModel.value
  let targetVoice = activeSpeechVoice.value
  let voiceId = activeSpeechVoiceId.value || targetVoice?.id || ''
  let profileId: string | undefined
  if (targetVoice?.id !== voiceId || targetVoice?.provider !== targetProviderId)
    targetVoice = undefined

  if (targetProviderId === 'virtual-audio-studio') {
    let profile = speechStore.savedVoiceProfiles.find(p => p.id === voiceId || p.name === voiceId)
    if (!profile && activeCard.value?.extensions?.airi?.voice_profiles) {
      const cardProfile = activeCard.value.extensions.airi.voice_profiles.find((p: any) => p.id === voiceId || p.name === voiceId)
      if (cardProfile) {
        debug('[Stage:TTS] Found missing voice profile in active card extensions for pacing synthesis:', cardProfile.id)
        speechStore.saveVoiceProfile(cardProfile as any)
        profile = cardProfile as any
      }
    }

    if (profile && profile.baseProvider && profile.baseProvider !== 'virtual-audio-studio' && profile.baseProvider !== 'speech-noop' && profile.baseVoice) {
      profileId = profile.id
      targetProviderId = profile.baseProvider
      targetModel = profile.baseModel || (providersStore.getProviderConfig(profile.baseProvider)?.model as string) || ''
      voiceId = profile.baseVoice

      const baseVoices = speechStore.getVoicesForProvider(profile.baseProvider)
      const resolvedVoice = baseVoices.find(v => v.id === profile.baseVoice)
      if (resolvedVoice) {
        targetVoice = resolvedVoice
      }
      else {
        targetVoice = {
          id: profile.baseVoice,
          name: profile.baseVoice,
          provider: profile.baseProvider,
          languages: [{ code: 'en', title: 'English' }],
        }
      }
    }
    else {
      throw new Error(`Virtual voice profile "${voiceId}" could not be resolved to a physical TTS provider`)
    }
  }

  const targetProviderConfig = (targetProviderId ? providersStore.getProviderConfig(targetProviderId) : undefined) as Record<string, any> | undefined

  const provider = await providersStore.getProviderInstance(targetProviderId) as any
  if (!provider)
    throw new Error(`Speech provider "${targetProviderId}" is not available for pacing synthesis`)

  let model = targetModel || (targetProviderConfig?.model as string) || ''
  voiceId = voiceId || targetVoice?.id || (targetProviderConfig?.voice as string) || 'alloy'

  if (targetProviderId === 'openai-compatible-audio-speech') {
    model = model || (targetProviderConfig?.model as string) || 'tts-1'
    voiceId = voiceId || 'alloy'
  }

  if (signal.aborted)
    throw new Error('Pacing synthesis aborted')

  const transformedText = speechStore.transformTextForSpeech(text, profileId ? 'virtual-audio-studio' : targetProviderId, profileId)
  if (!transformedText.trim())
    throw new Error('Pacing text is empty after speech transformation')
  targetVoice ??= { id: voiceId, name: voiceId, provider: targetProviderId, languages: [{ code: speechStore.selectedLanguage || 'en-US', title: '' }] }
  const input = ssmlEnabled.value
    ? speechStore.generateSSML(transformedText, targetVoice, { ...targetProviderConfig, pitch: pitch.value })
    : transformedText

  const res = await generateSpeech({
    ...provider.speech(model, targetProviderConfig),
    input,
    voice: voiceId,
    abortSignal: signal,
  })

  if (signal.aborted || !res || res.byteLength === 0)
    throw new Error('Pacing synthesis aborted or empty')

  return res
}

const turnPacing = useTurnPacing({
  activeCard,
  playbackManager,
  audioContext,
  speechStore,
  isPlaybackSuppressed,
  synthesizeAudio: synthesizePacingAudio,
  getIntentContext: () => ({
    intentId: currentChatIntent?.intentId,
    streamId: currentChatIntent?.streamId,
  }),
})

// Intercept schedule to run CPU RMS Pause Aligner on multi-sentence batches before playback begins
const basePlaybackSchedule = playbackManager.schedule
playbackManager.schedule = (item) => {
  if (item.audio && item.subSentences && item.subSentences.length > 1 && (!item.boundaries || item.boundaries.length === 0)) {
    try {
      const pcm = item.audio.getChannelData(0)
      item.boundaries = alignSpokenSentences(pcm, item.audio.sampleRate, item.subSentences)
    }
    catch (err) {
      debug('[Stage:Playback] Failed to align spoken sentences:', err)
    }
  }
  if (item.audio && (item as any)?.meta?.role !== 'thinking-filler') {
    debug('[Stage:Playback] Answer audio scheduled, notifying pacing coordinator')
    turnPacing.onAnswerAudioScheduled()
  }
  basePlaybackSchedule(item)
}

const rawAudioBuffers = new Map<string, ArrayBuffer>()
const currentActiveMessageId = ref<string | null>(null)

async function generateSpeechBuffered(request: TtsRequest, signal: AbortSignal): Promise<AudioBuffer | null> {
  if (import.meta.env.DEV)
    debug('[Stage:TTS] Request received:', { text: request.text?.slice(0, 30), special: request.special })

  if (signal.aborted) {
    debug('[Stage:TTS] Request aborted early')
    return null
  }

  if (request.special) {
    const actorId = parseActor(request.special)
    if (actorId) {
      debug('[Stage:TTS] Actor swap detected — prefetching model/voice in background', actorId)
      const resolved = artistryAutonomousStore.resolveSpeechConfigForActor(actorId)
      if (resolved && resolved.modelId) {
        debug('[Stage:TTS] Warming model cache for displayModelId:', resolved.modelId)
        void displayModelsStore.getDisplayModel(resolved.modelId).then(async (model) => {
          if (model && (model.format === DisplayModelFormat.PMXZip || model.format === DisplayModelFormat.PMD)) {
            void displayModelsStore.getDisplayModelTextures(model.id).catch(() => {})
          }
        }).catch(() => {})
      }
      return null
    }
  }

  if (activeSpeechProvider.value === 'speech-noop')
    return null

  if (!activeSpeechProvider.value)
    return null

  // Voice & Audio panel toggle: skip synthesis entirely, text chat continues.
  if (!speechEnabled.value)
    return null

  let targetProviderId = activeSpeechProvider.value
  let targetModel = activeSpeechModel.value
  let targetVoice = activeSpeechVoice.value

  if (request.actorId) {
    const resolved = artistryAutonomousStore.resolveSpeechConfigForActor(request.actorId)
    if (resolved) {
      targetProviderId = resolved.provider || targetProviderId
      targetModel = resolved.model || targetModel

      if (resolved.voiceId) {
        const baseVoices = speechStore.getVoicesForProvider(targetProviderId)
        const resolvedVoice = baseVoices.find(v => v.id === resolved.voiceId)
        if (resolvedVoice) {
          targetVoice = resolvedVoice
        }
        else {
          targetVoice = {
            id: resolved.voiceId,
            name: resolved.voiceId,
            provider: targetProviderId,
            languages: [{ code: 'en', title: 'English' }],
          }
        }
      }
    }
  }
  else {
    // Narrator/undefined block fallback to user's voice profile if in multi-actor mode
    const cardStore = useAiriCardStore()
    const isMultiActor = cardStore.systemPrompt?.includes('<|ACTOR') || false

    if (isMultiActor) {
      const userProfileStore = useSettingsUserProfile()
      const userVoiceId = userProfileStore.voiceProfileId
      if (userVoiceId) {
        targetProviderId = 'virtual-audio-studio'
        targetVoice = {
          id: userVoiceId,
          name: userVoiceId,
          provider: 'virtual-audio-studio',
          languages: [{ code: 'en', title: 'English' }],
        }
      }
    }
  }

  let profileId: string | undefined

  if (targetProviderId === 'virtual-audio-studio' && targetVoice) {
    let profile = speechStore.savedVoiceProfiles.find(p => p.id === targetVoice?.id || p.name === targetVoice?.id)
    if (!profile && activeCard.value?.extensions?.airi?.voice_profiles) {
      const cardProfile = activeCard.value.extensions.airi.voice_profiles.find((p: any) => p.id === targetVoice?.id || p.name === targetVoice?.id)
      if (cardProfile) {
        debug('[Stage:TTS] Found missing voice profile in active card extensions, auto-registering:', cardProfile.id)
        speechStore.saveVoiceProfile(cardProfile as any)
        profile = cardProfile as any
      }
    }

    if (profile) {
      profileId = profile.id
      targetProviderId = profile.baseProvider
      targetModel = profile.baseModel

      const baseVoices = speechStore.getVoicesForProvider(profile.baseProvider)
      const resolvedVoice = baseVoices.find(v => v.id === profile.baseVoice)
      if (resolvedVoice) {
        targetVoice = resolvedVoice
      }
      else {
        targetVoice = {
          id: profile.baseVoice,
          name: profile.baseVoice,
          provider: profile.baseProvider,
          languages: [{ code: 'en', title: 'English' }],
        }
      }
    }
    else {
      console.error(`[Stage:TTS] Active virtual voice profile "${targetVoice?.id}" (name: "${targetVoice?.name}") not found in speechStore.savedVoiceProfiles. Available profiles:`, speechStore.savedVoiceProfiles.map(p => ({ id: p.id, name: p.name })))
      return null
    }
  }

  const targetProviderConfig = providersStore.getProviderConfig(targetProviderId)

  const provider = await providersStore.getProviderInstance(targetProviderId) as SpeechProviderWithExtraOptions<string, UnElevenLabsOptions>
  if (!provider) {
    console.error('Failed to initialize speech provider')
    return null
  }

  if (!request.text && !request.special)
    return null

  let model = targetModel || (targetProviderId ? (providersStore.getProviderConfig(targetProviderId)?.model as string) : '') || ''
  let voice = targetVoice

  if (targetProviderId === 'openai-compatible-audio-speech') {
    model = model || targetProviderConfig?.model as string || 'tts-1'

    if (!voice) {
      if (targetProviderConfig?.voice) {
        voice = {
          id: targetProviderConfig.voice as string,
          name: targetProviderConfig.voice as string,
          description: targetProviderConfig.voice as string,
          previewURL: '',
          languages: [{ code: 'en', title: 'English' }],
          provider: targetProviderId,
          gender: 'neutral',
        }
      }
      else {
        voice = {
          id: 'alloy',
          name: 'alloy',
          description: 'alloy',
          previewURL: '',
          languages: [{ code: 'en', title: 'English' }],
          provider: targetProviderId,
          gender: 'neutral',
        }
      }
    }

    debug('[Speech Pipeline] Resolved OpenAI Compatible Stats', { model, voice: voice?.id })
  }

  if (!model || !voice)
    return null

  const transformedText = speechStore.transformTextForSpeech(request.text, profileId ? 'virtual-audio-studio' : targetProviderId, profileId)

  if (!transformedText.trim())
    return null

  const input = ssmlEnabled.value
    ? speechStore.generateSSML(transformedText, voice, { ...targetProviderConfig, pitch: pitch.value })
    : transformedText

  const cacheKey = createSpeechAudioCacheKey({
    providerId: targetProviderId,
    model,
    voiceId: voice.id,
    text: input,
    pitch: pitch.value,
    speed: speechStore.rate,
    ssml: ssmlEnabled.value,
    language: speechStore.selectedLanguage,
  })

  const targetMsgId = (request.intentId?.startsWith('replay:') ? request.intentId.slice('replay:'.length) : currentActiveMessageId.value) || undefined

  const cachedBuffer = speechAudioCache.get(cacheKey)
  if (cachedBuffer) {
    debug('[Stage:TTS] Audio cache hit for segment:', { text: input.slice(0, 30), bytes: cachedBuffer.byteLength })
    if (targetMsgId) {
      speechAudioCache.associate(cacheKey, targetMsgId)
    }
    rawAudioBuffers.set(request.segmentId, cachedBuffer.slice(0))
    const audioBuffer = await audioContext.decodeAudioData(cachedBuffer.slice(0))
    return audioBuffer
  }

  try {
    const res = await generateSpeech({
      ...provider.speech(model, targetProviderConfig),
      input,
      voice: voice.id,
    })

    if (signal.aborted || !res || res.byteLength === 0)
      return null

    // Cache a copy in the bounded LRU audio cache before decodeAudioData detaches it
    speechAudioCache.set(cacheKey, res.slice(0), targetMsgId)

    // Tap into the audio stream for Discord Voice Notes
    // We slice() because decodeAudioData(res) will detach the original buffer.
    // Save it temporarily in the map to maintain exact sequence ordering
    rawAudioBuffers.set(request.segmentId, res.slice(0))

    logMemoryProbe('TTS:DECODE_START', {
      action: 'Decoding synthesized TTS chunk',
      extra: { bytes: res.byteLength, provider: targetProviderId, model },
    })

    const audioBuffer = await audioContext.decodeAudioData(res)

    logMemoryProbe('TTS:DECODE_DONE', {
      action: 'Decoded synthesized TTS chunk',
      extra: { durationSec: audioBuffer.duration, sampleRate: audioBuffer.sampleRate },
    })

    return audioBuffer
  }
  catch {
    return null
  }
}

/**
 * True when the active speech provider can deliver audio incrementally, i.e. the
 * local airi-audio-server exposing OpenAI-style `stream_format: "sse"`.
 */
function resolveStreamingSpeechEndpoint(): { url: string, apiKey: string, model: string } | null {
  if (activeSpeechProvider.value !== 'chatterbox' && activeSpeechProvider.value !== 'airi-audio-server' && activeSpeechProvider.value !== 'openai-compatible-audio-speech')
    return null

  const config = providersStore.getProviderConfig(activeSpeechProvider.value) as Record<string, any>
  const rawBaseUrl = typeof config?.baseUrl === 'string' ? config.baseUrl.trim() : ''
  if (!rawBaseUrl)
    return null

  const baseUrl = rawBaseUrl.endsWith('/') ? rawBaseUrl : `${rawBaseUrl}/`
  return {
    url: `${baseUrl}audio/speech`,
    apiKey: typeof config?.apiKey === 'string' ? config.apiKey.trim() : '',
    model: (activeSpeechModel.value as string) || (config?.model as string) || 'tts-1',
  }
}

// Streamed pieces share a sample rate and channel count, so joining them is a straight
// copy into one buffer sized to the total.
function concatAudioBuffers(pieces: AudioBuffer[]): AudioBuffer {
  const [first] = pieces
  const totalLength = pieces.reduce((sum, piece) => sum + piece.length, 0)
  const merged = audioContext.createBuffer(first.numberOfChannels, totalLength, first.sampleRate)

  for (let channel = 0; channel < first.numberOfChannels; channel++) {
    const target = merged.getChannelData(channel)
    let offset = 0
    for (const piece of pieces) {
      // A piece with fewer channels than the first would read out of range.
      target.set(piece.getChannelData(Math.min(channel, piece.numberOfChannels - 1)), offset)
      offset += piece.length
    }
  }

  return merged
}

const speechPipeline = createSpeechPipeline<AudioBuffer>({
  tts: generateSpeechBuffered,
  concatAudio: concatAudioBuffers,
  getBufferLead: () => {
    if (!audioContext)
      return 0
    return Math.max(0, scheduledPlaybackEndTime - audioContext.currentTime)
  },
  ttsStream: async (request: TtsRequest, signal: AbortSignal, onAudio: (audio: AudioBuffer) => void) => {
    const endpoint = resolveStreamingSpeechEndpoint()

    // Providers without an incremental endpoint still work: generate the whole
    // segment and hand it over as a single piece.
    if (!endpoint) {
      const audio = await generateSpeechBuffered(request, signal)
      if (audio)
        onAudio(audio)
      return
    }

    const transformedText = speechStore.transformTextForSpeech(request.text, activeSpeechProvider.value)
    if (!transformedText.trim())
      return

    let targetVoiceId = activeSpeechVoice.value?.id
    if (request.actorId) {
      const resolved = artistryAutonomousStore.resolveSpeechConfigForActor(request.actorId)
      if (resolved?.voiceId) {
        targetVoiceId = resolved.voiceId
      }
    }
    if (!targetVoiceId) {
      const providerConfig = providersStore.getProviderConfig(activeSpeechProvider.value) as Record<string, any>
      targetVoiceId = (providerConfig?.voice as string) || (activeSpeechVoiceId.value as string) || 'alloy'
    }

    let response: Response
    try {
      response = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(endpoint.apiKey ? { Authorization: `Bearer ${endpoint.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: endpoint.model,
          input: transformedText,
          voice: targetVoiceId,
          stream_format: 'sse',
        }),
        signal,
      })
    }
    catch (fetchErr) {
      debug('[Stage:TTS] Streaming fetch failed, falling back to buffered:', fetchErr)
      const audio = await generateSpeechBuffered(request, signal)
      if (audio)
        onAudio(audio)
      return
    }

    if (!response.ok || !response.body) {
      // Fall back rather than losing the utterance entirely.
      const audio = await generateSpeechBuffered(request, signal)
      if (audio)
        onAudio(audio)
      return
    }

    const contentType = response.headers.get('content-type') || ''
    if (!contentType.includes('text/event-stream')) {
      // Server returned standard binary audio (e.g. audio/wav, audio/mpeg, audio/mp3)
      try {
        const arrayBuf = await response.arrayBuffer()
        if (signal.aborted || arrayBuf.byteLength === 0)
          return
        rawAudioBuffers.set(request.segmentId, arrayBuf.slice(0))
        const audioBuffer = await audioContext.decodeAudioData(arrayBuf)
        if (!signal.aborted && audioBuffer) {
          onAudio(audioBuffer)
        }
      }
      catch (err) {
        debug('[Stage:TTS] Failed to decode binary audio response', err)
      }
      return
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffered = ''
    let pieceIdx = 0
    let hasSseError = false

    while (true) {
      const { value, done } = await reader.read()
      if (done)
        break
      if (signal.aborted)
        return

      buffered += decoder.decode(value, { stream: true })
      const lines = buffered.split('\n')
      buffered = lines.pop() || ''

      for (const line of lines) {
        if (!line.startsWith('data:'))
          continue
        const payload = line.slice(5).trim()
        if (!payload || payload === '[DONE]')
          continue

        let event: any
        try {
          event = JSON.parse(payload)
        }
        catch {
          continue
        }

        if (event.type === 'error') {
          debug('[Stage:TTS] SSE returned error event:', event.error)
          hasSseError = true
          continue
        }

        if (event.type !== 'speech.audio.delta' || !event.audio)
          continue

        // Each delta is a self-contained WAV, so it decodes on its own.
        const binary = atob(event.audio)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++)
          bytes[i] = binary.charCodeAt(i)

        // Store raw WAV chunk for Discord Voice Notes
        const segmentKey = pieceIdx === 0 ? request.segmentId : `${request.segmentId}:${pieceIdx}`
        rawAudioBuffers.set(segmentKey, bytes.buffer.slice(0))
        pieceIdx++

        try {
          const audioBuffer = await audioContext.decodeAudioData(bytes.buffer)
          if (!signal.aborted) {
            onAudio(audioBuffer)
          }
        }
        catch (err) {
          debug('[Stage:TTS] Failed to decode streamed chunk', err)
        }
      }
    }

    // If the SSE stream failed with error or delivered 0 audio pieces, fall back to buffered generation
    if ((hasSseError || pieceIdx === 0) && !signal.aborted) {
      debug('[Stage:TTS] SSE delivered 0 audio chunks, falling back to buffered generation')
      const audio = await generateSpeechBuffered(request, signal)
      if (audio && !signal.aborted) {
        onAudio(audio)
      }
    }
  },
  playback: playbackManager,
})

speechPipeline.on('onTtsResult', (result) => {
  const raw = rawAudioBuffers.get(result.segmentId)
  if (raw) {
    discordStore.addAudioToTurn(raw)
    rawAudioBuffers.delete(result.segmentId)
  }
})

speechPipeline.on('onSegment', (segment) => {
  try {
    cadenceDeliveryStore.recordSegment(segment.intentId, {
      segmentId: segment.segmentId,
      sourceStart: segment.sourceStart,
      sourceEnd: segment.sourceEnd,
      special: segment.special ?? null,
    })
  }
  catch (err) {
    debug('[Stage:Cadence] Failed to record speech segment:', err)
  }
})

speechPipeline.on('onIntentEnd', (intentId) => {
  isSpeechIntentActive.value = false
  cardStore.isModelSyncPrevented = false
  void discordStore.flushAudioTurn()
  rawAudioBuffers.clear()
  scheduledPlaybackEndTime = 0
  if (typeof intentId === 'string')
    cadenceDeliveryStore.notifyIntentEnd(intentId)
})

speechPipeline.on('onIntentCancel', (payload) => {
  isSpeechIntentActive.value = false
  cardStore.isModelSyncPrevented = false
  discordStore.clearAudioTurn()
  rawAudioBuffers.clear()
  scheduledPlaybackEndTime = 0
  resetHeldAutonomousCues()
  const intentId = typeof payload === 'string' ? payload : (payload as any)?.intentId
  if (typeof intentId === 'string')
    cadenceDeliveryStore.notifyIntentCancel(intentId)
})

// NOTICE: the speech runtime host must follow the Stage lifecycle. If a previous Stage instance
// keeps the host registration after unmount, chat text can continue rendering while TTS writes
// into a stale pipeline owned by the dead component.
void speechRuntimeStore.registerHost(speechPipeline)

playbackManager.onEnd(({ item }) => {
  try {
    if ((item as any).meta?.role === 'thinking-filler') {
      turnPacing.onFillerEnded()
    }

    if (item.special) {
      const actorId = parseActor(item.special)
      if (actorId) {
        debug('[Stage] Actor swap token reached playback:', actorId)
        playbackActorId.value = actorId
      }
      playSpecialToken(item.special)
    }

    // Deactivate segment when playback ends
    if (item.text?.trim()) {
      const activeSeg = assistantCaptionSegments.value.find(s => s.isActive)
      if (activeSeg) {
        activeSeg.isActive = false
        postCaption({
          type: 'caption-assistant',
          segments: JSON.parse(JSON.stringify(assistantCaptionSegments.value)),
        })
      }
    }
  }
  catch (error) {
    console.error('[Stage] Error in playbackManager.onEnd:', error)
  }

  nowSpeaking.value = false
  mouthOpenSize.value = 0
})

playbackManager.onInterrupt(({ item, reason }) => {
  debug('[Stage] Playback interrupted:', { reason, itemText: item?.text })
  nowSpeaking.value = false
  mouthOpenSize.value = 0
  try {
    postSpeakingState({ mouthOpenSize: 0, nowSpeaking: false })
  }
  catch {}
})

playbackManager.onStart(({ item }) => {
  nowSpeaking.value = true

  if ((item as any).meta?.role === 'thinking-filler') {
    turnPacing.onFillerStarted()
  }

  try {
    const startText = (item.boundaries && item.boundaries.length > 0)
      ? item.boundaries[0].text
      : item.text

    // Update caption segments when a new audio segment starts
    if (startText?.trim()) {
      const actorId = playbackActorId.value
      const color = getActorColor(actorId)

      // Deactivate any currently active segments
      assistantCaptionSegments.value.forEach(s => s.isActive = false)

      assistantCaptionSegments.value.push({
        text: startText,
        color,
        actorId,
        isActive: true,
      })

      try {
        // Use toRaw to ensure the Proxy doesn't interfere with BroadcastChannel cloning
        postCaption({
          type: 'caption-assistant',
          segments: JSON.parse(JSON.stringify(assistantCaptionSegments.value)),
        })
      }
      catch (error) {
        debug('[Stage] Failed to broadcast caption update:', error)
      }
    }
  }
  catch (error) {
    console.error('[Stage] Error in playbackManager.onStart:', error)
  }

  try {
    postPresent({ type: 'assistant-append', text: item.text })
  }
  catch {
    // ignore
  }
})

let lastStageMateLipSyncTime = 0
let lastStageMateRms = -1

function startLipSyncLoop() {
  if (lipSyncLoopId.value)
    return

  const tick = () => {
    if (!nowSpeaking.value || !live2dLipSync.value) {
      mouthOpenSize.value = 0
    }
    else {
      mouthOpenSize.value = live2dLipSync.value.getMouthOpen()
    }

    if (stageMateEnabled.value && hasElectronBridge.value) {
      const now = performance.now()
      const curRms = mouthOpenSize.value
      if (now - lastStageMateLipSyncTime > 33 || (curRms === 0 && lastStageMateRms > 0)) {
        lastStageMateLipSyncTime = now
        lastStageMateRms = curRms
        import('@proj-airi/electron-vueuse').then(({ useElectronEventaInvoke }) => {
          import('@proj-airi/stage-shared').then(({ electronStageMateLipSync }) => {
            const triggerLipSync = useElectronEventaInvoke(electronStageMateLipSync)
            triggerLipSync({ rms: curRms })
          })
        }).catch(() => {})
      }
    }

    lipSyncLoopId.value = requestAnimationFrame(tick)
  }

  lipSyncLoopId.value = requestAnimationFrame(tick)
}

async function setupLipSync() {
  if (lipSyncStarted.value)
    return

  if (!audioContext || !audioContext.audioWorklet) {
    debug('[Stage] Lip sync skipped: AudioWorklet is not available in this browser context (requires HTTPS or localhost).')
    return
  }

  try {
    const lipSync = await createLive2DLipSync(audioContext, wlipsyncProfile as Profile, live2dLipSyncOptions)
    live2dLipSync.value = lipSync
    lipSyncNode.value = lipSync.node
    await audioContext.resume()
    startLipSyncLoop()
    lipSyncStarted.value = true
  }
  catch (error) {
    lipSyncStarted.value = false
    console.error('Failed to setup Live2D lip sync', error)
  }
}

function setupAnalyser() {
  if (!audioAnalyser.value) {
    audioAnalyser.value = audioContext.createAnalyser()
  }
}

function ensureSpeechIntent(behavior: 'interrupt' | 'queue' = 'interrupt') {
  if (currentChatIntent)
    return currentChatIntent

  debug('[Stage] Opening speech intent', { ownerId: activeCardId.value, behavior })
  currentChatIntent = speechRuntimeStore.openIntent({
    ownerId: activeCardId.value,
    priority: 'normal',
    behavior,
  })
  isSpeechIntentActive.value = true
  debug('[Stage] Speech intent opened', { intentId: currentChatIntent.intentId, streamId: currentChatIntent.streamId })

  return currentChatIntent
}

// Hardware-level turn reset: clear everything when a new user message enters the session
// This is the absolute truth for turn boundaries and prevents 'blob' accumulation.
chatHookCleanups.push(watch(sessionUpdate, (event) => {
  if (event?.type === 'session-updated' && event.message?.role === 'user') {
    debug('[Stage] New user turn detected (via session-updated), resetting caption accumulator.')
    assistantCaptionSegments.value = []
    parserActorId.value = activeCardId.value
    playbackActorId.value = activeCardId.value
    try {
      postCaption({ type: 'caption-assistant', segments: [] })
    }
    catch {}
  }
}))

chatHookCleanups.push(onBeforeMessageComposed(async (_message, context) => {
  cardStore.isModelSyncPrevented = true
  const isDiscordVoice = !!(context as any)?.message?._discordVoiceSource
  const isSilent = !!(context as any)?.options?.metadata?.silent || !!(context as any)?.options?.metadata?.bubbleOnly
  isPlaybackSuppressed.value = isDiscordVoice || isSilent
  if (isDiscordVoice) {
    debug('[Stage] Ingesting message from Discord voice source, suppressing local speaker playback.')
  }
  else if (isSilent) {
    debug('[Stage] Ingesting silent / bubble-only message, suppressing local speaker audio playback.')
  }
  // NOTICE: chat and proactivity share the same speech lane. Stopping playback alone is not
  // enough if a previous turn left an active or queued intent inside the speech pipeline.
  // Reset the entire host pipeline on each new assistant turn so later chat TTS cannot inherit
  // stale proactivity/chat intent state.
  speechPipeline.stopAll('new-message')
  playbackManager.stopAll('new-message')
  nowSpeaking.value = false
  isSpeechIntentActive.value = false
  mouthOpenSize.value = 0
  try {
    postSpeakingState({ mouthOpenSize: 0, nowSpeaking: false, intentActive: false })
  }
  catch {}
  discordStore.clearAudioTurn()
  turnPacing.cancel('new-message')

  setupAnalyser()
  await setupLipSync()
  // Reset assistant caption and actor tracking for a new message
  assistantCaptionSegments.value = []
  parserActorId.value = activeCardId.value
  playbackActorId.value = activeCardId.value
  try {
    postCaption({ type: 'caption-assistant', segments: [] })
  }
  catch (error) {
    // BroadcastChannel may be closed if user navigated away - don't break flow
    debug('[Stage] Failed to post caption reset (channel may be closed)', { error })
  }
  try {
    postPresent({ type: 'assistant-reset' })
  }
  catch (error) {
    // BroadcastChannel may be closed if user navigated away - don't break flow
    debug('[Stage] Failed to post present reset (channel may be closed)', { error })
  }

  if (currentChatIntent) {
    debug('[Stage] Cancelling existing speech intent for new message', { intentId: currentChatIntent.intentId })
    currentChatIntent.cancel('new-message')
    currentChatIntent = null
  }

  currentChatIntentReceivedLiteral.value = false
  const cadenceIntent = ensureSpeechIntent()

  // Conversational Cadence: arm delivery for this turn when the card opts
  // in and System-1 is available. chat.ts resolves the plan (or releases)
  // once streaming finishes; unarmed turns are never gated.
  // TEMP-DELIVERY-DIAG: eligibility breakdown (remove after diagnosis).
  try {
    currentActiveMessageId.value = context?.assistantMessageId ?? null
    const cadenceCardConfig = activeCard.value?.extensions?.airi?.acting?.cadence
    const cadenceMessageId = context?.assistantMessageId
    console.info('[Cadence] before-compose', {
      messageId: cadenceMessageId,
      hasIntent: !!cadenceIntent,
      cardFlag: !!cadenceCardConfig?.multiBubbleEnabled,
      sys1: systemOneStore.configured,
    })
    if (
      cadenceMessageId
      && cadenceIntent
      && cadenceCardConfig?.multiBubbleEnabled
      && systemOneStore.configured
    ) {
      cadenceDeliveryStore.armTurn({
        messageId: cadenceMessageId,
        sessionId: chatSessionStore.activeSessionId ?? '',
        intentId: cadenceIntent.intentId,
        streamId: cadenceIntent.streamId,
        mode: isPlaybackSuppressed.value ? 'text' : 'voiced',
      })
    }
    else {
      // TEMP-DELIVERY-DIAG
      console.info('[Cadence] arm skipped', { messageId: cadenceMessageId })
    }
  }
  catch (err) {
    debug('[Stage:Cadence] Failed to arm cadence delivery:', err)
  }
}))

chatHookCleanups.push(onBeforeSend(async (message, context) => {
  autonomousCues.reset()
  parserActorId.value = activeCardId.value || 'default'
  resetHeldAutonomousCues()
  live2dStore.triggerMotion(EmotionThinkMotionName)
  currentMotion.value = { group: EmotionThinkMotionName }
  turnPacing.startTurn(context?.assistantMessageId || `turn-${Date.now()}`, context, message)
}))

chatHookCleanups.push(onReasoningChunk(async (chunk: string) => {
  turnPacing.onReasoningChunk(chunk)
}))

chatHookCleanups.push(onDynamicAsideCue(async (cue) => {
  turnPacing.onDynamicAsideCue(cue)
}))

chatHookCleanups.push(onTokenLiteral(async (literal) => {
  turnPacing.onAnswerLiteral(literal)
  // const orchestrator = useChatOrchestratorStore()
  const intent = ensureSpeechIntent()

  if (!intent)
    return
  currentChatIntentReceivedLiteral.value = true
  intent.writeLiteral(literal)

  // Stream literal deltas to autonomous sentence stride buffer
  void autonomousCues.feedDelta(literal)
}))

chatHookCleanups.push(onTokenSpecial(async (special) => {
  const intent = ensureSpeechIntent()
  if (!intent)
    return
  // debug('Stage received special token:', special)
  debug('[Stage] onTokenSpecial -> forwarding', { intentId: intent.intentId, special })
  intent.writeSpecial(special)

  const actor = parseActor(special)
  if (actor) {
    parserActorId.value = actor
  }

  if (containsExplicitActToken(special)) {
    autonomousCues.markExplicitActSeen()
  }
}))

chatHookCleanups.push(onStreamEnd(async () => {
  specialTokenQueue.enqueue(llmInferenceEndToken)
  const intent = ensureSpeechIntent()
  if (intent)
    debug('[Stage] onStreamEnd -> flush intent', { intentId: intent.intentId })
  intent?.writeFlush()

  // Flush trailing stride fragment at stream end
  void autonomousCues.flush()
}))

chatHookCleanups.push(onAssistantResponseEnd(async (message) => {
  await turnPacing.onAssistantEnd()
  if (!currentChatIntentReceivedLiteral.value) {
    const cardFallback = activeCard.value?.extensions?.airi?.generation?.known?.reasoningFallback
    const fallbackSpeech = categorizeResponse(message, activeChatProvider.value, { reasoningFallback: cardFallback !== false }).speech.trim()
    if (fallbackSpeech) {
      const intent = ensureSpeechIntent()
      debug('[Stage] onAssistantResponseEnd -> fallback speech literal', {
        intentId: intent.intentId,
        length: fallbackSpeech.length,
      })
      intent.writeLiteral(fallbackSpeech)
      intent.writeFlush()
    }
  }

  if (currentChatIntent)
    debug('[Stage] onAssistantResponseEnd -> ending intent', { intentId: currentChatIntent.intentId })
  currentChatIntent?.end()
  currentChatIntent = null
  currentChatIntentReceivedLiteral.value = false

  // const res = await embed({
  //   ...transformersProvider.embed('Xenova/nomic-embed-text-v1'),
  //   input: message,
  // })
}))

// Animation finishes decoupled

// User hit Stop: silence immediately. Cancel (not end) so already-synthesized audio is
// dropped instead of draining. The assistant-end hook fired right after this by the
// orchestrator relies on currentChatIntentReceivedLiteral NOT being reset here — keeping
// it prevents the fallback-speech path from speaking the partial message.
chatHookCleanups.push(onGenerationStopped(async () => {
  autonomousCues.reset()
  resetHeldAutonomousCues()
  turnPacing.cancel('generation-stopped')
  debug('[Stage] onGenerationStopped -> cancelling speech intent, pipeline, and playback')
  if (currentChatIntent)
    cadenceDeliveryStore.abortByIntent(currentChatIntent.intentId)
  currentChatIntent?.cancel('generation-stopped')
  currentChatIntent = null
  speechPipeline.stopAll('generation-stopped')
  playbackManager.stopAll('generation-stopped')
  nowSpeaking.value = false
  isSpeechIntentActive.value = false
  mouthOpenSize.value = 0
  try {
    postSpeakingState({ mouthOpenSize: 0, nowSpeaking: false, intentActive: false })
  }
  catch (error) {
    debug('[Stage] Failed to post speaking state on stop', { error })
  }

  assistantCaptionSegments.value = []
  try {
    postCaption({ type: 'caption-assistant', segments: [] })
  }
  catch (error) {
    debug('[Stage] Failed to post caption reset on stop (channel may be closed)', { error })
  }
}))

const chatSessionStore = useChatSessionStore()
const { activeSessionId } = storeToRefs(chatSessionStore)

watch(activeSessionId, (newSessionId, oldSessionId) => {
  if (oldSessionId && newSessionId !== oldSessionId) {
    debug('[Stage] activeSessionId changed -> cancelling speech intent, pipeline, and playback for abandoned session', { oldSessionId, newSessionId })
    turnPacing.cancel('session-switch')
    currentChatIntent?.cancel('session-switch')
    currentChatIntent = null
    speechPipeline.stopAll('session-switch')
    playbackManager.stopAll('session-switch')
    resetHeldAutonomousCues()
    nowSpeaking.value = false
    isSpeechIntentActive.value = false
    mouthOpenSize.value = 0
    try {
      postSpeakingState({ mouthOpenSize: 0, nowSpeaking: false, intentActive: false })
    }
    catch (error) {
      debug('[Stage] Failed to post speaking state on session switch', { error })
    }

    assistantCaptionSegments.value = []
    try {
      postCaption({ type: 'caption-assistant', segments: [] })
    }
    catch (error) {
      debug('[Stage] Failed to post caption reset on session switch', { error })
    }
  }
})

onUnmounted(() => {
  lipSyncStarted.value = false
})

// Resume audio context on first user interaction (browser requirement)
let audioContextResumed = false
function resumeAudioContextOnInteraction() {
  if (audioContextResumed || !audioContext)
    return
  audioContextResumed = true
  audioContext.resume().catch(() => {
    // Ignore errors - audio context will be resumed when needed
  })
}

// The listeners close over this setup scope, so a listener that outlives the
// host keeps the whole unmounted host alive. `useEventListener` removes them on unmount.
useEventListener(['click', 'touchstart', 'keydown'], resumeAudioContextOnInteraction, { once: true, passive: true })
if (typeof window !== 'undefined') {
  useEventListener(window, resizeStateEventName, handleResizeStateChange as EventListener)
}

onMounted(() => {
  // The Electron control strip renders its model in a separate actor window.
  if (isElectronHost.value) {
    state.value = 'mounted'
    if (!hasElectronBridge.value) {
      console.error('[ControlStripHost] Desktop host mounted without window.electron preload bridge; keeping Control Strip mode instead of falling back to RendererStage.')
    }
  }

  void customVrmAnimationsStore.loadCustomAnimations()
})

function canvasElement() {
  return null
}

function readRenderTargetRegionAtClientPoint(_clientX: number, _clientY: number, _radius: number) {
  return null
}

async function captureFrame() {
  return null
}

onUnmounted(() => {
  if (lipSyncLoopId.value) {
    cancelAnimationFrame(lipSyncLoopId.value)
    lipSyncLoopId.value = undefined
  }

  chatHookCleanups.forEach(dispose => dispose?.())
  viewUpdateCleanups.forEach(dispose => dispose?.())
  modsServerCleanups.forEach(dispose => dispose?.())
  void speechRuntimeStore.unregisterHost(speechPipeline)
  if (typeof window !== 'undefined') {
    window.removeEventListener(resizeStateEventName, handleResizeStateChange as EventListener)
  }
})

const controlStripRef = ref<any>()

defineExpose({
  canvasElement,
  captureFrame,
  readRenderTargetRegionAtClientPoint,
  controlStripElement: computed(() => controlStripRef.value?.$el || null),
})
</script>

<template>
  <div :class="['relative h-full w-full']">
    <!-- Render the model stage directly in the host if we are in the web browser (non-Electron) -->
    <div v-if="!isElectronHost" class="absolute inset-0 z-0">
      <RendererStage
        v-model:state="state"
        :paused="paused"
        :focus-at="focusAt"
        :x-offset="xOffset"
        :y-offset="yOffset"
        :scale="scale"
        :mouth-open-size="mouthOpenSize"
        @scale-change="emits('scaleChange', $event)"
        @offset-change="emits('offsetChange', $event)"
      />
    </div>

    <!-- Graphics scene renderer has been moved to standalone Actor Stage Window in Electron -->
    <div v-else :class="['relative h-full w-full']" />

    <!-- In-DOM Draggable Stage Widgets Overlay (Non-Electron Web / Mobile Stage) -->
    <StageWidgetsContainer v-if="!isElectronHost" />

    <!-- Floating Modular Control Strip Overlay -->
    <div v-if="isElectronHost" class="pointer-events-none absolute inset-0 z-50 overflow-hidden">
      <ControlStrip ref="controlStripRef" />
    </div>
  </div>
</template>
