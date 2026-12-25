import type { Vector3 } from 'three'

import { useBroadcastChannel, useLocalStorage } from '@vueuse/core'
import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'

import defaultSkyBoxSrc from '../components/Environment/assets/sky_linekotsi_23_HDRI.hdr?url'

// TODO: this is for future type injection features
// TODO: make a separate type.ts
export interface Vec3 { x: number, y: number, z: number }
export type TrackingMode = 'camera' | 'mouse' | 'none'
export type InteractionMode = 'orbit' | 'tactile' | 'drag' | 'positioning'
export type HexColor = string & { __hex?: true }

export interface DiscoveredMeshNode {
  id?: string
  name: string
  isSkinned: boolean
  vertexCount: number
  children?: DiscoveredMeshNode[]
}

export interface FieldBase<T> {
  space: string // name space
  key: string // name key
  default: T // default value
  // For future setting components UI display
  label: string
  group: string
  order: number
}
export type NumberField = FieldBase<number> & {
  type: 'number'
  min?: number
  max?: number
  step?: number
}
export type Vec3Field = FieldBase<Vector3> & {
  type: 'vec3'
}
export type ColorField = FieldBase<HexColor> & {
  type: 'color'
}
export type SelectField<T extends string = string> = FieldBase<T> & {
  type: 'select'
  options: readonly { label: string, value: T }[]
}

export interface FieldKindMap {
  number: { def: NumberField, value: number }
  vec3: { def: Vec3Field, value: Vector3 }
  color: { def: ColorField, value: HexColor }
  select: { def: SelectField<any>, value: string }
}
// type of Field
export type FieldDef = FieldKindMap[keyof FieldKindMap]['def']
// type of value
export type FieldValueOf<D> = D extends SelectField<infer T> ? T
  : D extends { type: infer K }
    ? K extends keyof FieldKindMap ? FieldKindMap[K]['value'] : never
    : never

type BroadcastChannelEvents
  = | BroadcastChannelEventShouldUpdateView
    | BroadcastChannelEventTriggerEmotion
    | BroadcastChannelEventTriggerMotion
    | BroadcastChannelEventSetMotionTimeScale
    | BroadcastChannelEventTriggerVfx
    | BroadcastChannelEventSetMeshVisibility

interface BroadcastChannelEventShouldUpdateView {
  type: 'should-update-view'
  reason?: string
}

interface BroadcastChannelEventTriggerEmotion {
  type: 'trigger-emotion'
  name: string
  intensity: number
}

export interface TriggerMotionOptions {
  loop?: boolean
  fadeDuration?: number
  timeScale?: number
}

interface BroadcastChannelEventTriggerMotion {
  type: 'trigger-motion'
  name: string
  options?: TriggerMotionOptions
}

interface BroadcastChannelEventSetMotionTimeScale {
  type: 'set-motion-time-scale'
  timeScale: number
}

interface BroadcastChannelEventTriggerVfx {
  type: 'trigger-vfx'
  name: string
  duration?: number
}

interface BroadcastChannelEventSetMeshVisibility {
  type: 'set-mesh-visibility'
  meshName: string
  visible: boolean
}

export const useModelStore = defineStore('modelStore', () => {
  // Three.js scene graphs and GLTFParser internals must not be deeply proxied by Vue.
  const activeVrm = shallowRef<any>(null)
  const activeVrmParser = shallowRef<any>(null)
  const activeVrmIdentity = ref<string>('')
  const { post, data } = useBroadcastChannel<BroadcastChannelEvents, BroadcastChannelEvents>({ name: 'airi-stores-live2d' })
  const shouldUpdateViewHooks = ref(new Set<(reason?: string) => void>())
  const triggerEmotionHooks = ref(new Set<(name: string, intensity: number) => void>())
  const triggerMotionHooks = ref(new Set<(name: string, options?: TriggerMotionOptions) => void>())
  const motionTimeScaleHooks = ref(new Set<(timeScale: number) => void>())
  const triggerVfxHooks = ref(new Set<(name: string, duration?: number) => void>())

  const onShouldUpdateView = (hook: (reason?: string) => void) => {
    shouldUpdateViewHooks.value.add(hook)
    return () => {
      shouldUpdateViewHooks.value.delete(hook)
    }
  }

  function shouldUpdateView(reason?: string) {
    post({ type: 'should-update-view', reason })
    shouldUpdateViewHooks.value.forEach(hook => hook(reason))
  }

  const onTriggerEmotion = (hook: (name: string, intensity: number) => void) => {
    triggerEmotionHooks.value.add(hook)
    return () => {
      triggerEmotionHooks.value.delete(hook)
    }
  }

  function triggerEmotion(name: string, intensity: number) {
    post({ type: 'trigger-emotion', name, intensity })
    triggerEmotionHooks.value.forEach(hook => hook(name, intensity))
  }

  const onTriggerMotion = (hook: (name: string, options?: TriggerMotionOptions) => void) => {
    triggerMotionHooks.value.add(hook)
    return () => {
      triggerMotionHooks.value.delete(hook)
    }
  }

  function triggerMotion(name: string, options?: TriggerMotionOptions) {
    post({ type: 'trigger-motion', name, options })
    triggerMotionHooks.value.forEach(hook => hook(name, options))
  }

  const onMotionTimeScale = (hook: (timeScale: number) => void) => {
    motionTimeScaleHooks.value.add(hook)
    return () => {
      motionTimeScaleHooks.value.delete(hook)
    }
  }

  function setMotionTimeScale(timeScale: number) {
    post({ type: 'set-motion-time-scale', timeScale })
    motionTimeScaleHooks.value.forEach(hook => hook(timeScale))
  }

  const onTriggerVfx = (hook: (name: string, duration?: number) => void) => {
    triggerVfxHooks.value.add(hook)
    return () => {
      triggerVfxHooks.value.delete(hook)
    }
  }

  function triggerVfx(name: string, duration = 4.0) {
    post({ type: 'trigger-vfx', name, duration })
    triggerVfxHooks.value.forEach(hook => hook(name, duration))
  }

  const hiddenMeshes = ref<string[]>([])

  function applyMeshVisibility(meshName: string, visible: boolean) {
    if (visible) {
      hiddenMeshes.value = hiddenMeshes.value.filter(m => m !== meshName)
    }
    else if (!hiddenMeshes.value.includes(meshName)) {
      hiddenMeshes.value.push(meshName)
    }

    if (!activeVrm.value?.scene)
      return

    const gltfNodes = activeVrmParser.value?.json?.nodes

    // Check if targeting a specific primitive submesh, e.g. 'body_top_1'
    const primMatch = meshName.match(/^(.+)_(\d+)$/)
    const targetBaseName = primMatch ? primMatch[1] : meshName
    const targetPrimIndex = primMatch ? Number.parseInt(primMatch[2], 10) : -1

    let targetNodeIndex = -1
    let targetMeshIndex = -1

    if (Array.isArray(gltfNodes)) {
      targetNodeIndex = gltfNodes.findIndex((n: any) => n.name === targetBaseName)
      if (targetNodeIndex !== -1 && gltfNodes[targetNodeIndex]?.mesh !== undefined) {
        targetMeshIndex = gltfNodes[targetNodeIndex].mesh
      }
    }

    const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
    const normTarget = normalize(meshName)
    const normTargetBase = normalize(targetBaseName)

    activeVrm.value.scene.traverse((node: any) => {
      if (node.isMesh || node.isSkinnedMesh) {
        let isMatch = false

        // 1. Direct cleanName match (tagged during buildMeshHierarchy)
        if (node.userData?.cleanName && node.userData.cleanName === meshName) {
          isMatch = true
        }

        // 2. Match by glTF parser association
        if (!isMatch && activeVrmParser.value?.associations) {
          const assoc = activeVrmParser.value.associations.get(node)
          if (assoc) {
            if (targetPrimIndex !== -1) {
              // Targeted a specific primitive submesh
              if (targetMeshIndex !== -1 && assoc.meshes === targetMeshIndex && assoc.primitives === targetPrimIndex) {
                isMatch = true
              }
            }
            else {
              // Targeted a whole node or whole mesh container
              if (targetNodeIndex !== -1 && assoc.nodes === targetNodeIndex) {
                isMatch = true
              }
              else if (targetMeshIndex !== -1 && assoc.meshes === targetMeshIndex) {
                isMatch = true
              }
            }
          }
        }

        // 3. Fallback name matching
        if (!isMatch) {
          const normNodeName = normalize(node.name || '')
          if (targetPrimIndex !== -1) {
            // Must match base name AND primitive suffix, never match parent container
            const normSuffix = `${normTargetBase}${targetPrimIndex}`
            if (normNodeName === normTarget || normNodeName === normSuffix) {
              isMatch = true
            }
          }
          else {
            // Whole container match: exact name or ancestor container name
            if (normNodeName === normTarget) {
              isMatch = true
            }
            else {
              let curr: any = node.parent
              while (curr && curr !== activeVrm.value?.scene) {
                if (curr.name && normalize(curr.name) === normTarget) {
                  isMatch = true
                  break
                }
                curr = curr.parent
              }
            }
          }
        }

        if (isMatch) {
          node.visible = visible
        }
      }
    })
  }

  function setMeshVisibility(meshName: string, visible: boolean) {
    post({ type: 'set-mesh-visibility', meshName, visible })
    applyMeshVisibility(meshName, visible)
  }

  function setMeshesVisibility(meshNames: string[], visible: boolean) {
    for (const name of meshNames) {
      setMeshVisibility(name, visible)
    }
  }

  function resetMeshVisibility() {
    if (activeVrm.value?.scene) {
      activeVrm.value.scene.traverse((node: any) => {
        if (node.isMesh || node.isSkinnedMesh) {
          node.visible = true
        }
      })
    }
    hiddenMeshes.value = []
  }

  watch(data, (event) => {
    if (event.type === 'should-update-view') {
      shouldUpdateViewHooks.value.forEach(hook => hook(event.reason))
    }
    else if (event.type === 'trigger-emotion') {
      triggerEmotionHooks.value.forEach(hook => hook(event.name, event.intensity))
    }
    else if (event.type === 'trigger-motion') {
      triggerMotionHooks.value.forEach(hook => hook(event.name, event.options))
    }
    else if (event.type === 'set-motion-time-scale') {
      motionTimeScaleHooks.value.forEach(hook => hook(event.timeScale))
    }
    else if (event.type === 'trigger-vfx') {
      triggerVfxHooks.value.forEach(hook => hook(event.name, event.duration))
    }
    else if (event.type === 'set-mesh-visibility') {
      applyMeshVisibility(event.meshName, event.visible)
    }
  })

  const scale = useLocalStorage('settings/stage-ui-three/scale', 1)
  const lastModelSrc = useLocalStorage('settings/stage-ui-three/lastModelSrc', '')
  const lastModelIdentity = useLocalStorage('settings/stage-ui-three/lastModelIdentity', '')

  const modelSize = useLocalStorage('settings/stage-ui-three/modelSize', { x: 0, y: 0, z: 0 })
  const modelOrigin = useLocalStorage('settings/stage-ui-three/modelOrigin', { x: 0, y: 0, z: 0 })
  const modelOffset = useLocalStorage('settings/stage-ui-three/modelOffset', { x: 0, y: 0, z: 0 })
  const modelRotationY = useLocalStorage('settings/stage-ui-three/modelRotationY', 0)

  const cameraFOV = useLocalStorage('settings/stage-ui-three/cameraFOV', 40)
  const cameraPosition = useLocalStorage('settings/stage-ui-three/camera-position', { x: 0, y: 0, z: -1 })
  const cameraDistance = useLocalStorage('settings/stage-ui-three/cameraDistance', 0)

  const interactionMode = useLocalStorage<InteractionMode>('settings/stage-ui-three/interaction-mode', 'tactile')

  const lookAtTarget = useLocalStorage('settings/stage-ui-three/lookAtTarget', { x: 0, y: 0, z: 0 })
  const trackingMode = useLocalStorage('settings/stage-ui-three/trackingMode', 'none' as 'camera' | 'mouse' | 'none')
  const followSpeed = useLocalStorage('settings/stage-ui-three/followSpeed', 0.1)
  const eyeHeight = useLocalStorage('settings/stage-ui-three/eyeHeight', 0)

  const availableExpressions = useLocalStorage<string[]>('settings/stage-ui-three/availableExpressions', [])
  const activeExpressions = useLocalStorage<Record<string, number>>('settings/stage-ui-three/activeExpressions', {})
  // Discovered 3D Mesh nodes in loaded VRM
  const discoveredMeshes = ref<DiscoveredMeshNode[]>([])
  // Maps VRM expression names to ACT emotion slots (e.g., { "anger": "angry", "pixel_glasses": "cool" })
  const emotionMappings = useLocalStorage<Record<string, string>>('settings/stage-ui-three/emotionMappings', {})
  // Quick-toggle favorite expression (e.g., "pixel_glasses")
  const favoriteExpression = useLocalStorage<string>('settings/stage-ui-three/favoriteExpression', '')

  const vrmIdleAnimation = useLocalStorage<string>('settings/stage-ui-three/vrmIdleAnimation', 'idleLoop')
  const vrmIdleCycleEnabled = useLocalStorage<boolean>('settings/stage-ui-three/vrmIdleCycleEnabled', false)

  function resetModelStore() {
    modelSize.value = { x: 0, y: 0, z: 0 }
    modelOrigin.value = { x: 0, y: 0, z: 0 }
    modelOffset.value = { x: 0, y: 0, z: 0 }
    modelRotationY.value = 0

    cameraFOV.value = 40
    cameraPosition.value = { x: 0, y: 0, z: 0 }
    cameraDistance.value = 0

    interactionMode.value = 'tactile'

    lookAtTarget.value = { x: 0, y: 0, z: 0 }
    trackingMode.value = 'none'
    followSpeed.value = 0.1
    eyeHeight.value = 0

    availableExpressions.value = []
    activeExpressions.value = {}
    discoveredMeshes.value = []
    emotionMappings.value = {}
    favoriteExpression.value = ''
    vrmIdleAnimation.value = 'idleLoop'
    vrmIdleCycleEnabled.value = false
    activeVrm.value = null
    activeVrmParser.value = null
    activeVrmIdentity.value = ''
    detectedWardrobe.value = { active: null, siblings: [], texIndex: null }
  }

  // === Tactile Interaction State ===
  const detectedWardrobe = ref<{
    active: { display: string, raw: string } | null
    siblings: { display: string, raw: string }[]
    texIndex: number | null
  }>({ active: null, siblings: [], texIndex: null })

  // === Lighting ===
  const directionalLightPosition = useLocalStorage('settings/stage-ui-three/scenes/scene/directional-light/position', { x: 0, y: 1, z: 3 })
  const directionalLightTarget = useLocalStorage('settings/stage-ui-three/scenes/scene/directional-light/target', { x: 0, y: 1, z: 0 })
  const directionalLightRotation = useLocalStorage('settings/stage-ui-three/scenes/scene/directional-light/rotation', { x: -34, y: 0, z: 0 })
  // TODO: Manual directional light intensity will not work for other
  //       scenes with different lighting setups. But since the model
  //       is possible to have MeshToonMaterial, and MeshBasicMaterial
  //       without envMap to be able to inherit lighting from HDRI map,
  //       we will have to figure out a way to make this work to apply
  //       different directional light and other lighting setups
  //       for different environments.
  // WORKAROUND: To achieve the rendering style of Warudo for anime style
  //             Genshin Impact, or so called Cartoon style rendering with
  //             harsh shadows and bright highlights.
  // REVIEW: This is a temporary solution, and will be replaced with
  //         a more flexible lighting system in the future.
  const directionalLightIntensity = useLocalStorage('settings/stage-ui-three/scenes/scene/directional-light/intensity', 9.06)
  // TODO: color are the same
  const directionalLightColor = useLocalStorage('settings/stage-ui-three/scenes/scene/directional-light/color', '#4a3413')

  const hemisphereSkyColor = useLocalStorage('settings/stage-ui-three/scenes/scene/hemisphere-light/sky-color', '#FFFFFF')
  const hemisphereGroundColor = useLocalStorage('settings/stage-ui-three/scenes/scene/hemisphere-light/ground-color', '#222222')
  const hemisphereLightIntensity = useLocalStorage('settings/stage-ui-three/scenes/scene/hemisphere-light/intensity', 1.55)

  const ambientLightColor = useLocalStorage('settings/stage-ui-three/scenes/scene/ambient-light/color', '#FFFFFF')
  const ambientLightIntensity = useLocalStorage('settings/stage-ui-three/scenes/scene/ambient-light/intensity', 1.32)

  // Rendering quality
  const renderScale = useLocalStorage('settings/stage-ui-three/renderScale', Math.min(window.devicePixelRatio, 2))
  const multisampling = useLocalStorage('settings/stage-ui-three/multisampling', 4)
  const maxFps = useLocalStorage('settings/stage-ui-three/max-fps', 0)

  // environment related setting
  const envSelect = useLocalStorage('settings/stage-ui-three/envEnabled', 'hemisphere' as 'hemisphere' | 'skyBox')
  const skyBoxSrc = useLocalStorage('settings/stage-ui-three/skyBoxUrl', defaultSkyBoxSrc)
  const skyBoxIntensity = useLocalStorage('settings/stage-ui-three/skyBoxIntensity', 0.1)

  return {
    scale,
    lastModelSrc,
    lastModelIdentity,

    modelSize,
    modelOrigin,
    modelOffset,
    modelRotationY,

    cameraFOV,
    cameraPosition,
    cameraDistance,
    interactionMode,

    directionalLightPosition,
    directionalLightTarget,
    directionalLightRotation,
    directionalLightIntensity,
    directionalLightColor,

    ambientLightIntensity,
    ambientLightColor,

    hemisphereSkyColor,
    hemisphereGroundColor,
    hemisphereLightIntensity,

    lookAtTarget,
    trackingMode,
    followSpeed,
    eyeHeight,
    renderScale,
    multisampling,
    maxFps,

    envSelect,
    skyBoxSrc,
    skyBoxIntensity,

    availableExpressions,
    activeExpressions,
    discoveredMeshes,
    hiddenMeshes,
    emotionMappings,
    favoriteExpression,
    vrmIdleAnimation,
    vrmIdleCycleEnabled,

    activeVrm,
    activeVrmParser,
    activeVrmIdentity,
    detectedWardrobe,

    setMeshVisibility,
    applyMeshVisibility,
    setMeshesVisibility,
    resetMeshVisibility,

    onShouldUpdateView,
    shouldUpdateView,
    onTriggerEmotion,
    triggerEmotion,
    onTriggerMotion,
    triggerMotion,
    onMotionTimeScale,
    setMotionTimeScale,
    onTriggerVfx,
    triggerVfx,

    resetModelStore,
  }
})
