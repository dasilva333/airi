---
name: airi-caption-subsystem
description: >-
  Build/debug captions and subtitles: Electron overlay, DatingSim panel, head-tethered
  speech bubbles across Live2D/VRM/MMD/Spine, Sentence-Sync TTS highlighting,
  streaming segments, docking, themes, visibility. Caption behavior across surfaces,
  including Stage-Mate bridge.
---

# AIRI Caption & Subtitle Subsystem

Captions are a single **publisher/ subscriber BroadcastChannel protocol** (`airi-caption-overlay`) feeding up to four conceptually distinct render surfaces. Know which surface you're touching before editing — windowed features only exist on desktop Electron; the in-scene plank and dating-sim panel are renderer-agnostic.

```
                    Speech STT / LLM / TTS / motion Text
                                 │
                                 ▼
              [ BroadcastChannel: 'airi-caption-overlay' ]
               caption-speaker { text }          → actor-side bubble label ("User")
               caption-assistant { segments[] }  → segments w/ isActive flag
                                 │
     ┌───────────────┬───────────┴──────────┬───────────────────┐
     ▼               ▼                      ▼                   ▼
 1. Standalone     2. Dating-Sim        3. Head-Tethered     4. Stage-Mate
    Caption Window    Inline Caption       Plank (in-scene,      Bubble (future,
    (Electron-only)   (DatingSimOverlay)   all 4 renderers)      dormant)
```

---

## 1. The Four Render Surfaces

### 1.1 Standalone caption window (desktop Electron only)
- **Main**: `apps/stage-tamagotchi/src/main/windows/caption/index.ts` (~785 lines) — frameless transparent BrowserWindow; owns **follow-stage position/visibility** (the main process is the single owner), display-matrix hashing, bounds clamping, initial-bounds resolution-breakpoint sizing. Emits `caption-window-state` (`isOpen: boolean`) to the main window's webContents on show/hide (:590, :599, :632).
- **Page**: `apps/stage-tamagotchi/src/renderer/pages/caption.vue` (~226 lines) — renders `CaptionPanel`; wires caption-window drag handle + hide button (`toggleVisibility` via `electronCaptionToggleVisibility`), mirrors follow-stage toggles back into `settingsStore` via the `captionFollowStagePositionChanged` / `captionFollowStageVisibilityChanged` listens, and watches `settingsStore.captionLayoutMode` for single/multi reflow.
- **Toggle ownership** — renderer `apps/stage-tamagotchi/src/renderer/pages/index.vue`:
  - `watch(captionOpen, ...)` (~:155) drives `toggleCaptionVisibility(val)` **only** in independent mode; with `captionFollowStageVisibility` on it's a no-op because main already mirrors stage visibility.
  - `watch(stageEnabled, ...)` (~:134) mirrors strip toggle state without firing a separate IPC toggle when follow is on.
  - IPC echo listener `caption-window-state` (~:843) updates `controlStripStore.captionOpen` so strip UI never desyncs.
  - The `stageEnabled` watcher also handles the "caption is more than a stage toggle" desync retraction (~:170-176).
- **eventa contracts** (`apps/stage-tamagotchi/src/shared/eventa.ts`): `electronCaptionToggleVisibility` (:42), `electronCaptionSyncDocking` (:43, `'top'|'bottom'|undefined`), `electronCaptionSetFollowStagePosition` (:44), `electronCaptionSetFollowStageVisibility` (:45), `electronGetCaptionWindowState` (:288), plus the `captionFollowStagePositionChanged` / `captionFollowStageVisibilityChanged` reverse channels.

### 1.2 Dating-Sim inline caption panel
- `packages/stage-ui/src/components/scenes/DatingSimOverlay.vue` (~:430-460) — its own `CaptionPanel` instance gated on **both** the dating-sim story subtitle (`datingSimStore.currentSubtitle`) and live `airi-caption-overlay` streaming (checks `event.segments.some(s => s.isActive)` at ~:38) under `datingSimStore.settings.inlineCaption` (default `true`, dating-sim.ts:56).
- Watchers at DatingSimOverlay.vue:18-38 auto-hide the panel when streaming quiets (`hasActiveCaption` flips false on a segmentless or all-inactive payload).
- **Subtitles in dating-sim are LLM-generated** (turn prompts inject "subtitle" text, `packages/stage-ui/src/stores/dating-sim.ts:376`+) — distinct from the streaming-segment pipeline but both funnel into the same `CaptionPanel` look.

### 1.3 Head-tethered caption plank (in-scene; all 4 renderers via unified getHeadPose + shared Canvas2D/PIXI pipeline)
- **Vue wrappers (two, same protocol)**:
  - `packages/stage-ui/src/components/scenes/HeadTetheredCaption.vue` (~204 lines) — Live2D host. Invisible host whose lifetime drives the PIXI adapter; polls `live2dSceneRef.live2dApp()` until the PIXI canvas is up, detaches/re-attaches on model/toggle changes, and **sub-chunks** long active segments (≤80 chars via shared `subChunkText`) into a reading-pace ticker (~16 chars/sec, min 1.5s).
  - `packages/stage-ui/src/components/scenes/HeadTetheredCanvas2D.vue` (~545 lines) — VRM/MMD/Spine host. Screen-space `<canvas>` overlay with its own rAF loop; queries `sceneRef.getHeadPose()` per frame, runs `poseToCaptionTransform` + `analyzeCaptionSentence`, draws the vector bubble via `caption-canvas2d.ts` with interior-mask particle layers. Sub-chunks at ≤75 chars (`subChunkText(fullText, 75)`, ~45ms/char clamped 1200–2600ms).
- **Live2D adapter**: `packages/stage-ui-live2d/src/composables/live2d/head-tethered-caption.ts` — builds the comic-bubble PIXI Graphics/Text, injects `BatchRenderer` into the live renderer when missing, reads Cubism pose params via `coreModel.getParameterValueById` (alias table for `ParamAngleX` / `PARAM_ANGLE_X` variants, `findHeadAnchorPoint` at :189-230), and applies the fake-perspective transform.
- **Unified anchor contract `getHeadPose(): HeadPoseData | null` (`{ screenX, screenY, yaw, pitch, roll, modelHeightPx }`)** — every runtime exposes screen-space head anchor + Euler pose; both `HeadTetheredCanvas2D.vue` (:196) and `HeadTetheredRadialMenu.vue` (:335) consume it:
  - VRM: `packages/stage-ui-three/src/components/ThreeScene.vue:444` — `vrm.humanoid.getNormalizedBoneNode('head')`, `headUp * 0.20`, `project(camera)`, NDC→container px.
  - MMD: `packages/stage-ui-mmd/src/components/scenes/MMD.vue:910` — `skeleton.bones` `頭`/`head`, `headUp * 2.0`, `project(camera)`, NDC→canvas px.
  - Spine: `packages/stage-ui-spine/src/components/scenes/spine/Model.vue:1166` (+ `Spine.vue:136` passthrough) — `skeleton.findBone('head'|'Head'|'face'|…)` with `(cssW/2 + worldX, cssH/2 - worldY)` origin translation.
  - Live2D: `findHeadAnchorPoint` + `ParamAngleX/Y/Z` (see adapter above).
  - Canonical table: `docs/design-stage-radial-menu.md` §2 (anchor source + coordinate transform + code refs per format).
- **Shared math**: `packages/stage-shared/src/utils/caption-perspective.ts` — `poseToCaptionTransform(...)` is the shared single-source consumed by **both** Live2D and Canvas2D paths. `packages/stage-shared/src/utils/caption-sentiment.ts` — `analyzeCaptionSentence(...)` + `subChunkText(...)` (+ `caption-sentiment.test.ts`). `packages/stage-shared/src/utils/caption-canvas2d.ts` — Canvas2D vector bubble parity with the PIXI builder (`drawCanvasBubbleBody`, `drawCanvasInteriorMask`, `drawCanvasAuxiliaryShapes`, `drawCanvasHeart/Raindrop/6PointStar`).
- **Mounts**: `RendererStage.vue:564-571` — `<HeadTetheredCaption v-if="stageModelRenderer === 'live2d' && headTetheredCaptionEnabled" :live2d-scene-ref="live2dSceneRef" />` + `<HeadTetheredCanvas2D v-if="(vrm|mmd|spine) && headTetheredCaptionEnabled" :scene-ref="vrmViewerRef|mmdViewerRef|spineViewerRef" />`. The wrappers get the *component instance*, not the resolved app/canvas; adapters poll/query lazily.
- **Status**: all 4 renderers live (Live2D PIXI child + VRM/MMD/Spine screen-space Canvas2D overlay). The `docs/design-head-tethered-captions.md` §3.1/§3.4/§4 platform table + §9 4-channel FX + §10 synthesis is the plan-of-record for this unified system — do NOT treat the doc as Live2D-only; the "MVP" language and "no VRM/MMD/Spine adapter yet" notes are stale. `UPSTREAM_RADAR.md` already records this as shipped ("HeadTetheredCaption for Live2D and HeadTetheredCanvas2D for 3D/VRM/MMD/Spine").

### 1.4 Stage-Mate bubble bridge (dormant)
- The Unity engine already has a markdown-rendered chat bubble: `apps/stage-mate/mate-engine/Assets/MATE ENGINE - Scripts/AvatarHandlers/AvatarBubbleHandler.cs` + `ThemeManager/AiBubble.mat` (dormant today; candidate for bridging head-tethered/data captions into the desktop div).
- **NEVER** edit `mate-engine/` directly (upstream-pinned clone); overlays go in `apps/stage-mate/unity-src/` and are synced via `engine:setup`.
- Bridging decision (port into three.js vs Unity bubble vs both) is still open — if asked to implement, propose first. The in-scene VRM/MMD/Spine wrappers it would bridge from now exist (`HeadTetheredCanvas2D` + `getHeadPose`), so cite them in the proposal.

---

## 2. BroadcastChannel Protocol (`airi-caption-overlay`)

Decoupled from chat state by design — any window/worker with speech tokens posts here; every surface subscribes dumbly (no chat-history queries).

```ts
// CaptionPanel.vue:26-30 (canonical segment shape)
interface CaptionSegment { text: string, color: string, actorId: string, isActive?: boolean }

type CaptionChannelEvent
  = | { type: 'caption-speaker', text: string } // actor-side bubble label, e.g. "User"
    | { type: 'caption-assistant', segments: CaptionSegment[] } // rolling dialog; exactly one isActive while TTS speaks
```

- **`isActive` = "currently spoken sentence"**. `CaptionPanel` filters `segments.filter(s => s.isActive)` for the highlight/larger type treatment (:92, :148-159); dating-sim displays if *any* segment is active; both head-tether wrappers sub-chunk whichever segment is active (Live2D ≤80, Canvas2D ≤75).
- **Publishers** (what feeds the protocol):
  - `packages/stage-ui/src/composables/use-speech-caption-player.ts` (160 lines) — Sentence-Sync TTS player: splits text at `[.!?]`+space, posts one caption per sentence in lockstep with per-sentence audio playback; `showCaption` appends/activates the segment, `clearCaption` empties everything. Consumers: `ProducerChoiceBubble.vue:2` and `actor.vue:7,346`.
  - STT speaking pipeline: `apps/stage-tamagotchi/src/renderer/pages/index.vue:458-589` posts `caption-speaker` deltas plus caption events during live hearing/speech sessions.
  - Live2D baked-in motion captions: `packages/stage-ui-live2d/src/components/scenes/live2d/Model.vue:171` posts `caption-assistant` with the resolved motion `Text` (see §3.2).
  - LLM/TTS streaming highlight in chat: `packages/stage-ui/src/stores/chat.ts:187-193` listens for `caption-assistant` and mirrors `activeSpokenText`/`color` into the chat surface (reverse of a true publisher).
- **Subscribers**: `CaptionPanel.vue` (standalone window + dating-sim panel), `HeadTetheredCaption.vue` (:81-94), `HeadTetheredCanvas2D.vue` (:72-107), `DatingSimOverlay.vue` (:19), `ControlStripHost.vue` (:97, active-spoken highlight).

### 2.1 CaptionPanel (`packages/stage-ui/src/components/scenes/CaptionPanel.vue`, ~180 lines)
Shared presentation for windowed + dating-sim. Props: `showActiveSentenceOnly`, `fadeOnCursor`, `transparentBg`, `fallbackText`, `textSize`. Theme/opacity/layout come from `settingsStore` (see §4). Turn-reset listener clears both speaker + assistant segments on `airi-chat-stream` `session-updated` with `role: 'user'`.

---

## 3. Source-of-truth for Caption Text

### 3.1 TTS pipeline → Sentence Sync
The primary path: streaming-tts token deltas are chunked per sentence and pushed with `isActive` by whichever session owns the audio (see `useSpeechCaptionPlayer` for the reference implementation).

### 3.2 Live2D baked-in motion captions (`docs/design-live2d-caption.md`)
Captions come from **inline `Text` + `Language` fields on `model3.json` `FileReferences.Motions` entries** — NOT from `motion3.json` UserData or sidecar JSON. Pipeline in `packages/stage-ui-live2d/src/components/scenes/live2d/Model.vue`:
1. `:756-766` — after load, builds `availableMotions` straight from `motionManager.definitions` (the parsed `Motions` block), capturing `text`/`language`.
2. `:907-963` (approx.) — on motion fire, looks up `activeMotionDef`, **resolves English localization** (sibling entries sharing `File`+`Sound` with `Language: "en"` win), then posts `caption-assistant`; if settings disable captions this falls back to an OS/notification toast.
3. `captionOpen`/`captionEnabled` gating happens at the subscriber, not here — the channel always carries the event.
- **Hit zones**: model `hitAreas` (`internalModel.settings.hitAreas` at :739-740) + `model.on('hit', ...)` (:742-744) drive tap → motion (e.g. `'body'` → `motion('tap_body')`) which then routes through step 2. Hover hit-testing is separate (:1757-1763) and feeds the `hitAreaHover` emit, not captions.

---

## 4. Settings Store & Binding

`packages/stage-ui/src/stores/settings/captions.ts` — `useSettingsCaptions` (Pinia, localStorage-backed):
- Windowed: `showCaptions`, `fontSize` (100 = 100%), `opacity` (0-100 tier), `docking` (`'top' | 'bottom' | 'head' | 'none'`), `followStageVisibility`, `followStagePosition`, `layoutMode` (`'single' | 'multi'`), `resetTrigger`/`triggerReset()`.
- Head-tethered (in-scene, independent and may co-run with windowed): `headTetheredCaptionEnabled` (default false, gates **both** `HeadTetheredCaption` and `HeadTetheredCanvas2D` via `RendererStage.vue:564-571`), `headTetheredCaptionOffset {x,y}` (default `{0,-15}`), `headTetheredCaptionFollowStrength` (default 100).
- Barrel: `packages/stage-ui/src/stores/settings/index.ts:116-129` exposes all of the above as flat refs (`showCaptions`, `captionDocking`, `captionLayoutMode`, `headTetheredCaptionEnabled` …) — `useSettings` consumers read them flat, never via a nested `captions` object.

> Note: docking has four states including `'head'`; the **window** cannot render tether math (Electron windows can't skew). The `'head'` docking mode + head-tethered plank are separate toggles: docking `'head'` moves the *rectangle* near the head; `headTetheredCaptionEnabled` renders the *in-scene* transformable plank. They can both be on.

---

## 5. Control Strip / Customizer Caption Controls

`packages/stage-ui/src/constants/control-customizer.ts` — group `captions-layout` (:182) holds every caption strip button. Associations per button:

| Button id | What it controls | Type | Default | Desktop-only |
| --- | --- | --- | --- | --- |
| `caption` | `controlStripStore.captionOpen` → `electronCaptionToggleVisibility` (standalone window) | toggle | on strip | YES |
| `head-tethered-caption` | `settingsStore.headTetheredCaptionEnabled` | toggle | off | NO (in-scene; appears in DEFAULT_MOBILE_BUTTONS) |
| `caption-docking` | cycles `captionDocking`: none → bottom → top → **head** | cycler | off | YES |
| `caption-sync-position` | `captionFollowStagePosition` | toggle | off | YES |
| `caption-sync-visibility` | `captionFollowStageVisibility` | toggle | off | YES |
| `caption-theme-mode` | dark → light → system (see §6 for current handler state) | cycler | off | NO (in-scene applicable) |
| `caption-opacity` | 0/20/50/80 opacity tier | cycler | off | YES |
| `caption-layout-mode` | `single` (active sentence) ↔ `multi` (dialog block) | cycler | off | YES |

Wiring: `use-control-strip-action.ts` handles `head-tethered-caption`, `caption-docking` (DOCK_CYCLE `['none','bottom','top','head']`), `caption-sync-position`, `caption-sync-visibility`, `caption-layout-mode`, and `caption` (binds to `controlStripStore.captionOpen` via binding `captionOpen`). Button presentation states (dynamic icons, active labels, hover short labels, and status dots) are resolved via `packages/stage-ui/src/constants/control-strip-labels.ts` (`resolveControlStripIcon`, `resolveControlStripShortLabel`, `resolveControlStripDot`) and `use-control-strip-button-presentation.ts`. Cross-window speech-segment relay from `airi-caption-overlay` to Stage-Mate IPC is owned by `use-control-strip-caption-relay.ts`.

---

## 6. Known Drift / Documentation Warnings

- `docs/design-captions-widget-system.md` spec mentions **`captionThemeMode`** (`light|dark|system`) with a caption-background-theme cycler — no corresponding *settings field* exists in `stores/settings/captions.ts`. Note the action id **does** exist and is not a gap: `use-control-strip-action.ts` has `case 'caption-theme-mode'` (cycles the theme without the toast that `theme-mode` shows) and `control-strip-labels.ts` carries a `'caption-theme-mode': 'Theme'` short label. What is missing is the persisted per-caption theme value, not the button plumbing.
- `docs/design-head-tethered-captions.md` still carries stale "Live2D-only MVP / VRM-MMD-Spine adapters do not exist yet" language in places (§5 #11, §3.1 table framing). Treat §§3.4/4/9/10 + `docs/design-stage-radial-menu.md` §2 + `UPSTREAM_RADAR.md` (presence-bubble entry) as current: `HeadTetheredCanvas2D` + `getHeadPose` across VRM/MMD/Spine is shipped.
- Some older skills/docs still name the caption settings `settingsStore.captionFollowStage…` nested fields; flattened barrel refs in `settings/index.ts` are current.

---

## 7. Development & Verification Rules

1. **Never double-toggle the caption window from the renderer.** With `captionFollowStageVisibility` on, main owns the lockstep show/hide (see §1.1 toggle-ownership). Renderer mirrors strip state only.
2. **Follow-stage position is main-owned too.** Any reposition logic belongs in `main/windows/caption/index.ts`, not in renderer drag handlers.
3. **Add a new caption surface** by subscribing dumbly to `airi-caption-overlay`; never reach into chat/session stores. Filter on `isActive` for the spoken line, persist speaker/labels from `caption-speaker`.
4. **In-scene (tether) captions are split by runtime but share the overlay + math** — Live2D adapter stays in `stage-ui-live2d`; VRM/MMD/Spine expose `getHeadPose()` in their own packages (`stage-ui-three`, `stage-ui-mmd`, `stage-ui-spine`) and share `HeadTetheredCanvas2D.vue` + `@proj-airi/stage-shared/utils/caption-{perspective,sentiment,canvas2d}`. Keep `caption-perspective.ts` renderer-agnostic; keep per-runtime bone/projection quirks inside that runtime's `getHeadPose`.
5. **WebPreferences**: the caption window is frameless + transparent (`backgroundColor: '#00000000'`); keep contrast with backdrop-blur + theme-aware capsule styling in `CaptionPanel`.
6. Typecheck: `pnpm -F @proj-airi/stage-ui typecheck` for panel/plank/settings; `pnpm -F @proj-airi/stage-tamagotchi typecheck` for window manager/eventa/page changes; `pnpm -F @proj-airi/stage-ui-live2d typecheck` for the Live2D adapter; `pnpm -F @proj-airi/stage-ui-three typecheck`, `pnpm -F @proj-airi/stage-ui-mmd typecheck`, `pnpm -F @proj-airi/stage-ui-spine typecheck`, `pnpm -F @proj-airi/stage-shared typecheck` for Canvas2D/pose/sentiment changes.

---

## 8. File Index

### Component layer
- `packages/stage-ui/src/components/scenes/CaptionPanel.vue` — shared segment typography + isActive highlight.
- `packages/stage-ui/src/components/scenes/HeadTetheredCaption.vue` — Live2D plank Vue host (sub-chunk ticker + attach polling).
- `packages/stage-ui/src/components/scenes/HeadTetheredCanvas2D.vue` — VRM/MMD/Spine Canvas2D overlay host (rAF loop, `getHeadPose` query, sentiment + particle render).
- `packages/stage-ui/src/components/scenes/HeadTetheredRadialMenu.vue` — sibling consumer of the same `getHeadPose` contract (radial menu, not captions; useful anchor reference).
- `packages/stage-ui/src/components/scenes/RendererStage.vue:564-571` — tether mounts (Live2D vs VRM/MMD/Spine branches).
- `packages/stage-ui/src/components/scenes/DatingSimOverlay.vue:~430` — dating-sim caption panel.
- `apps/stage-tamagotchi/src/renderer/pages/caption.vue` — standalone window page.
- `packages/stage-ui-live2d/src/composables/live2d/head-tethered-caption.ts:189-230` — Live2D adapter (PIXI mount, BatchRenderer injection, `findHeadAnchorPoint`, pose→transform).
- `packages/stage-shared/src/utils/caption-perspective.ts` — renderer-agnostic pose→2D-transform math (shared by both paths).
- `packages/stage-shared/src/utils/caption-sentiment.ts` (+ `.test.ts`) — `analyzeCaptionSentence`, `subChunkText`, 4-channel cue types.
- `packages/stage-shared/src/utils/caption-canvas2d.ts` — Canvas2D vector bubble parity (`drawCanvasBubbleBody`, `drawCanvasInteriorMask`, `drawCanvasAuxiliaryShapes`, hearts/raindrops/stars).
- `packages/stage-ui-three/src/components/ThreeScene.vue:444` — VRM `getHeadPose`.
- `packages/stage-ui-mmd/src/components/scenes/MMD.vue:910` — MMD `getHeadPose`.
- `packages/stage-ui-spine/src/components/scenes/spine/Model.vue:1166` (+ `Spine.vue:136` passthrough) — Spine `getHeadPose`.

### Stores / data
- `packages/stage-ui/src/stores/settings/captions.ts` — caption settings store.
- `packages/stage-ui/src/stores/settings/index.ts:116-129` — flattened barrel refs.
- `packages/stage-ui/src/stores/chat.ts:187-193` — reverse sync of spoken-highlight into chat.
- `packages/stage-ui/src/stores/dating-sim.ts` (`currentSubtitle` :66, `settings.inlineCaption` :56).

### Desktop window plumbing
- `apps/stage-tamagotchi/src/main/windows/caption/index.ts` — window lifecycle, follow-stage owner, `caption-window-state` emitter.
- `apps/stage-tamagotchi/src/main/windows/main/rpc/index.electron.ts` — caption toggle applies.
- `apps/stage-tamagotchi/src/renderer/pages/index.vue` (~:110-180, :458-589, :843) — strip toggle mirroring, STT caption publishing, IPC echo.
- `apps/stage-tamagotchi/src/shared/eventa.ts` (:42-45, :288) — caption eventa contracts.
- `packages/stage-ui/src/composables/use-speech-caption-player.ts` — Sentence-Sync TTS caption poster.

### Stage-Mate dormant surface
- `apps/stage-mate/mate-engine/Assets/MATE ENGINE - Scripts/AvatarHandlers/AvatarBubbleHandler.cs` — existing Unity bubble, dormant bridge.

---

## 9. Authoritative Design & Architecture Documents

- [docs/design-captions-widget-system.md](docs/design-captions-widget-system.md) — Canonical widget/window + Sentence-Sync system spec (may predate current store names; see §6).
- [docs/design-head-tethered-captions.md](docs/design-head-tethered-captions.md) — Head-tethered plank design and cross-model roadmap (read §§3.1/3.4/4 for the Canvas2D consolidation + anchor table, §5 for locked MVP decisions, §§8.10-8.11 for Sentence-Sync/Micro-Pacer text source, §9 for the 4-channel FX/tail system, §10 for the upstream presence-bubble synthesis).
- [docs/design-stage-radial-menu.md](docs/design-stage-radial-menu.md) — §2 canonical `getHeadPose()` cross-model anchor table (VRM/MMD/Spine/Live2D sources + NDC/pixel transforms + code refs); same contract the caption Canvas2D overlay consumes.
- [docs/design-live2d-caption.md](docs/design-live2d-caption.md) — Baked-in motion Text/Language pipeline (canonical).
- [docs/design-contextual-streaming-tts-and-sentence-sync.md](docs/design-contextual-streaming-tts-and-sentence-sync.md) — Sentence-Sync dwell/pacing context (names `HeadTetheredCaption.vue` as in-scene bubble consumer).
- [docs/design-bilingual-dialogue-and-subtitles.md](docs/design-bilingual-dialogue-and-subtitles.md) — Bilingual subtitle formatting surface (names `HeadTetheredCaption.vue` plank).
- [docs/catalog-control-strip.md](docs/catalog-control-strip.md) — Catalog of caption strip buttons.
- [docs/rosetta-stone.md](docs/rosetta-stone.md) — §13 BroadcastChannel registry.

## Related Skills & References

- **Key Documents**: [[design-head-tethered-captions]], [[design-stage-radial-menu]], [[design-live2d-caption]], [[design-captions-widget-system]], [[catalog-control-strip]], [[rosetta-stone]]

### Authoritative Design & Architecture Documents

- [docs/design-head-tethered-captions.md](docs/design-head-tethered-captions.md) — Canonical design for head-tethered captions vs windowed captions.
- [docs/design-stage-radial-menu.md](docs/design-stage-radial-menu.md) — Unified `getHeadPose()` anchor contract across all 4 renderers.
- [docs/design-live2d-caption.md](docs/design-live2d-caption.md) — Live2D caption pipeline design (motion Text/Language fields).
- [docs/design-captions-widget-system.md](docs/design-captions-widget-system.md) — Captions widget system.
- [docs/catalog-control-strip.md](docs/catalog-control-strip.md) — Control strip catalog (caption toggles, docking cyclers).
