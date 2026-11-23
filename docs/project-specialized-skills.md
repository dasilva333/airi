# Project Specialized Skills: Authoring Rules and Catalog

Skills under `.agents/skills/<skill-name>/SKILL.md` provide domain procedures, source anchors, pitfalls, and verification. Use [Rosetta Stone](./rosetta-stone.md) to locate a subsystem and this catalog to select its guide.

## 1. Authoring and semantic routing

### Description contract

Descriptions are routing metadata. Write compact task verbs, domain nouns, concrete failure symptoms, and identifiers users actually mention. Fragments and omitted articles are fine when meaning survives. Preserve negation, ownership, and technical names. Do not invent abbreviations or mangle grammar when it saves nothing.

- Name the skill's owned task first. Add distinguishing technologies only when they help selection.
- Add a short exclusion or peer redirect for a real overlapping scope. Avoid listing every neighbor.
- Remove generic phrases such as “comprehensive guidelines,” “use when working with,” and repeated claims of expertise. No mandatory opening formula.
- Aim for roughly 20–50 words where useful, not a minimum or a fixed compression quota. Keep necessary discriminators even when longer.
- Use valid YAML and folded `description: >-` for descriptions containing colons or multiple lines. Match `name` to the directory.
- Keep body procedures and path inventories out of the description unless a path is itself a useful query term.

Example:

```yaml
---
name: airi-speech-runtime
description: >-
  Trace/debug speech intents, host registration, playback ordering, cross-window
  replay, cancellation and cleanup. Voice synthesis uses airi-speech-pipeline;
  fillers use airi-conversational-pacing.
---
```

Harnesses differ in discovery, semantic matching, and loading. A description supports selection; it does not guarantee automatic loading or a particular tool such as `view_file`.

### Body contract

1. Inspect current source and relevant docs before authoring. Record exact repository-relative paths and stable symbol anchors; avoid line numbers as the only locator.
2. Define owned behavior and overlap boundaries. Link peers for their procedures instead of duplicating them.
3. Explain load-bearing invariants: identity/scope, ordering, persistence, cancellation, failure handling, or resource cleanup where relevant. Include observed pitfalls, not generic warnings.
4. Distinguish implemented behavior from proposals, historical failure logs, and planned UI. When they disagree, source wins; document the mismatch rather than prescribing obsolete behavior.
5. Give task-relevant verification with real existing commands/tests and observable outcomes. Do not claim runtime behavior was tested by validating Markdown.
6. Keep entry points concise. For dense surfaces, add task-specific `references/*.md` and a selector table; load only relevant references. Link references directly from SKILL.md.
7. Create another discoverable skill only for an independently useful query scope. File length alone does not justify competing top-level skills.
8. Follow repository AGENTS.md and existing user authorization. Do not manufacture extra approval steps or mandatory delegation in skill instructions.

### Review before publishing

- Validate frontmatter, directory/name agreement, local reference links, and referenced source paths.
- Compare neighboring descriptions against realistic queries, including ambiguous and negative cases. Record expected ownership; do not report a model-routing benchmark unless actually run.
- Verify the body supports its description. An excluded task must not remain a primary SOP inside the skill.
- Update this catalog and the relevant Rosetta entry when adding/renaming skills. The directories are the authoritative inventory; keep the catalog one-to-one.
- Review the diff for unrelated behavioral prescriptions and stale duplicated procedures.

## 2. Domain groups

The five groups below organize navigation. Historical “Phase” labels do not prescribe execution order, parallel agents, or a requirement to rebuild the library. Add or update only the scopes authorized by the task.

## 3. Domain skill catalog

The catalog contains 78 discoverable skills. Desktop chatbox and interaction pipelines retain their entry points and load focused references; reference files are not additional skills.

### 🟢 Phase 1: Core Plumbing & Infrastructure

#### 1.1 `airi-app-entry-wiring`
- **Target Domain**: Application Bootstrap, Window Management, DI Composition Root (`injeca`).
- **Key Paths**: `apps/stage-tamagotchi/src/main/index.ts`, `apps/stage-tamagotchi/src/main/windows/`, `apps/stage-web/src/App.vue`.
- **Content**: Service injection via `injeca`, main process window manager lifecycles (Control Strip, Stage, Chat, Caption, Widgets, Settings), renderer routing via Vite, and web app entry.

#### 1.2 `airi-ipc-eventa`
- **Target Domain**: Typed Electron IPC/RPC Contracts & Cross-Window Messaging.
- **Key Paths**: `apps/stage-tamagotchi/src/shared/eventa.ts`, `packages/electron-eventa/`.
- **Content**: Defining typed `eventa` IPC calls, main-to-renderer event emissions, avoiding the Eventa context serializer pitfall, and handling `BroadcastChannel` cross-window event relays.

#### 1.3 `airi-data-persistence`
- **Target Domain**: Database Repos, Dual IndexedDB Layer (`unstorage` + `localforage`), Sync Engine.
- **Key Paths**: `packages/stage-ui/src/database/storage.ts`, `packages/stage-ui/src/database/repos/`, `packages/stage-ui/src/stores/sync-engine.ts`, `docs/data-catalog.md`.
- **Content**: Writing repo actions for `local:` namespaces, avoiding Vue 3 binary proxy destruction in `localforage`, handling S3/ElectronFS sync engine reconciliations, and outbox queue management.

#### 1.4 `airi-provider-core-registry`
- **Target Domain**: Provider Architecture, `defineProvider()` Schemas & API Capability Contracts.
- **Key Paths**: `packages/stage-ui/src/libs/providers/providers/registry.ts`, `packages/stage-ui/src/libs/providers/types.ts`, `docs/provider-catalog.md`, `docs/project-provider-metadata-catalog.md`.
- **Content**: Defining new provider backends via `defineProvider()`, implementing `ProviderMetadata` and `SpeechCapabilitiesInfo` contracts, `capabilities` (`listModels`, `listVoices`, `loadModel`), and Zod validation schemas.

#### 1.5 `airi-provider-store-instances`
- **Target Domain**: Multi-Instance Provider Store, Account Catalog & Persistence.
- **Key Paths**: `packages/stage-ui/src/stores/provider-catalog.ts` (`providersStore`), `packages/stage-ui/src/database/repos/providers.repo.ts` (`local:providers`), `docs/design-multi-instance-provider-studio.md`, `docs/arch-provider-store-current-structure.md`, `docs/project-provider-store-restructuring-plan.md`.
- **Content**: `providersStore` Pinia state, `providersRepo` IndexedDB persistence, multi-instance provider configuration (allowing multiple API keys / endpoints per provider), data boundaries, and account validation state (`useProviderValidation`).

#### 1.6 `airi-card-schema`
- **Target Domain**: Character Card Specifications (CCv2/CCv3) & AIRI Extension Schema.
- **Key Paths**: `packages/stage-ui/src/types/card.schema.ts`, `packages/stage-ui/src/stores/modules/airi-card.ts`, `packages/ccc/src/define/card.ts` (base `Card` shape), `docs/design-airi-card.md`.
- **Content**: `AiriCard` and `AiriExtension` structure, Valibot schema validation, PNG `tEXt` chunk writing (`chara` keyword → base64 UTF-8 JSON → zlib CRC-32 per PNG tEXt chunk rules), and Electron webview `will-download` interception for `.png` card imports.

#### 1.7 `airi-cloud-relay-infrastructure`
- **Target Domain**: Serverless Edge Workers, BYOS Cloud Sync, Remote Proxy Infrastructure, & Stateful Discord Gateway Durable Objects.
- **Key Paths**: `apps/stage-edge/`, `apps/stage-edge-discord-do/`, `packages/gateway-discord/`, `docs/design-cloud-relay.md`, `docs/project-byos-cloud-sync.md`, `docs/project-audit-cloudsync.md`, `docs/superpowers/specs/2026-07-04-commercial-backend-phase-1-provider-data-boundary-design.md`.
- **Content**: Deploying and maintaining Cloudflare Workers, Edge KV memory models, SQLite Durable Object (`DiscordHostDO`, `EmbassyDO`) stateful presence, Discord Gateway WebSocket connection lifecycles, 15-minute hardcoded idle sleep alarms, privileged `MESSAGE_CONTENT` intents, BYOS cloud sync outbox queues, commercial API server proxy boundaries, and `CloudflareStageDeployer` automation.

#### 1.8 `airi-byos-cloud-sync`
- **Target Domain**: Bring Your Own Storage (BYOS) active-state cloud backup, S3/R2/Google Drive adapters, unstorage outbox queues, IndexedDB sync reconciliations, multi-device state sync.
- **Key Paths**: `packages/stage-ui/src/database/storage.ts`, `packages/stage-ui/src/stores/sync-engine.ts`, `packages/stage-ui/src/components/scenarios/providers/selective-sync-panel.vue`, `packages/stage-ui/src/components/scenarios/dialogs/onboarding/v2/steps/step-cloud-infrastructure.vue` / `step-cloud-restore.vue`, `packages/stage-ui/src/stores/modules/cloudflare.ts`, `docs/project-byos-cloud-sync.md`, `docs/project-audit-cloudsync.md`.
- **Content**: The unstorage interceptor + outbox queue architecture, LWW vs mergeable-key vs manifest reconciliation rules, voice-profile reconciliation with quota gates, Google Drive AppData bootstrap + Edge Vault credential recovery, loop prevention (`isImportingRemoteData`), anti-contraction safeguard, and selective restore (metadata required, heavy blobs opt-in). Peer skill: `airi-cloud-relay-infrastructure` (edge relay side).

#### 1.9 `airi-desktop-lifecycle-power-throttling`
- **Target Domain**: Electron Window Lifecycle & OS Power Throttling (`powerMonitor`, `stagePaused`, Render Loop Freezing, Multi-Tier Deep Standby & VRAM Hibernation).
- **Key Paths**: `apps/stage-tamagotchi/src/main/services/electron/window.ts`, `apps/stage-tamagotchi/src/shared/eventa.ts`, `apps/stage-tamagotchi/src/renderer/stores/stage-window-lifecycle.ts`, `apps/stage-tamagotchi/src/renderer/pages/index.vue`, `packages/stage-ui/src/components/scenes/ControlStripHost.vue`, `docs/design-vram-eviction-and-standby-hibernation.md`.
- **Content**: Native Electron window state changes (`show`/`hide`/`minimize`/`restore`/`focus`/`blur`) and `powerMonitor` hooks (`suspend`/`resume`/`lock-screen`/`unlock-screen`), `ElectronWindowLifecycleState` eventa bridge, `stagePaused` state calculation, Tier 1 instant render loop freezing (3D/2D animation loops paused), Tier 2 Deep Standby VRAM hibernation (unmounting idle neural inference workers when screen locked > 10m or OS suspended, reclaiming 3–4GB VRAM), and sub-2s transparent re-hydration.

#### 1.10 `airi-sandbox-virtual-workstation`
- **Target Domain**: In-Memory Virtual POSIX Workstation, WebAssembly Terminal (`just-bash`), RAM Disk (`/workspace`), Ambient State Projections, and Node Runtime.
- **Key Paths**: `.agents/skills/airi-sandbox-virtual-workstation/SKILL.md`, `packages/stage-ui/src/libs/sandbox/manager.ts`, `packages/stage-ui/src/libs/sandbox/projections.ts`, `packages/stage-ui/src/libs/sandbox/compiler-bridge.ts`, `packages/stage-ui/src/libs/sandbox/mcp-bridge.ts`, `packages/stage-ui/src/libs/sandbox/jev.ts`, `docs/proposal-in-memory-sandboxes-and-edge-wasm.md`.
- **Content**: `just-bash` execution in WebAssembly, isolated RAM disk `/workspace`, state mirrors in `/workspace/.airi/` (`session`, `cognition`, `telemetry`, `messages`), Node.js `customRequire` shims (`fs`, `path`, `mcp`, `jev`), `tsc-rs` vs Sucrase AST compilation, CLI tool suite (`mount_widget`, `mcp`, `jev`), and universal MCP dispatch. Interlocking trio with `airi-generative-widgets` and `airi-jev-decision-engine`.

#### 1.11 `airi-desktop-system-tray`
- **Target Domain**: Electron Main System Tray & macOS Status Bar Menu Integration.
- **Key Paths**: `.agents/skills/airi-desktop-system-tray/SKILL.md`, `apps/stage-tamagotchi/src/main/tray/index.ts`, `apps/stage-tamagotchi/src/main/windows/shared/app-icon.ts`, `docs/design-desktop-tray-popover-menu.md`.
- **Content**: Tray lifecycle initialization in `injeca`, macOS monochrome template image tinting (`setTemplateImage`), native context menu dispatch via `Menu.buildFromTemplate`, reactive i18n locale rebuilds (`alien-signals` + `es-toolkit` debounce), dock/taskbar visibility coordination (`AppIconVisibility`), and platform click differentiation (macOS NSMenu vs Windows click). Peer skills: `airi-app-entry-wiring` (process bootstrap), `airi-stage-ui-surfaces` (surface coordination).

---

### 🔵 Phase 2: Character, Stage, Motion & Sensing

#### 2.1 `airi-character-rendering`
- **Target Domain**: 3D & 2D Avatar Display Models (VRM, Live2D, Spine, MMD).
- **Key Paths**: `packages/stage-ui-three/`, `packages/stage-ui-live2d/`, `packages/stage-ui-spine/`, `packages/stage-ui-mmd/`.
- **Content**: Rendering pipelines for VRM (Three.js), Live2D (Canvas & DSL VM adapter), Spine, and MMD. Expression mappings, parameter controls, motion triggers, and `displayModelsStore` binary fetching.

#### 2.2 `airi-speech-pipeline`
- **Target Domain**: TTS Speech Synthesis Output, Audio Studio, VoiceProfiles, & UST.
- **Key Paths**: `packages/stage-ui/src/stores/modules/speech.ts`, `packages/stage-ui/src/stores/audio.ts`, `packages/stage-ui/src/components/scenarios/settings/model-settings/audio-studio.vue`, `packages/pipelines-audio/src/speech-pipeline.ts`.
- **Content**: Physical voice synthesis, VoiceProfile resolution, UST transformations, empty-input handling, format/decode/device output failures, permission and audio context management. Speech intents belong to `airi-speech-runtime`; filler preparation belongs to `airi-conversational-pacing`; hearing and microphone ingestion belong to `airi-hearing-pipeline`.

#### 2.2b `airi-hearing-pipeline`
- **Target Domain**: STT Speech-to-Text Ingestion, Composer Microphone Controller, VAD Activity Detection, & Dual Streaming/Turn Pipelines.
- **Key Paths**: `packages/stage-ui/src/stores/modules/hearing-store.ts`, `packages/stage-ui/src/stores/modules/hearing-speech-input-pipeline.ts`, `packages/stage-ui/src/components/scenarios/chat/VoiceInputHoverCard.vue`, `apps/stage-tamagotchi/src/renderer/components/InteractiveArea.vue`, `packages/stage-ui/src/stores/providers/registry/transcription.ts`.
- **Content**: Microphone capture, the universal composer `VoiceInputHoverCard` popover, the single-owner `micOwner` authority pact (`'composer' | 'ambient' | null`), dual ingestion pathways (`transcribeForMediaStream` for live streaming vs `useVAD` + `useAudioRecorder` -> `transcribeForRecording` for batch/turn), auto-send debouncing, and STT provider registration checklist.

#### 2.3 `airi-local-inference-engines`
- **Target Domain**: Local WebGPU & WASM Inference (Whisper STT, WebLLM, Web-RWKV, Moondream VLM, Embeddings search worker, Laya & OpenJev System-1 decisions, Automated VRAM Eviction & Standby Hibernation). Local TTS engines moved to `airi-local-tts-engines` (2.17).
- **Key Paths**: `packages/stage-ui/src/libs/inference/` (protocol/coordinator/`gpu-resource-coordinator`, `gpu-worker-host`, `adapters/` incl. `adapters/laya.ts`, `laya-engine.ts`, `cache-utils.ts`), `packages/stage-ui/src/workers/moondream/`, `packages/stage-ui/src/workers/laya/`, `packages/stage-ui/src/libs/workers/worker.ts`, `packages/stage-ui/src/libs/workers/search/` (embedding worker + loader), `docs/design-openjev-system1-local-integration.md`, `docs/design-vram-eviction-and-standby-hibernation.md`, `docs/design-embedding-provider-support.md`. Note: WebLLM/Web-RWKV/Moondream/Laya run as workers under `packages/stage-ui/src/workers/`.
- **Content**: Message protocol (`load-model`, `run-inference`, `progress`), serialized load queues, `GpuResourceCoordinator` VRAM budget accounting and active LRU eviction under memory pressure (`CRITICAL_THRESHOLD = 0.95`), `createGpuWorkerHost` 15m inactivity TTL unloads, manifest retention for sub-2s re-hydration, and WebGPU detection.

#### 2.4 `airi-stage-ui-surfaces`
- **Target Domain**: Cross-app Control Strip (desktop Electron pill + `mode="mobile"` integration in stage-web/stage-pocket), floating Electron window overlays, `ControlStripHost.vue`/`WidgetStage`, `RendererStage.vue`, control islands, and the action-dispatch / button-catalog layer.
- **Key Paths**: `packages/stage-ui/src/components/scenarios/layout/ControlStrip.vue`, `packages/stage-ui/src/composables/use-control-strip-action.ts`, `packages/stage-ui/src/stores/settings/control-strip.ts` + `controls-island.ts`, `packages/stage-ui/src/constants/control-customizer.ts`, `packages/stage-ui/src/components/scenes/ControlStripHost.vue` (exported as `WidgetStage`), `RendererStage.vue`, `apps/stage-tamagotchi/src/renderer/pages/index.vue`, `apps/stage-web/src/pages/index.vue`, `apps/stage-pocket/src/pages/index.vue`, `packages/stage-pages/src/pages/settings/stage/index.vue`.
- **Content**: One shared `ControlStrip.vue` rendered in three app shells via a `mode` prop; `DEFAULT_BUTTONS` vs `DEFAULT_MOBILE_BUTTONS` selected on `isStageTamagotchi()`; `BUTTONS_CATALOG_VERSION` gating + keyed merge (do NOT bump to add buttons); `useControlStripAction` dispatcher + `control-strip:*` CustomEvent bus + `airi-control-strip-actions` BroadcastChannel; desktop-only event listeners (open-customizer/open-settings) that web/pocket do NOT implement; opposite-edge chatbox rule for `dockedEdge`; notch-mode geometric hit-testing and click-through; portrait vs landscape integration planes. Pitfalls: version bump wipes user layouts, `useLocalStorage` vs ManualReset for `buttons`, shared localStorage key for fadeOnHoverEnabled, `stageViewControlsEnabled` transparency trap, stale mobile-revamp doc naming unbuilt files.

#### 2.5 `airi-live2d-dsl-interpreter`
- **Target Domain**: Live2D Scripting DSL Virtual Machine & Kinetic Staging Engine.
- **Key Paths**: `docs/design-live2d-dsl-interpreter-spec.md`, `docs/handoff-live2d-dsl-phase2.md`, `packages/stage-ui-live2d/src/components/scenes/live2d/Model.vue`.
- **Content**: `pixi-live2d-display` instruction parser, `VarFloats` reactive heap (conditional guards & state modifiers), Sequencer pipeline (`start_mtn`, `clear_exp`), `change_cos` zero-latency WebGL costume hot-swapping, and `Live2DStageManager` delta ticking loop.

#### 2.6 `airi-generative-motion-vrma`
- **Target Domain**: Text-to-VRMA Generative Motion & Skeletal Retargeting Engine.
- **Key Paths**: `docs/proposal-text-to-vrma-system.md`, `docs/design-text-to-motion.md`, `@pixiv/three-vrm-animation`, `generate_motion` tool call, IndexedDB motion cache (`"jumping_jacks"`), Rehearsal Room motion sandbox.
- **Content**: Compiling LLM JSON keyframes into `.vrma` binary buffers in the browser, Mixamo-to-VRM bone retargeting maps, Euler-to-quaternion GLB builders, bone rotation safety clamping, and synchronized motion playback via `<|ACT:motion="..."|>`.

#### 2.7 `airi-attention-ecology-vision`
- **Target Domain**: Continuous Vision Perception & Attention Ecology Gate.
- **Key Paths**: `docs/design-attention-ecology-screen-watching.md`, `packages/stage-ui/src/stores/modules/screen-watcher.ts`, `packages/stage-ui/src/stores/modules/vision/orchestrator.ts`, `docs/proposal-vision-witness.md`.
- **Content**: Cascaded Salience Gate (pHash → CLIP vision embedding & novelty scoring → WASM OCR / RWKV-7 gate → VLM forwarder), privacy app exclusion filters, push/pull cognitive mechanics, and Vibe Island integration.

#### 2.8 `airi-model-customizer`
- **Target Domain**: The inline **ModelCustomizer** widget (`ModelCustomizer.vue`) — the embedded per-model capability editor used by all four model-type settings panels (VRM/Live2D/Spine/MMD) and the Rehearsal Room acting sandbox.
- **Key Paths**: `packages/stage-ui/src/components/scenarios/settings/model-settings/ModelCustomizer.vue`, `vrm-expressions.vue`, `live2d.vue`, `mmd.vue`, `spine.vue`, `apps/stage-tamagotchi/src/renderer/components/chat/chat_rehearsal.vue`, `packages/stage-ui/src/stores/display-models.ts` (`getOrLoadModelCapabilities`), `packages/stage-ui-three/src/stores/model-store.ts` (`discoveredMeshes`, `setMeshVisibility`), `docs/design-model-customizer.md`.
- **Content**: Universal 4-format expression/motion explorer driven by indexed model capabilities (works with model off-stage); per-type preview dispatch (`triggerExpressionEffect`/`triggerMotionEffect`); ACT emotion and motion mapping + `<|ACT:...|>` insert-token contract; rename/visibility/favorite/idle-cycle toggles; and the mesh-part wardrobe builder (outfits + mesh names) expanding into a third domain. **Disambiguation**: this is the *inline widget*; the floating window is `airi-controlstrip-customizer`.

#### 2.9 `airi-controlstrip-customizer`
- **Target Domain**: The floating **Control Strip Customizer** window — user-facing "Customizer" (NOT the inline ModelCustomizer widget).
- **Key Paths**: `apps/stage-tamagotchi/src/main/windows/customizer/index.ts`, `apps/stage-tamagotchi/src/renderer/pages/customizer.vue`, `packages/stage-ui/src/constants/control-customizer.ts` (`CUSTOMIZER_CATALOG`), eventa IPC (`electronCustomizerToggleVisibility`, `electronGetCustomizerWindowState`), `apps/stage-tamagotchi/src/renderer/pages/index.vue`.
- **Content**: Floating glassmorphic configuration panel (opened from Control Strip / tray / hotkey) tweaking stage, captions, actor/wardrobe, Gemini, and system-window state in real time via direct Pinia store binding. `desktopOnly` items gate the desktop multi-window managers. **Disambiguation**: this is the *floating window*; the embedded settings widget is `airi-model-customizer`.

#### 2.10 `airi-caption-subsystem`
- **Target Domain**: Captions/subtitles across all render surfaces — standalone Electron caption window, DatingSim inline panel, head-tethered comic-bubble plank, and the shared `'airi-caption-overlay'` BroadcastChannel streaming protocol.
- **Key Paths**: `apps/stage-tamagotchi/src/main/windows/caption/`, `apps/stage-tamagotchi/src/renderer/pages/caption.vue`, `packages/stage-ui/src/components/scenes/CaptionPanel.vue`, `packages/stage-ui/src/components/scenes/HeadTetheredCaption.vue`, `packages/stage-ui/src/composables/use-speech-caption-player.ts`, `packages/stage-ui/src/stores/settings/captions.ts`.
- **Content**: The segment/isActive streaming protocol, CaptionPanel segment highlighting, Live2D baked-in motion Text captions, Sentence-Sync TTS player, caption settings (docking, follow-stage, head-tether, opacity, layout mode), and the desktop-only-with-shared-in-scene-behavior distinction. Peer skills: `airi-broadcast-channels`, `airi-speech-pipeline`.

#### 2.11 `airi-stage-mate-unity`
- **Target Domain**: Stage-Mate — the Unity/VRM native sidecar (`apps/stage-mate`): workspace purity rules, harness WebSocket protocol, C# sidecar runtime, upstream patches, batch builds.
- **Key Paths**: `apps/stage-mate/unity-src/Assets/StageMate/`, `apps/stage-mate/unity-src/Patches/`, `apps/stage-mate/scripts/setup.ts` / `build.ts`, `apps/stage-mate/CANONICAL_MATE_ENGINE_COMMIT`.
- **Content**: The never-edit-`mate-engine/` rule and overlay sync, `ws://localhost:6171` mock harness + `stage:vrm` wire protocol, StageMateSocket/Bridge/StateSync C# runtime, VRM model drivers, camera/viewport/shadow rigs, runtime log split (stagemate-runtime.log vs Player.log), and platform-specific UniWindowController transparency. Peer skill: `airi-character-rendering`.

#### 2.12 `airi-model-preview-caching`
- **Target Domain**: Offscreen avatar preview thumbnails and cache lifecycle (existing skill, previously missing from catalog).
- **Key Paths**: `.agents/skills/airi-model-preview-caching/SKILL.md`.
- **Content**: Per-format framing, transparent trimming, animation settling, WebP caching, refresh/reprocessing and catalog synchronization. Live rendering belongs to airi-character-rendering.

#### 2.13 `airi-speech-runtime`
- **Target Domain**: Speech intent lifecycle and audible playback ordering.
- **Key Paths**: `packages/stage-ui/src/services/speech/pipeline-runtime.ts`, `packages/pipelines-audio/src/speech-pipeline.ts`, `packages/stage-ui/src/components/scenes/ControlStripHost.vue`.
- **Content**: Local/remote intents, host registration, flush/end/cancel distinction, bus limits, actor timing, cleanup and verification.

#### 2.14 `airi-conversational-pacing`
- **Target Domain**: Thinking fillers and dynamic spoken asides.
- **Key Paths**: `packages/stage-ui/src/libs/pacing/`, `packages/stage-ui/src/composables/use-turn-pacing.ts`.
- **Content**: Turn/attempt accounting, category selection, prewarm/cache, bounded fallback synthesis, cancellation and answer handoff. Separates implemented policy from proposal text.

#### 2.15 `airi-rwkv-webgpu-engine`
- **Target Domain**: RWKV-7 G1 RNN model execution, `@cryscan/web-rwkv-wasm` runtime, `.prefab` CBOR quantization pipeline, offline weight conversion, OPFS caching, and cleanroom verification harness.
- **Key Paths**: `packages/stage-ui/src/workers/web-rwkv/`, `packages/stage-ui/src/libs/inference/adapters/web-rwkv.ts`, `packages/stage-ui/src/pages/settings/providers/chat/web-rwkv.vue`, `scripts/tests/rwkv-harness/`, `docs/design-web-rwkv-quantization-architecture.md`, `docs/design-rwkv-persona-foundry-and-state-cartridges.md`, `docs/project-rwkv-cleanroom-harness-plan.md`.
- **Content**: RWKV-7 G1 architecture, `Session.from_prefab` instant boot and zero-degradation offline CBOR quantization, single-slot OPFS model cache, Hugging Face prefab distribution (`dasilva333/rwkv7-g1-webgpu-prefabs`), maintenance tools (`convert_safetensors.py`, `bake-prefab.sh`, `verify-prefab.mjs`), and the RWKV Persona Foundry state distillation architecture.

#### 2.16 `airi-background-removal`
- **Target Domain**: Anime background removal (IS-Net), raw-ORT session worker, mask compositing with sensitivity curve, sticker/card cutout flows, model cache entries.
- **Key Paths**: `packages/stage-ui/src/workers/background-removal/worker.ts`, `packages/stage-ui/src/libs/inference/adapters/background-removal.ts`, `packages/stage-ui/src/libs/stickers/image-convert.ts`, `docs/design-background-removal-isnet.md`.
- **Content**: IS-Net anime single-model policy, `img`-in/`mask`-out raw session contract, `bg-removal-cache` weights lifecycle, anchored-normalization sensitivity curve, sticker upload dialog and card editor integration. MODNet history uses airi-local-inference-engines.

#### 2.17 `airi-local-tts-engines`
- **Target Domain**: Local neural TTS engines end-to-end — Kokoro, Pocket TTS, MOSS-TTS-Nano, Ming browser workers, adapters, voice-clone/design profiles, per-language bundles, cache eviction.
- **Key Paths**: `packages/stage-ui/src/workers/{kokoro,pocket-tts,moss,ming3}/`, `packages/stage-ui/src/libs/inference/adapters/{kokoro,pocket-tts,ming3}.ts`, `packages/stage-ui/src/stores/providers/{moss,pocket,ming3}-audio-utils.ts`, `packages/stage-ui/src/stores/providers/registry/speech.ts`, `packages/stage-ui/src/stores/providers/ming3-catalog.ts`, `packages/stage-ui/src/libs/inference/cache-utils.ts` (per-engine trio + `evictOther*` single-slot), `packages/stage-ui/src/components/scenarios/settings/ModelCacheManager.vue`, `packages/stage-pages/src/pages/settings/providers/speech/`, `docs/analysis-ming3-tts-viability.md`, `docs/analysis-pocket-tts-viability.md`, `docs/research-moss-tts-nano-report.md`.
- **Content**: Engine-by-engine worker/adapter contracts, voice-profile persistence (content-hash ids, conditioned-artifact caching in metadata, no blob store for text-only designs), per-language bundle layouts, single-active-variant eviction rules, per-engine input sanitizers (strip vs preserve brackets), UST/tag interplay, settings search ranking, onboarding recognition lists. Generic worker machinery stays in airi-local-inference-engines; synthesis intents in airi-speech-runtime; UST/transforms in airi-speech-pipeline.

#### 2.18 `airi-stage-radial-menu`
- **Target Domain**: Stage Radial Menu — right-click in-scene circular quick-action wheel, head/torso spatial tethering across 4 avatar engines, polar slice geometry, SVG annular paths, 3D parallax tilt, nested sub-wheels (size, snap, mode, layers, monitor), auto-scaling, and Web Audio feedback.
- **Key Paths**: `packages/stage-ui/src/components/scenes/HeadTetheredRadialMenu.vue`, `packages/stage-ui/src/components/scenes/RendererStage.vue`, `packages/stage-shared/src/utils/radial-geometry.ts`, `apps/stage-tamagotchi/src/renderer/pages/actor.vue`, `docs/design-stage-radial-menu.md`.
- **Content**: Pure nested radial pie menu hierarchy (Root 5/6 wedges → Size, Snap compass, Interaction Mode, Layers, Monitor), 60 FPS head-tracking `requestAnimationFrame` loop, torso offset clamping, 4-runtime avatar anchor matrix (VRM/MMD/Spine bone projection vs Live2D viewport-centering fallback), 3D perspective parallax tilt (`computeParallaxTilt`), compact viewport auto-scaling (`menuScale`), magnetic cursor slice snapping via `atan2`, drag-conflict suppression (`dist <= 8`), and Web Audio oscillator sound effects. Peer skills: `airi-stage-ui-surfaces`, `airi-character-rendering`.

#### 2.19 `airi-beat-sync-choreography`
- **Target Domain**: Audio-reactive Beat Sync & AI Choreography — audio capture, `BeatSyncVibeTracker`, `BeatSyncTempoEstimator`, Live2D energy-modulated dancing, VRM energy-tier `.vrma` clip playback, FlowMDM AI choreography orchestration, per-character `AiriExtension.beatSync` persistence, and Control Strip / Chat Quick Settings surfaces.
- **Key Paths**: `.agents/skills/airi-beat-sync-choreography/SKILL.md`, `packages/stage-shared/src/beat-sync/{detector,eventa,settings,types,vibe}.ts`, `apps/stage-tamagotchi/src/renderer/beat-sync.main.ts`, `packages/stage-ui-live2d/src/composables/live2d/beat-sync.ts`, `packages/stage-ui-live2d/src/components/scenes/live2d/Model.vue`, `packages/motion-choreography/src/`.
- **Content**: Dual Tempora beat + 30 Hz Vibe/Tempo emission (`BeatSyncVibeTracker` 30s rolling p10/p90 dBFS normalization, `BeatSyncTempoEstimator` 6s onset autocorrelation with 120 BPM prior), BPM-scaled VRM clip speed (`clamp(bpm/120, 0.5, 2.0)`) vs energy-tier intensity selection, Live2D `strength` × `energy` modulation, per-character `AiriExtension.beatSync` storage, and Control Strip `BeatSyncPopover` / `ChatOptionsCapabilitiesView` integration. FlowMDM diffusion/compilation stays in `airi-generative-motion-vrma`; Control Strip shell rules stay in `airi-stage-ui-surfaces`.

---

### 🟣 Phase 3: Module Systems, Cognition & Memory

#### 3.1 `airi-onboarding-v3`
- **Target Domain**: Canonical Onboarding V3 18-Step Architecture, Quick Start (60s), & Modular Pruning.
- **Key Paths**: `packages/stage-ui/src/components/scenarios/dialogs/onboarding/v3/`, `docs/design-onboarding-v3.md`, `docs/design-onboarding-v3-emotions.md`.
- **Content**: Canonical 18-step semantic journey, Quick Start (60s) instant mode, 5-item sliding-window stepper, 6 curated Archetypes and dynamic module pruning, `useOnboardingV3Draft` isolation, and atomic starter-card commit. *(Note: Legacy `airi-onboarding-v2` under `v2/` is deprecated reference only).*

#### 3.2 `airi-mcp-integration`
- **Target Domain**: Model Context Protocol (MCP) Server Integration.
- **Key Paths**: `apps/stage-tamagotchi/src/main/services/airi/mcp-servers/`, `packages/stage-ui/src/stores/mcp-tool-bridge.ts`, `mcp.json`.
- **Content**: Electron stdio MCP service manager, tool listing and invocation IPC bridge (`window.__AIRI_MCP_BRIDGE__`), builtin meta-tools (`mcp_list_tools`, `mcp_call_tool`), and configuration schemas.

#### 3.3 `airi-discord-integration`
- **Target Domain**: Discord Bot Integration & Multi-Modal Routing.
- **Key Paths**: `apps/stage-tamagotchi/src/main/services/airi/discord/`, `packages/stage-ui/src/stores/modules/discord.ts`.
- **Content**: Main process Discord gateway service, slash command registration (`COMMANDS_VERSION`), image attachment vision routing, and tool availability fallthrough.

#### 3.4 `airi-memory-systems`
- **Target Domain**: The Eight Pillars of Memory — hub / map-of-maps skill.
- **Key Paths**: `packages/stage-ui/src/stores/` (memory-* stores, event-log, background), `packages/stage-ui/src/database/repos/`, `docs/data-catalog.md`, `docs/design-timeline-flat.md`.
- **Content**: Deliberately thin map-of-maps: locates each of the eight pillars (chat sessions, text journal, short-term, echo chips, lifetime, image journal, event log, provisioning) with store → repo → namespace key → universe tagging → prompt-injection point, then defers depth to the eight dedicated pillar skills (3.13–3.20) plus retrieval (3.8), consolidation (3.9), and Memory UI (5.10). Owns the `local:*` vs `localforage` storage boundary, the session-store injection spine, and the flat-`universeId` isolation rules.

#### 3.5 `airi-prompt-builder-engine`
- **Target Domain**: System prompt composition, session context and Producer suggestions.
- **Key Paths**: `packages/stage-ui/src/stores/modules/airi-card.ts` (`buildSystemPrompt`), `packages/stage-ui/src/stores/chat/session-store.ts` (`refreshActiveSystemMessage`, `buildShortTermMemoryContext`), `packages/stage-ui/src/composables/use-producer.ts`, `packages/stage-ui/src/stores/dating-sim.ts`.
- **Content**: Composing persona, acting and gated artistry/journal instructions; Dating Sim scenario replacement, session memory injection, head/tail pruning, and Producer user-reply suggestions. Marker execution belongs to airi-acting-cue-act-tokens; streaming normalization belongs to airi-interaction-pipelines.

#### 3.6 `airi-gemini-live-api`
- **Target Domain**: Real-Time Bidirectional Multimodal WebSocket Streaming (`google-genai`).
- **Key Paths**: `docs/design-gemini-live-api-integration.md`, `packages/stage-ui/src/stores/modules/live-session.ts`.
- **Content**: Sub-second latency WebSocket Bidi streaming (`LiveSessionStore`), mandatory `['AUDIO']` modality rule (prevents Error 1007/1011), zero-length TTS suppress hack, live marker parsing, and native tool calling.

#### 3.7 `airi-proactivity-sensory-telemetry`
- **Target Domain**: OS Sensor Polling, Environmental Telemetry & Attention Ecology Gate.
- **Key Paths**: `docs/design-proactivity-heartbeats-engine.md`, `packages/stage-ui/src/stores/proactivity.ts`.
- **Content**: OS sensor polling (Active Window Title, Program Name, AFK status, Volume, Time), 5-event rolling clipboard buffer, invisible emotion meters (Trust, Patience, Playfulness), heuristic gating, and `NO_REPLY` decision logic.

#### 3.8 `airi-memory-retrieval-engine`
- **Target Domain**: Ultimate Hybrid Memory Retrieval Engine & Ranking Architecture.
- **Key Paths**: `docs/memory_lab/retrieval-and-ranking-spec.md`, `docs/memory_lab/search-probe-harness-plan.md`, `packages/stage-ui/src/libs/search/layered-memory.ts`.
- **Content**: Tiered Router (Literal Mode for single-hop exact recall, Bridge Mode for C1 multi-hop fact linking, Detective Mode for C3 open-domain reasoning), 5W extraction schema (`who/what/where/when/why`), concept normalization, candidate search across 10+ metadata fields, and fused signal reranking.

#### 3.9 `airi-memory-consolidation-dreaming`
- **Target Domain**: Triple-Store Memory Model, Sacred Journal Rule & Dreaming Worker.
- **Key Paths**: `docs/memory_lab/design-prospective-rich-journal.md`, `docs/memory_lab/memory-schema-and-lifecycle-spec.md`, `docs/memory_lab/memory-lifecycle-and-features.md`.
- **Content**: Triple-Store Model (Ephemeral STMM, Immutable Sacred LTMM, Dynamic DRMM), Sacred Irreplaceable Journal Rule (workers derive insights but never rewrite manual entries), PCL contradiction handling with invalidation gates, Dreaming Worker, and Emotional Exhaust deltas updating global `MoodState`.

#### 3.10 `airi-interaction-pipelines`
- **Target Domain**: End-to-end Interaction & Voice Pipelines (Cross-Cutting Map-of-Maps).
- **Key Paths**: `docs/arch-chat-stt-proactivity-pipelines.md`, `packages/stage-ui/src/stores/chat.ts`, `packages/stage-ui/src/stores/modules/live-session.ts`, `packages/stage-ui/src/services/speech/`, `apps/stage-tamagotchi/src/main/services/airi/discord/index.ts`.
- **Content**: Task-selected references for input routes, streaming/hooks, and cancellation. Covers ordinary versus Gemini Live dispatch, normalized reasoning, module-level hooks, implemented stopCurrentGeneration ordering, partial-reply persistence, provider abort, and speech handoff. Intent scheduling belongs to airi-speech-runtime; fillers belong to airi-conversational-pacing.

#### 3.11 `airi-llm-dispatch-gateway`
- **Target Domain**: LLM Request Dispatch Gateway (`useLLM` store).
- **Key Paths**: `packages/stage-ui/src/stores/llm.ts`, `packages/stage-ui/src/stores/chat.ts`, `docs/arch-chat-stt-proactivity-pipelines.md`.
- **Content**: The single renderer-side LLM funnel (`stream`/`generate`/`generateObject`/`discoverToolsCompatibility`), the `StreamOptions` contract (abortSignal, waitForTools, supportsTools, lazy tools resolver, requestOverrides sanitization), the `StreamEvent` protocol, the dual-settlement stream promise, message/system-message sanitization, and the one-way per-model tools-compatibility cache. Peer skills: `airi-provider-core-registry`, `airi-tool-registry-builtin-tools`, `airi-interaction-pipelines`.

#### 3.12 `airi-tool-registry-builtin-tools`
- **Target Domain**: Tool Registry, Builtin Tool Authoring & Per-Surface Availability.
- **Key Paths**: `apps/stage-tamagotchi/src/renderer/stores/tools/builtin/index.ts`, `packages/stage-ui/src/stores/proactivity.ts`, `packages/stage-ui/src/stores/chat.ts`, `packages/stage-ui/src/stores/llm.ts`.
- **Content**: The two registries (chat `toolsResolver` + ProactivityStore `registerTools`/`resolveRegisteredTools`), the `builtinTools` factory composition and gateables, ACT-marker tool bridging, card-level `allowedTools` gating, hosted server-side tools & brain preset handshake (BrainModelPicker / BrainModelFavoriteModal), the per-surface availability matrix (desktop/secondary-windows/proactivity/Discord text+voice+steer/Gemini Live native/web-stage/pocket/VLM), tool-call rendering in chat slices and Discord outbound formatting, and builtin tool authoring. Peer skills: `airi-mcp-integration`, `airi-interaction-pipelines`, `airi-llm-dispatch-gateway`.

#### 3.13 `airi-memory-chat-sessions`
- **Target Domain**: Memory Pillar 1 — Chat Sessions & the prompt-injection spine.
- **Key Paths**: `packages/stage-ui/src/stores/chat/session-store.ts`, `packages/stage-ui/src/database/repos/chat-sessions.repo.ts`, `docs/data-catalog.md` §1.4/§1.5.
- **Content**: Session lifecycle (index, metas, generation checkpoints), universe metadata, fork/switch flows, and `buildShortTermMemoryContext`/`buildLifetimeMemoryContext` injection point.

#### 3.14 `airi-memory-text-journal`
- **Target Domain**: Memory Pillar 2 — Long-Term Text Journal (LTMM).
- **Key Paths**: `packages/stage-ui/src/stores/memory-text-journal.ts`, `packages/stage-ui/src/database/repos/text-journal.repo.ts`, `apps/stage-tamagotchi/src/renderer/stores/tools/builtin/text-journal.ts`.
- **Content**: Append-only Sacred Journal rule, `text_journal` tool write path, universe-scoped filtering, journal→search indexing.

#### 3.15 `airi-memory-short-term`
- **Target Domain**: Memory Pillar 3 — Short-Term Memory daily blocks (STMM).
- **Key Paths**: `packages/stage-ui/src/stores/memory-short-term.ts`, `packages/stage-ui/src/database/repos/short-term-memory.repo.ts`.
- **Content**: One block per character per day, `tokenBudgetPerDay`/`windowSize` card config, rebuild flows, universe-scoped day buckets.

#### 3.16 `airi-memory-echo-chips`
- **Target Domain**: Memory Pillar 4 — Echo Chips.
- **Key Paths**: `packages/stage-ui/src/stores/echo-chips.ts`, `packages/stage-ui/src/database/repos/echo-chips.repo.ts`, `docs/proposal-echo-chips-rwkv-synthesis.md`.
- **Content**: 3–5 typed chips per character, two-stage RWKV-7 salience gate + LLM tag synthesis, evidence windows.

#### 3.17 `airi-memory-lifetime`
- **Target Domain**: Memory Pillar 5 — Lifetime Artifacts / Eternal Thread.
- **Key Paths**: `packages/stage-ui/src/stores/memory-lifetime.ts`, `packages/stage-ui/src/database/repos/lifetime-memory.repo.ts`, `packages/stage-ui/src/stores/chat/grounding-assembler.ts`, `docs/memory_lab/lifetime-artifact-generation-plan.md`.
- **Content**: The 5-stage resumable provisioning synthesis (`collect → chunk → base → distill_pass_1 → distill_pass_2 → success`), universe-keyed storage, daily incremental maintenance, v2 auto-rollup rebase, and `[LIFETIME RELATIONSHIP ARTIFACT]` grounding injection.

#### 3.18 `airi-memory-image-journal`
- **Target Domain**: Memory Pillar 6 — Image Journal & Autonomous Artistry.
- **Key Paths**: `packages/stage-ui/src/stores/background.ts`, `packages/stage-ui/src/stores/modules/artistry-autonomous.ts`, `apps/stage-tamagotchi/src/renderer/stores/tools/builtin/image-journal.ts`, `docs/design-image-journal-storage.md`.
- **Content**: `BackgroundEntry` (`journal`/`selfie` types) in localforage; distinguishes the assistant-driven `image_journal` tool call from the deterministic Autonomous Artistry side-pipeline (Director 2nd-LLM → threshold gate → headless generation → journal save, invisible to the talking assistant).

#### 3.19 `airi-memory-event-log`
- **Target Domain**: Memory Pillar 7 — Event Log ledger.
- **Key Paths**: `packages/stage-ui/src/stores/event-log.ts`, `apps/stage-tamagotchi/src/renderer/components/chat/chat_event_log.vue`.
- **Content**: 500-cap bounded ledger, seven event categories, `getRecentEventsText` heartbeat injection, UI pane.

#### 3.20 `airi-memory-provisioning`
- **Target Domain**: Memory Pillar 8 — Provisioning Sessions (resumable build state).
- **Key Paths**: `packages/stage-ui/src/database/repos/provisioning-session.repo.ts`, `docs/data-catalog.md` §1.9.
- **Content**: Phase state machine, chunk-summary checkpoint persistence, resume/reprovision/restart semantics paired with pillar 5.

#### 3.21 `airi-acting-cue-act-tokens`
- **Target Domain**: The ACT token system — acting-cue orchestration protocol (emotion/motion/delay/actor tokens), cross-cutting Phase 2 rendering and Phase 3 prompt assembly.
- **Key Paths**: `packages/stage-ui/src/composables/llm-marker-parser.ts`, `packages/stage-ui/src/composables/response-categoriser.ts`, `packages/stage-ui/src/constants/prompts/character-defaults.ts`, `packages/stage-ui/src/types/chat.ts` (`rawContent`/`content`), `packages/stage-pages/src/pages/settings/airi-card/components/tabs/CardCreationTabActing.vue`, `FieldAiGeneratorModal.vue`, `apps/stage-tamagotchi/src/renderer/components/chat/chat_rehearsal.vue`, `packages/stage-ui/src/components/scenes/ControlStripHost.vue`.
- **Content**: The two official ACT formats (Short Format, JSON Chaining Format), hidden/tolerated forms (legacy bare-`>` close whitelisted for ACT/DELAY/LLM_, `|}` normalization, escapes), DELAY and ACTOR tokens, rawContent-vs-content dual-key drift contract, teaching layer (DEFAULT_ACTING_* prompts, `AiriExtension.acting`, Acting tab, Field AI Generator templates), cue-execution chain (parser → categoriser → hooks → special-token queue → VRM/Live2D), Rehearsal Room playground, Model Customizer mapping nexus, Discord outbound stripping, and the planned Onboarding-V2 Advanced-Lab acting step. Peer skills: `airi-prompt-builder-engine`, `airi-model-customizer`, `airi-character-rendering`, `airi-interaction-pipelines`, `airi-onboarding-v2`.

#### 3.22 `airi-director-orchestration`
- **Target Domain**: Autonomous Director and Studio concept decisions.
- **Key Paths**: `packages/stage-ui/src/stores/modules/artistry-autonomous.ts`, `docs/content/en/docs/manual/config/studio.md`.
- **Content**: Base/Layer stack resolution, Setups A/B/C ownership, actor manifestations, pure speech override resolution, scratchpad/note persistence, and asynchronous target identity. Image transport stays in artistry widgets.

#### 3.23 `airi-jev-decision-engine`
- **Target Domain**: TypeSafe Jev System-1 Decision Engine & Discrete Classification Coprocessor.
- **Key Paths**: `packages/stage-ui/src/stores/modules/system-one.ts`, `packages/stage-ui/src/stores/modules/system-one.test.ts`, `docs/proposal-jev-integration.md`, `docs/design-openjev-system1-local-integration.md`, `packages/stage-ui/src/stores/modules/vision/orchestrator.ts`, `packages/stage-pages/src/pages/settings/airi-card/guided.vue`, `packages/stage-ui/src/libs/providers/providers/openjev-local/index.ts`, `packages/stage-ui/src/libs/providers/providers/laya-local/index.ts`.
- **Content**: Sub-150ms parallel non-autoregressive decision network ($42/Btok); OpenRouter Decisions API transport (`POST /api/alpha/decisions`, `"type": "noul"` compatibility contract); 5-provider System 1 surface parity (`openrouter-ai`, `typesafe-ai`, `laya-local`, `openjev-local`, `opencode-go`); `useSystemOneStore` Pinia architecture; question schemas (zero-shot memory triage, candidate reranking, affect & suspicion reflex, entity classification); on-device WebGPU/WASM ModernBERT models (Laya 421M and OpenJev 151M); and multi-domain coprocessor wiring: Attention Ecology Programmable Visual Attention Gate (Domain C), AnimaDex fast voice matching & pitch/speed tuning (Domain E), streaming speech-to-motion expression gating (Domain F), memory token compaction & pre-summary curation (Domain G), and Arcade Room retro gaming co-pilot (Domain A). Peer skills: `airi-attention-ecology-vision`, `airi-animadex-wizard`, `airi-acting-cue-act-tokens`, `airi-memory-short-term`, `airi-local-inference-engines`.

---

### 🟡 Phase 4: Operational SOPs & Upstream Research

#### 4.1 `airi-i18n-localization`
- **Target Domain**: Monorepo i18n Translations & YAML Management.
- **Key Paths**: `packages/i18n/`, `scripts/yaml-manager.js`, `docs/settings-yaml.md`.
- **Content**: Using `scripts/yaml-manager.js` to locate, validate, and manage locale YAML files without brute-forcing translation keys.

#### 4.2 `airi-binary-safety`
- **Target Domain**: Binary Asset Serialization & Vue 3 Proxy Handling.
- **Key Paths**: `packages/stage-ui/src/database/storage.ts`, `stores/display-models.ts`.
- **Content**: Preventing Vue 3 proxy destruction of `File`/`Blob` objects during `JSON.stringify()`. Using `toRaw()` and lightweight metadata catalogs with on-demand binary loading.

#### 4.3 `airi-codebase-verification`
- **Target Domain**: Validation Commands & Verification Workflows.
- **Key Paths**: `AGENTS.md`, workspace `package.json` scripts.
- **Content**: Selecting minimal verification targets (`pnpm -F <workspace> typecheck`, workspace builds), handling Electron vs web typechecks, git status reporting rules, and fork release safety constraints.

#### 4.4 `airi-prefix-cache-alignment`
- **Target Domain**: LLM Prefix Cache Alignment & Prompt Compilation Optimization.
- **Key Paths**: `docs/proposal-prefix-cache-alignment.md`, `docs/proposal-director-cache-alignment-analysis.md`, `packages/stage-ui/src/stores/chat/session-store.ts`.
- **Content**: Multi-phase prompt compilation layout geometry for DeepSeek, OpenRouter & Gemini to prevent KV prefix cache invalidation across automated sub-loops, drastically reducing LLM latency and token costs.

#### 4.5 `airi-roadmap-upstream-research`
- **Target Domain**: Project Roadmap Navigation, Proposal RFC Analysis, Fork Research & Upstream Syncing.
- **Key Paths**: `docs/content/en/docs/chronicles/roadmap.md`, `docs/memory_lab/`, `docs/` proposal RFCs, fork diff tools (`git remote`).
- **Content**: Evaluating unbuilt features, reading architectural proposals, inspecting upstream repository changes, comparing divergent fork paths, and planning feature implementations safely without scope creep.

#### 4.6 `airi-release-packaging-deploy`
- **Target Domain**: Shipping AIRI artifacts and deploying services — stable releases, electron-builder packaging, CI matrix, mobile packaging, Docker/docs deploys, edge-worker deploys.
- **Key Paths**: `release-tamagotchi.yml`, `apps/stage-tamagotchi/` (electron-builder config, `release:win`/`release:mac`), `apps/stage-pocket/` (Capacitor), `apps/stage-web/` (Docker/Pages), `apps/stage-edge/` (Cloudflare).
- **Content**: Version stamping/git-tag/notes workflow, user-centric release note voice ("You can now...", audience breakdown, footnote commit tracing), SignPath code signing + Apple notarization (CSC_CONTENT/APPLE_ID), `latest*.yml` auto-update feeds, Android APK + iOS IPA via Capacitor, ghcr.io Docker images, GitHub Pages docs deployment, Cloudflare worker deploys, and gh CLI release-upload auth quirks.

#### 4.7 `airi-ota-ergosphere-updater`
- **Target Domain**: Over-The-Air (OTA) Application Updates via Ergosphere Architecture.
- **Key Paths**: `.agents/skills/airi-ota-ergosphere-updater/SKILL.md`, `docs/proposal-ota-app-updates-ergosphere.md`, `docs/plan-ota-ergosphere-implementation.md`, `docs/design-desktop-update-checker.md`, `apps/stage-tamagotchi/src/launcher/index.ts`, `apps/stage-tamagotchi/ergo.config.ts`, `apps/stage-tamagotchi/electron.vite.config.ts`, `apps/stage-tamagotchi/src/main/services/electron/auto-updater.ts`, `packages/electron-eventa/src/electron-updater/`, `apps/stage-edge-updates/`.
- **Content**: Immutable launcher shim bootstrap; dynamic JavaScript/Vue bundle loading; Ed25519 cryptographic signature verification; crash watchdog with splash milestone relay (`updaterService.reportHealthy()`) and atomic rollback on boot crash; unhashed `assets/build-info.js` chunk isolation to preserve CDN chunk caching; Cloudflare R2 bucket (`airi-updates`) and edge worker distribution with non-blocking KV telemetry (`ctx.waitUntil`); and update channel switching (`stable`, `canary`, `dev`, `nightly`). Peer skills: `airi-release-packaging-deploy` (binary packaging), `airi-app-entry-wiring` (window bootstrap), `airi-ipc-eventa` (typed contracts).

#### 4.8 `airi-code-testing-hygiene`
- **Target Domain**: TypeScript Reactive Safety, Deep Module Cohesion, Fallback Precedence, Vitest Bug Reproduction & Import Boundary Hygiene.
- **Key Paths**: `.agents/skills/airi-code-testing-hygiene/SKILL.md`, `packages/*/src/**/*.ts`, `packages/*/src/**/*.test.ts`, `docs/project-testing-parity.md`.
- **Content**: Eliminating inline object/array fallback references (`?? {}`, `?? []`) in reactive getters/computed/watchers/stores, deep-module boundaries over shallow pass-through file shuffling, strict `??` vs `||` precedence, mandatory failing regression tests with `Issue #` naming and `// ROOT CAUSE:` comment blocks before bug patching, prohibiting test-only import hacks (`as unknown as`) to hide circular dependencies, Vue testing and reactivity invariants (never mock Pinia/core stores, headless async `nextTick` / microtask settling, `shallowRef` for heavy engine instances, `storeToRefs` destructuring guard), and Vue SFC hygiene (script→template→style order, split triggers, thin views, typed props/emits).

#### 4.9 `airi-infra-library-references`
- **Target Domain**: Generic library lookups (UnoCSS, tsdown, pnpm, VueUse) and translation-friendly docs prose — task-selected references with fork vetoes.
- **Key Paths**: `.agents/skills/airi-infra-library-references/SKILL.md`, `references/` (`unocss.md`, `tsdown.md`, `pnpm.md`, `vueuse.md`, `prose.md`), `uno.config.ts`, `packages/ui/`.
- **Content**: Router loading one reference per task; UnoCSS grouped class arrays with attributify banned, `useDark({ disableTransition: false })`, ManualReset storage semantics for Control Strip layouts, Chromatic-over-hex theming, scoped pnpm workspace commands, tsdown external/dep rules, and prose limits with user-centric release framing. Domain behavior stays in peer skills.

#### 4.10 `airi-enforce-rules-for-ai-tone`
- **Target Domain**: Eliminating AI Boilerplate, Robot Tone & Machine Artifacts.
- **Key Paths**: `.agents/skills/airi-enforce-rules-for-ai-tone/SKILL.md`, `packages/i18n/`, documentation, PR/commit text.
- **Content**: Enforcing rules against AI-generated style markers across English and Chinese texts. Strips developmental leftovers, empty reassurance padding, inflated metaphors, connective chains ("不仅……更……", "进行", "闭环"), unnecessary decorative emoji/symbols, and vague consensus claims. Ensures strings read naturally for end users.

---

### 🟠 Phase 5: Feature-Dense UI Surfaces

#### 5.1 `airi-desktop-chatbox`
- **Target Domain**: The desktop (stage-tamagotchi Electron) chat window as a whole: the `pages/chat.vue` hub, its hamburger Workspace Routes and the 9 sub-views (Chat View, Director's Monitor, World Bible, Studio, Media Library, Eternal Thread, Event Ledger, Notes, Rehearsal), the desktop composer host, chat message bubbles, toolbar strips, context menus, journal chips, grounding panel, ACT/Director-note bubbles — plus a concise map of the three (+1) distinct chatboxes (desktop, web/pocket portrait `MobileWhisperSheet`, web/pocket landscape `Layouts/InteractiveArea`, and WhisperDock as input-dock-only).
- **Key Paths**: `apps/stage-tamagotchi/src/renderer/pages/chat.vue`, `packages/stage-layouts/src/components/Layouts/ChatOptionsPopover.vue`, `apps/stage-tamagotchi/src/renderer/components/chat/` (`chat_messages.vue`, `chat_director.vue`, `chat_world.vue`, `chat_studio.vue`, `chat_media.vue`, `chat_lifetime.vue`, `chat_event_log.vue`, `chat_notes.vue`, `chat_rehearsal.vue`), `apps/stage-tamagotchi/src/renderer/components/InteractiveArea.vue`, `packages/stage-ui/src/components/scenarios/chat/` (`history.vue`, `assistant-item.vue`, `user-item.vue`, `response-part.vue`, `tool-call-block.vue`, `DirectorNoteBubble.vue`, `WhisperDock.vue`, `WhisperComposerBar.vue`, `components/action-menu/index.vue`), `packages/stage-layouts/src/components/Widgets/ChatArea.vue`.
- **Content**: Task-selected references for workspace navigation, chat options & dashboard, composer, and transcript rendering. Covers both route arrays, wrapper refs, hierarchical Chat Options popover (4-root subviews, particle atmospheres, theme widget), right dashboard context panel (View Mode vs. Customize Mode, module vs. sandbox widget taxonomy, persisted layout store), draft/attachment lifecycle, implemented Stop, suggestions, action-menu wiring, grounding, journal previews, actor-free rendering, and streaming performance. Domain execution stays in peer skills.

#### 5.2 `airi-card-editor-wizard`
- **Target Domain**: AIRI Card Editor, Character Creation Wizard (9-tab guided flow suite: Identity, Cognition, Generation, Acting, Artistry, Modules, Proactivity, Tools, ProductionStudio), Card Import modal.
- **Key Paths**: `packages/stage-pages/src/pages/settings/airi-card/index.vue`, `guided.vue`, `tabs/`, `components/CardImportWizard.vue`; card data layer: `packages/stage-ui/src/stores/modules/airi-card.ts`.
- **Content**: Schema-driven tab navigation, Identity/Cognition/Generation/Acting/Artistry/Modules/Proactivity/Tools/ProductionStudio tab responsibilities, SillyTavern metadata mapping in the import wizard, and edit-vs-preview flows. Avoids re-saving the whole card during wizard edits (write only mutated `extensions.airi` slice).

#### 5.3 `airi-scenes-backgrounds`
- **Target Domain**: Stage background layers, scene style galleries, background picker dialogs, background store.
- **Key Paths**: `packages/stage-ui/src/components/scenes/RendererStage.vue`, `packages/stage-ui/src/components/scenarios/dialogs/stage-background-picker/StageBackgroundPicker.vue`, `packages/stage-pages/src/pages/settings/scene/index.vue`, `packages/stage-ui/src/stores/background.ts` (localforage `bg-{nanoid}` + `airi:background-sync`).
- **Content**: Layer ordering vs. stage model (`Z` offsets), picker dialog flows, per-card `activeBackgroundId`, background-store storage/sync contract. Pitfall: background blobs are **not** in the `storage` outbox — reconciliation is handled by `reconcileBackgrounds()` in the sync engine.

#### 5.4 `airi-dating-sim-engine`
- **Target Domain**: Dating Sim game layer, storyline presets, overlay UI, mood/intimacy state machine.
- **Key Paths**: `packages/stage-ui/src/stores/dating-sim.ts`, `packages/stage-ui/src/components/scenes/DatingSimOverlay.vue`, `StorySelectorModal.vue`, `constants/dating-sim/storylines.ts`.
- **Content**: Amagami-inspired mechanics — intimacy/tension/action points, mood state computation (`low/normal/high/max`), branching choices, storyline presets, motion/expression triggers. Pitfall: dating-sim state is **ephemeral localStorage** (not synced), and its system-prompt injections override `card.scenario` when active.

#### 5.5 `airi-artistry-comfyui-widgets`
- **Target Domain**: Image-generation widgets, ComfyUI bridge, `image_journal` tool, autonomous artistry.
- **Key Paths**: `apps/stage-tamagotchi/src/renderer/stores/tools/builtin/widgets.ts`, `image-journal.ts`; `apps/stage-tamagotchi/src/main/services/airi/widgets/` (`artistry-bridge.ts`, `providers/comfyui.ts`); `packages/stage-ui/src/stores/modules/artistry.ts`, `artistry-autonomous.ts`.
- **Content**: Widget window lifecycle (spawn/bg/inline), ComfyUI workflow selection, `image_journal` tool contracts, director-note grading loop. Pitfall: all widget→renderer events cross processes — match `airi:*` BroadcastChannel or Eventa contract exactly. Deep ComfyUI protocol (upload rules, placeholder contract, endpoint surface, exposed-fields security boundary) is covered by peer skill `airi-comfyui-provider-bridge`.

#### 5.6 `airi-broadcast-channels`
- **Target Domain**: Cross-window `BroadcastChannel` relay registry (25+ channels) and multi-window state synchronization.
- **Key Paths**: `grep -r "useBroadcastChannel" packages/ apps/` (channel names source of truth), plus Rosetta §13.
- **Content**: Complete channel registry with publisher/subscriber roles, message payloads, and lifecycle. Pitfall: two API styles coexist — `useBroadcastChannel` (VueUse) and raw `new BroadcastChannel`; naming is inconsistent (`airi-kebab` / `airi:snake` / odd `airi::beat-sync` double-colon); adding a channel requires registering payload types in every consuming window. **Canonical registry lives in `docs/rosetta-stone.md` §13** (now verified against 28 channels in source) — this skill references and explains those channels rather than re-listing them, and must keep Rosetta §13 updated when a channel is added or removed.

#### 5.7 `airi-modular-outfits-system`
- **Target Domain**: Character `outfits` in the `AiriExtension` schema, Live2D/VRM costume variants, and visual-asset manifestations.
- **Key Paths**: `packages/stage-ui/src/types/card.schema.ts` (`outfits` field), `packages/stage-ui/src/stores/modules/airi-card.ts`, `docs/design-modular-outfits-system.md`, `docs/design-live2d-multimoc-changecos.md`.
- **Content**: `AiriOutfit` structure, outfit→display-model and outfit→visual_asset manifestation mapping, and how outfit switching propagates through the card and renderer. Pitfalls: not a standalone store — it rides on the card schema (Phase 1.5) and Live2D/VRM rendering (Phase 2.1). Cross-link to both.

#### 5.8 `airi-provider-ui-pages`
- **Target Domain**: Provider Settings UI Pages, Category Cards, Inline Configuration Panels & Validation Composables.
- **Key Paths**: `packages/stage-pages/src/pages/settings/providers/` (`chat/`, `speech/`, `transcription/`, `vision/`, `embed/`), `packages/stage-ui/src/components/scenarios/providers/provider-settings-layout.vue`, `packages/stage-ui/src/components/scenarios/dialogs/onboarding/v2/step-provider-configuration.vue`, `packages/stage-ui/src/composables/use-provider-validation.ts`.
- **Content**: Provider settings UI panels, category filtering (chat, speech, transcription, vision, embed), inline credential forms in onboarding vs full settings pages, and live connection testing with `useProviderValidation`.

#### 5.9 `airi-vrm-vhack-studio`
- **Target Domain**: Hacker Studio VRM adapter/shell & Live VRM Binary Modding Studio.
- **Key Paths**: `docs/design-hacker-studio.md`, `packages/stage-ui/src/components/scenarios/settings/model-settings/hacker-studio/` (`HackerStudioShell.vue`, `adapters/vrm/`, `adapters/live2d/`, `adapters/spine/`, `composables/use-hacker-studio.ts`, `domain/`, `use-hacker-studio-host.ts`, `use-live2d-hacker-studio-host.ts`), `vrm.vue`, `live2d.vue`.
- **Content**: Model-agnostic shell/controller, VRM adapter (MToon controls, texture replacement/gamma, GLB repacker, Parts), Live2D adapter (Pixi baseTexture swap/restore, JSZip atlas rewrite, PNG-only uploads, ZIP-source export gating), and Spine adapter (TextureAtlasPage bridge, GLTexture swap/restore, ZIP rewrite with atlas UV/PMA preservation). The legacy `vhack.ts`/`lhack.ts` stores and both old panels are retired.

#### 5.10 `airi-memory-ui-pages`
- **Target Domain**: Memory settings pages and job controls.
- **Key Paths**: `packages/stage-pages/src/pages/settings/modules/` (`memory-short-term.vue`, `memory-long-term.vue`, `memory-lifetime.vue`, `memory-signals.vue`, `components/LifetimeProvisioningModal.vue`, `components/LifetimeHistoryModal.vue`).
- **Content**: Current Short-Term, Long-Term, Lifetime and Signals pages; provisioning/history dialogs; loading/error/progress, character filters, resume versus restart, and close versus cancellation. Documents the current hardcoded global lifetime scope. The four-lane Hub remains a plan, not an implementation claim.

#### 5.11 `airi-animadex-wizard`
- **Target Domain**: The AnimaDex Wizard — 4-step cast-to-card guided synthesis (bundled 36k-character tuple catalog, sticky character-bindings localStorage map, model auto-linking, LLM voice/story/synthesis pipelines, multi-actor card assembly).
- **Key Paths**: `packages/stage-pages/src/pages/settings/airi-card/guided.vue` (1929-line monolith, mapped with line anchors), `packages/stage-ui/src/stores/animadex-wizard.ts`, `packages/stage-ui/src/stores/custom-characters.ts`, `packages/stage-ui/src/components/scenarios/dialogs/model-selector/model-selector.vue` (`runAutoLinkCatalog`), `packages/stage-pages/src/pages/settings/airi-card/components/AutoVoiceConfigModal.vue` / `CustomCharacterModal.vue` / `VoiceCreatorModal.vue`, `packages/stage-ui/src/assets/animadex-catalog.json`.
- **Content**: Catalog tuple contract (`[id, copyrightIdx, name, trigger, tags, traits]`) and its consumers (load, autocomplete, Jaccard auto-link @ ≥0.3, blacklist), the `settings/airi-card/character-bindings*` sticky maps, Step-1 surface anatomy (search, chip filters, Has-Model toggle, custom characters with BLIP auto-tagging, World Dock hotbar), Step-2 roster binding (prefill from bindings map, model/voice pickers, AutoVoiceConfigModal LLM voice + idle-animation assignment), Step-3 story suggester (trope templates, `{Name}` placeholder substitution from user-profile settings, BrainModelPicker sourcing), Step-4 synthesis (deterministic 4-copy actor-slug keys, keyed-ACT-tag rules, mock-fallback dashboard, `doCreateCard` order-of-operations and CC-v3 card shape), and cross-cutting pitfalls (bindings map is localStorage-only, not BYOS-synced; tuple indices are load-bearing). Peer skills: `airi-card-editor-wizard`, `airi-card-schema`, `airi-acting-cue-act-tokens`.

#### 5.12 `airi-comfyui-provider-bridge`
- **Target Domain**: ComfyUI local image-generation backend — provider execution protocol, workflow upload/annotation UX, placeholder contract, endpoint surface, and its position as a generic `ArtistryProvider` peer to remote backends.
- **Key Paths**: `apps/stage-tamagotchi/src/main/services/airi/widgets/providers/comfyui.ts` (391-line provider), `providers/base.ts`; `packages/stage-pages/src/pages/settings/providers/artistry/comfyui.vue` (734-line settings UI); `packages/stage-ui/src/stores/modules/artistry.ts` (`ComfyUIWorkflowTemplate`, `artistry-comfyui-*` keys); `packages/stage-shared/src/artistry.ts` (`artistryComfyHealthCheck`); `generateComfyUIWeb` in `packages/stage-ui/src/stores/modules/artistry-autonomous.ts:294`.
- **Content**: API-format-only upload rule (`File > Export (API)`), prompt/image target annotation (link-array exclusion, smart auto-select, `{{IMAGE}}` burned into saved JSON at save time), template resolution order (`extra.template` > `model` > `activeWorkflowId`), `{{PROMPT}}` opt-out of auto-injection, endpoint surface (`POST /prompt` 30s, `GET /history` 5s poll/10min timeout + 1s empty-outputs race retry, `GET /view`, `POST /upload/image` `vhack_{ts}.png`, `GET /system_stats`), and the exposed-fields-only security boundary (`comfyui.ts:314-315`). Pitfalls: unexposed overrides silently dropped by design; web fallback diverges (3s/5min, `text`-only injection, no `{{IMAGE}}`). Peer skills: `airi-artistry-comfyui-widgets`, `airi-card-schema`.

#### 5.13 `airi-card-manager-hub`
- **Target Domain**: Character Card Gallery & Management Hub, responsive card grid, non-blocking avatar thumbnail resolution, card inspector, and card gallery performance optimization.
- **Key Paths**: `packages/stage-pages/src/pages/settings/airi-card/index.vue`, `components/CardListItem.vue`, `components/CardDetailDialog.vue`, `packages/stage-ui/src/components/misc/CharacterAvatar.vue`, `packages/stage-ui/src/libs/character-media-resolver.ts`, `packages/stage-ui/src/stores/modules/airi-card.ts`, `docs/data-catalog.md`.
- **Content**: Card gallery grid layout, non-blocking media resolution priority chain (Selfie -> metadata previewImage -> Live2D zip icon extraction -> fallback letter), skeleton shimmer loading state, and lazy dialog mounting (`v-if` + `defineAsyncComponent`).

#### 5.14 `airi-gateway-websocket-protocol`
- **Target Domain**: Local WebSocket Gateway & Channel Server Protocol.
- **Key Paths**: `apps/stage-tamagotchi/src/main/services/airi/channel-server/index.ts`, `apps/stage-tamagotchi/src/shared/eventa.ts`, `packages/server-runtime/src/server/index.ts`, `docs/arch-gateway-security-hardening.md`.
- **Content**: Electron main-process channel server on port `6121` (`SERVER_CHANNEL_PORT`), mandatory cryptographic `authToken` handshake, auto-healing `server-channel/config.json`, loopback (`127.0.0.1`) vs LAN (`0.0.0.0`) binding, mkcert TLS certificate management, and pairing with mobile (`stage-pocket`) / extension clients.

#### 5.15 `airi-docs-site-maintenance`
- **Target Domain**: Documentation Website Pipeline & Single-Source-of-Truth Sync.
- **Key Paths**: `docs/shared-sidebar.ts`, `docs/.vitepress/config.ts`, `docs/content/en/`, `docs/content/ja/`, `docs/content/zh-Hans/`.
- **Content**: VitePress documentation setup, `shared-sidebar.ts` single-source-of-truth syncing across web and in-app viewers, multi-locale synchronization, Markdown frontmatter standards, asset resolution rules, and strict separation between technical root docs (`docs/*.md`) and public user-facing guides (`docs/content/`).

#### 5.16 `airi-ui-design-conventions`
- **Target Domain**: AIRI UI Design Conventions, Component Selection Matrix, UnoCSS Readably Grouped Arrays, Chromatic Dynamic Theming & Palette Roles, Theme Switching Surfaces, Motion & Accessibility.
- **Key Paths**: `.agents/skills/airi-ui-design-conventions/SKILL.md`, `packages/ui/`, `uno.config.ts`, `packages/stage-ui/src/stores/settings/theme.ts`, `packages/stage-ui/src/components/widgets/SettingsThemeHeaderWidget.vue`, `packages/stage-ui/src/components/scenarios/dialogs/onboarding/v3/steps/step-appearance.vue`.
- **Content**: Component hierarchy across `@proj-airi/ui` primitives (`BasicButton`, `Button`, `GhostButton`, `IconButton`, `OverlayButton`, `FieldInput`, `Input`, `FieldCheckbox`, `Select`, `BottomDrawer`), UnoCSS multi-line class array binding conventions, Chromatic `--chromatic-hue` dynamic theming vs. static neutral surfaces, the 4 canonical theme-switching surfaces (Onboarding V3 24-color spectrum, Settings General dark-mode toggle, Settings Header widget, Control Strip `'theme-mode'` action), shape/radii/spacing standards (8px, 12px, 32px drawers, -10°/10° parallelogram skew), motion timings (200ms/250ms/500ms, `AnimatedContent`), and the component discrepancy audit.

#### 5.17 `airi-generative-widgets`
- **Target Domain**: Generative UI widgets, in-memory sandbox micro-apps, `mount_widget` lifecycle, `widgetsRepo` persistence, `buildWidgetIframeSrcdoc` isolation, reactive sidecar state sync, standalone breakout desktop windows, and floating web/pocket overlays.
- **Key Paths**: `.agents/skills/airi-generative-widgets/SKILL.md`, `packages/stage-ui/src/libs/sandbox/manager.ts`, `packages/stage-ui/src/libs/sandbox/srcdoc.ts`, `packages/stage-ui/src/database/repos/widgets.repo.ts`, `apps/stage-tamagotchi/src/renderer/components/chat/ChatWorkspaceWidgetsPanel.vue`, `apps/stage-tamagotchi/src/renderer/pages/widgets.vue`, `apps/stage-tamagotchi/src/renderer/widgets/generative/components/Generative.vue`, `docs/proposal-in-memory-sandboxes-and-edge-wasm.md`.
- **Content**: Micro-app authoring contract (`mount({ container, sidecar, onUpdate })`), CLI lifecycle (`mount_widget`, `unmount_widget`, `list_widgets`), surface routing (`--surface panel|widget`), breakout popout mechanics, IndexedDB auto-rehydration (`local:widgets/registry`), and bidirectional MCP tool bridge forwarding (`mcp-call` over `postMessage`). Pitfall: contrast with `airi-artistry-comfyui-widgets` (image-generation stage widgets vs. sandbox micro-apps).

---

## 4. Inventory and routing review

| Group | Discoverable skills |
| --- | ---: |
| Core plumbing and infrastructure | 10 |
| Character, stage, motion and sensing | 16 |
| Modules, cognition and memory | 23 |
| Operational SOPs and research | 8 |
| UI surfaces and adjacent services | 17 |
| **Total** | **74** |

The counts follow the catalog groups above, not a separate historical rollout table.

Use these examples when reviewing overlapping descriptions. They are expected ownership examples, not measured harness accuracy.

| Query | Primary skill | Boundary |
| --- | --- | --- |
| Filler cache miss prevents the next thinking phrase | airi-conversational-pacing | Retry policy and preparation |
| Speech continues after Stop in another window | airi-interaction-pipelines | Trace cancellation; then speech-runtime for intent cleanup |
| Next actor appears before previous voice finishes | airi-speech-runtime | Playback timing; Director for concept activation |
| Director steals a Layer actor's model | airi-director-orchestration | Base/Layer ownership |
| VoiceProfile bracket rules remove all speech | airi-speech-pipeline | Transformation and empty synthesis |
| Composer mic capture hallucinating on silence or STT model failing | airi-hearing-pipeline | VAD activity gating, turn recording, and streaming pipelines |
| Add a desktop workspace route | airi-desktop-chatbox | Workspace reference only |
| Mount a generated news or weather component into the sidepanel | airi-generative-widgets | In-memory sandbox widget lifecycle; ComfyUI uses artistry-comfyui-widgets |
| Bash script or Node code fails inside virtual workspace RAM disk | airi-sandbox-virtual-workstation | POSIX sandbox runtime; widget mounting uses airi-generative-widgets |
| Resume a lifetime job from its dialog | airi-memory-ui-pages | Controls; provisioning skill for job engine |
| Persona refresh deletes environmental context | airi-prompt-builder-engine | Context classification and pruning |
