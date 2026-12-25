<script setup lang="ts">
/*
  * - Core component for loading and displaying VRM model
  * - Load model, get some geometry data for initialisation
  * - Shader injection and rendering setting
  * - Load & initialise animation
*/

import type { VRM } from '@pixiv/three-vrm'
import type {
  AnimationAction,
  AnimationClip,
  Group,
  Object3D,
  PerspectiveCamera,
  SphericalHarmonics3,
} from 'three'
import type { Ref, WatchStopHandle } from 'vue'

import type { DiscoveredMeshNode, TriggerMotionOptions, Vec3 } from '../../stores/model-store'

import { VRMUtils } from '@pixiv/three-vrm'
import { useLoop, useTres, useTresContext } from '@tresjs/core'
import { until, useEventListener, useMouse } from '@vueuse/core'
import {
  AnimationMixer,
  LoopOnce,
  LoopRepeat,
  MathUtils,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from 'three'
import {
  computed,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  toRefs,
  watch,
} from 'vue'

import {
  createIblProbeController,
  normalizeEnvMode,
  updateNprShaderSetting,
} from '../../composables/shader/ibl'
// From stage-ui-three package
import {
  clipFromVRMAnimation,
  loadVRMAnimation,
  reAnchorRootPositionTrack,
  useBlink,
  useIdleEyeSaccades,
} from '../../composables/vrm/animation'
import { loadVrm } from '../../composables/vrm/core'
import { useVRMEmote } from '../../composables/vrm/expression'
import { useVRMLipSync } from '../../composables/vrm/lip-sync'
import { useVRMClothInteraction } from '../../composables/vrm/use-vrm-cloth-interaction'
import { useCustomVrmAnimationsStore } from '../../stores/custom-vrm-animations'
import { useModelStore } from '../../stores/model-store'

/*
  * Props:
  * - modelSrc: model src string to load model asset
  * - idleAnimation: animation src for model
  * - loadAnimations: TBC
  * - paused: if the animation is paused
  * - nprIrrSH: Spherical Harmonics computed from the sky box, used for IBL
  *
  * - modelOffset: The placing offset of model (x, y, z)
  * - modelRotationY: The rotation of the model (y-axis)
*/
const props = withDefaults(defineProps<{
  mouthOpenSize?: number
  currentAudioSource?: AudioBufferSourceNode
  modelSrc?: string
  modelIdentity?: string
  lastModelSrc?: string
  lastModelIdentity?: string
  idleAnimation: string
  idleAnimations?: string[]
  idleCycleEnabled?: boolean
  // loadAnimations?: string[]
  paused?: boolean

  envSelect: string
  skyBoxIntensity: number
  nprIrrSH?: SphericalHarmonics3 | null

  modelOffset: Vec3
  modelRotationY: number
  lookAtTarget: Vec3
  trackingMode: string
  eyeHeight: number
  cameraPosition: Vec3

  camera: PerspectiveCamera
}>(), {
  paused: false,
})
/*
  * Emits:
  * - model-core-loading-progress
  * - model-core-error
  * - model-core-ready
  *
*/
const emit = defineEmits<{
  (e: 'loadingProgress', value: number): void
  (e: 'loadStart'): void
  (e: 'cameraPosition', value: Vec3): void
  (e: 'modelOrigin', value: Vec3): void
  (e: 'modelSize', value: Vec3): void
  (e: 'modelRotationY', value: number): void
  (e: 'eyeHeight', value: number): void
  (e: 'lookAtTarget', value: Vec3): void

  (e: 'error', value: unknown): void
  (e: 'loaded', value: { modelIdentity?: string, modelSrc: string }): void
  (e: 'binaryLoaded', value: ArrayBuffer): void
  (e: 'finished'): void
  (e: 'playStatus', value: { duration: number, url: string }): void
}>()

const {
  mouthOpenSize,
  currentAudioSource,
  modelSrc,
  modelIdentity,
  lastModelSrc,
  lastModelIdentity,
  // loadAnimations, // TBC
  paused,

  envSelect,
  skyBoxIntensity,
  nprIrrSH,

  modelOffset,
  modelRotationY,
  lookAtTarget,
  trackingMode,
  eyeHeight,

  camera,
} = toRefs(props)

// Model and scene ref
const { scene } = useTresContext()
const { renderer } = useTres()
const vrm = shallowRef<VRM | null>(null)
const vrmGroup = shallowRef<Group>()
const modelLoaded = ref<boolean>(false)
const initialHipWorldPosition = shallowRef<Vector3 | null>(null)
// for eye tracking modes
const { x: mouseX, y: mouseY } = useMouse()
const raycaster = new Raycaster()
const mouse = new Vector2()
const mouseTarget = shallowRef<Vec3>()
let stopMouseWatch: WatchStopHandle | undefined

let isUnmounted = false
let currentLoadId = 0
const lastLoadedSrc = ref<string>('')

// Expressions
const blink = useBlink()
const idleEyeSaccades = useIdleEyeSaccades(computed(() => modelStore.followSpeed))
const vrmEmote = ref<ReturnType<typeof useVRMEmote>>()
const modelStore = useModelStore()
const vrmLipSync = useVRMLipSync(currentAudioSource)
const vrmClothTug = useVRMClothInteraction()

// Setup Pointer Interaction (Moved below initialization to fix ReferenceError)
// The tactile listeners are window-scoped so dragging past the canvas edge keeps
// working, but the initial press must be inside the actual canvas rect. Using
// window dimensions for NDC also shifted the hit point on split layouts.
function getCanvasRect() {
  return renderer?.domElement?.getBoundingClientRect?.()
}

function isPointerOnCanvas(e: MouseEvent) {
  const rect = getCanvasRect()
  if (!rect)
    return false
  return e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom
}

useEventListener('mousedown', (e) => {
  if (!isPointerOnCanvas(e))
    return
  if (modelStore.interactionMode === 'tactile' && vrm.value && camera.value) {
    vrmClothTug.startTug({ x: e.clientX, y: e.clientY, isCtrlPressed: e.ctrlKey }, camera.value, vrm.value, vrmEmote.value, getCanvasRect())
  }
})

useEventListener('dblclick', (e) => {
  if (!isPointerOnCanvas(e))
    return
  if (modelStore.interactionMode === 'tactile' && vrm.value && camera.value) {
    vrmClothTug.startTug({ x: e.clientX, y: e.clientY, isDoubleClick: true }, camera.value, vrm.value, vrmEmote.value, getCanvasRect())
  }
})

useEventListener('mousemove', (e) => {
  if (modelStore.interactionMode === 'tactile' && camera.value) {
    vrmClothTug.handleTug({ x: e.clientX, y: e.clientY }, camera.value, getCanvasRect())
  }
})

useEventListener('mouseup', () => {
  if (modelStore.interactionMode === 'tactile') {
    vrmClothTug.endTug()
  }
})

// Animation related state — kept as plain variables (NOT Vue reactive) because
// Three.js objects must not be wrapped in Vue proxies. The deep proxy created by
// ref() causes identity mismatches: e.action !== currentAction even when they
// represent the same AnimationAction, breaking the cycle's finished-event guard.
let vrmAnimationMixer: AnimationMixer | undefined
const { onBeforeRender, stop, start } = useLoop()

type VrmFrameHook = (vrm: VRM, delta: number) => void
const vrmFrameHook = shallowRef<VrmFrameHook>()
let disposeBeforeRenderLoop: (() => void | undefined)

// For sky box update
const nprProgramVersion = ref(0)
// For MToon IBL
let airiIblProbe: ReturnType<typeof createIblProbeController> | null = null

// clean the previous vrm model loaded
function componentCleanUp(deepClean = false) {
  // clear animation
  disposeBeforeRenderLoop?.()
  // clear vrm group
  if (vrmGroup.value) {
    vrmGroup.value.removeFromParent()
  }

  // Defensive: purge any leftover VRM groups from scene
  if (scene.value) {
    const staleChildren = scene.value.children.filter((child: any) =>
      child.userData?.isVRMModelGroup
      || child.name === 'VRMGroup'
      || child.userData?.vrm
      || (child.isGroup && child.children?.some((c: any) => c.userData?.vrm)),
    )
    for (const stale of staleChildren) {
      stale.removeFromParent()
    }
  }

  // clear IBL probe
  airiIblProbe?.dispose()
  airiIblProbe = null
  initialHipWorldPosition.value = null

  // clear cloth interaction tether
  if (vrmClothTug.tetherLine.value) {
    vrmClothTug.tetherLine.value.removeFromParent()
  }

  cycleAdvancePending = false
  currentAction = null
  vrmAnimationMixer?.removeEventListener('finished', onAnimationFinished)
  vrmAnimationMixer?.stopAllAction()
  vrmAnimationMixer = undefined

  if (deepClean) {
    // deep clear WebGL resources
    if (vrm.value) {
      VRMUtils.deepDispose(vrm.value.scene as unknown as Object3D)
    }
    clipCache.clear()
    if (!vrm.value || modelStore.activeVrm === vrm.value) {
      modelStore.activeVrm = null
      modelStore.activeVrmParser = null
      modelStore.activeVrmIdentity = ''
    }
    vrm.value = null
    vrmGroup.value = undefined
  }
}

const clipCache = new Map<string, AnimationClip>()
let currentAction: AnimationAction | null = null

const customVrmAnimationsStore = useCustomVrmAnimationsStore()

const resolvedActiveIdleUrl = computed(() => {
  return customVrmAnimationsStore.resolveAnimationUrl(modelStore.vrmIdleAnimation)
})

const activeAnimationUrl = computed(() => {
  if (props.idleAnimation && props.idleAnimation !== new URL('../../assets/vrm/animations/idle_loop.vrma', import.meta.url).href) {
    return props.idleAnimation
  }
  return resolvedActiveIdleUrl.value
})

function parseVrmCycleAnimations(idleAnimations: string[] | undefined) {
  if (!idleAnimations)
    return []
  return idleAnimations.filter(key => !key.startsWith('live2d:') && !key.startsWith('spine:'))
}

const vrmCycleAnimationUrls = computed(() => {
  const keys = parseVrmCycleAnimations(props.idleAnimations)
  return keys.map(key => customVrmAnimationsStore.resolveAnimationUrl(key))
})

async function playBaseAnimation() {
  if (!vrm.value || !vrmAnimationMixer)
    return

  const url = activeAnimationUrl.value
  if (!url)
    return

  try {
    let clip = clipCache.get(url)
    if (!clip) {
      const animation = await loadVRMAnimation(url)
      const loadedClip = await clipFromVRMAnimation(vrm.value, animation)
      if (!loadedClip)
        return

      reAnchorRootPositionTrack(loadedClip, vrm.value, initialHipWorldPosition.value ?? undefined)
      loadedClip.tracks = loadedClip.tracks.filter(track => !track.name.includes('blendShapes') && !track.name.includes('expressions'))
      clipCache.set(url, loadedClip)
      clip = loadedClip
    }

    if (!vrmAnimationMixer)
      return

    const newAction = vrmAnimationMixer.clipAction(clip)
    const fadeDuration = 0.8

    newAction.setLoop(LoopRepeat, Infinity)
    newAction.clampWhenFinished = false
    newAction.reset()
    newAction.setEffectiveWeight(1)
    newAction.play()

    emit('playStatus', {
      duration: clip.duration,
      url,
    })

    if (currentAction && currentAction !== newAction) {
      newAction.crossFadeFrom(currentAction, fadeDuration, true)
    }
    else {
      newAction.fadeIn(fadeDuration)
    }

    currentAction = newAction
  }
  catch (err) {
    console.error('[VRMModel] Failed to play base animation:', err)
  }
}

async function playNextIdleCycleAnimation() {
  if (!vrm.value || !vrmAnimationMixer)
    return

  const cycle = vrmCycleAnimationUrls.value
  if (cycle.length === 0) {
    playBaseAnimation()
    return
  }

  let nextAnimUrl = cycle[0]
  if (cycle.length > 1) {
    const currentClip = currentAction?.getClip()
    const choices = cycle.filter((url) => {
      const clip = clipCache.get(url)
      return !clip || clip !== currentClip
    })
    const targetChoices = choices.length > 0 ? choices : cycle
    nextAnimUrl = targetChoices[Math.floor(Math.random() * targetChoices.length)]
  }

  try {
    let clip = clipCache.get(nextAnimUrl)
    if (!clip) {
      const animation = await loadVRMAnimation(nextAnimUrl)
      const loadedClip = await clipFromVRMAnimation(vrm.value, animation)
      if (!loadedClip)
        return

      reAnchorRootPositionTrack(loadedClip, vrm.value, initialHipWorldPosition.value ?? undefined)
      loadedClip.tracks = loadedClip.tracks.filter(track => !track.name.includes('blendShapes') && !track.name.includes('expressions'))
      clipCache.set(nextAnimUrl, loadedClip)
      clip = loadedClip
    }

    if (!vrmAnimationMixer)
      return

    const newAction = vrmAnimationMixer.clipAction(clip)
    const fadeDuration = 0.8

    if (cycle.length === 1) {
      newAction.setLoop(LoopRepeat, Infinity)
      newAction.clampWhenFinished = false
    }
    else {
      newAction.setLoop(LoopOnce, 1)
      newAction.clampWhenFinished = true
    }

    newAction.reset()
    newAction.setEffectiveWeight(1)
    newAction.play()

    emit('playStatus', {
      duration: clip.duration,
      url: nextAnimUrl,
    })

    if (currentAction && currentAction !== newAction) {
      newAction.crossFadeFrom(currentAction, fadeDuration, true)
    }
    else {
      newAction.fadeIn(fadeDuration)
    }

    currentAction = newAction
  }
  catch (err) {
    console.error('[VRMModel] Failed to play next cycle animation:', err)
  }
}

// Flag to prevent double-advancing when multiple finished events arrive in one frame
let cycleAdvancePending = false

function onAnimationFinished(e: any) {
  if (e.action !== currentAction)
    return

  emit('finished')

  const cycle = vrmCycleAnimationUrls.value
  if (cycle.length > 1 && !cycleAdvancePending) {
    cycleAdvancePending = true
    // Defer out of the Three.js mixer.update() call stack — calling clipAction()/play()
    // synchronously from within a finished event can cause internal mixer state issues.
    setTimeout(() => {
      cycleAdvancePending = false
      playNextIdleCycleAnimation()
    }, 0)
  }
}

async function playTransientAnimation(key: string, options?: TriggerMotionOptions) {
  if (!vrm.value || !vrmAnimationMixer)
    return

  if (key === '__STOP__' || key === 'stop' || !key) {
    if (currentAction) {
      currentAction.fadeOut(0.3)
      currentAction = null
      playBaseAnimation()
    }
    return
  }

  const isLooping = options?.loop ?? key.includes('#loop')
  const cleanKey = key.replace('#loop', '')

  const url = customVrmAnimationsStore.resolveAnimationUrl(cleanKey)
  if (!url)
    return

  try {
    let clip = clipCache.get(url)
    if (!clip) {
      const animation = await loadVRMAnimation(url)
      const loadedClip = await clipFromVRMAnimation(vrm.value, animation)
      if (!loadedClip)
        return

      reAnchorRootPositionTrack(loadedClip, vrm.value, initialHipWorldPosition.value ?? undefined)
      loadedClip.tracks = loadedClip.tracks.filter(track => !track.name.includes('blendShapes') && !track.name.includes('expressions'))
      clipCache.set(url, loadedClip)
      clip = loadedClip
    }

    if (!vrmAnimationMixer)
      return

    const newAction = vrmAnimationMixer.clipAction(clip)
    const fadeDuration = options?.fadeDuration ?? 0.5

    if (isLooping) {
      newAction.setLoop(LoopRepeat, Infinity)
      newAction.clampWhenFinished = false
    }
    else {
      newAction.setLoop(LoopOnce, 1)
      newAction.clampWhenFinished = true
    }

    newAction.reset()
    newAction.setEffectiveWeight(1)
    newAction.setEffectiveTimeScale(options?.timeScale ?? 1)
    newAction.play()

    emit('playStatus', {
      duration: clip.duration,
      url,
    })

    if (currentAction && currentAction !== newAction) {
      newAction.crossFadeFrom(currentAction, fadeDuration, true)
    }
    else {
      newAction.fadeIn(fadeDuration)
    }

    currentAction = newAction

    const onFinished = (e: any) => {
      if (e.action === newAction) {
        vrmAnimationMixer?.removeEventListener('finished', onFinished)
        const cycle = vrmCycleAnimationUrls.value
        if (cycle.length > 0) {
          playNextIdleCycleAnimation()
        }
        else {
          playBaseAnimation()
        }
      }
    }

    if (!isLooping) {
      vrmAnimationMixer.addEventListener('finished', onFinished)
    }
  }
  catch (err) {
    console.error('[VRMModel] Failed to play transient animation:', err)
  }
}

// look at mouse
function lookAtMouse(
  mouseX: number,
  mouseY: number,
  camera: Ref<PerspectiveCamera>,
  canvasRect?: { left: number, top: number, width: number, height: number },
): Vec3 {
  const rect = canvasRect ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
  mouse.x = ((mouseX - rect.left) / rect.width) * 2 - 1
  mouse.y = -((mouseY - rect.top) / rect.height) * 2 + 1

  // Raycast from the mouse position
  raycaster.setFromCamera(mouse, camera.value)

  // Create a plane in front of the camera
  const cameraDirection = new Vector3()
  camera.value.getWorldDirection(cameraDirection) // Get camera's forward direction

  const plane = new Plane()
  plane.setFromNormalAndCoplanarPoint(
    cameraDirection,
    camera.value.position.clone().add(cameraDirection.multiplyScalar(1)), // 1 unit in front of the camera
  )

  const intersection = new Vector3()
  raycaster.ray.intersectPlane(plane, intersection)
  return { x: intersection.x, y: intersection.y, z: intersection.z }
}

function defaultTookAt(eyeHeight: number): Vec3 {
  return {
    x: 0,
    y: eyeHeight,
    z: -100,
  }
}

// Populate discovered 3D mesh hierarchy tree for the wardrobe/outfits UI
function buildMeshHierarchy(scene: any, parser?: any): DiscoveredMeshNode[] {
  function processNode(node: any, parentCleanName?: string): DiscoveredMeshNode | null {
    const isDirectMesh = Boolean(node.isMesh || node.isSkinnedMesh)
    const directVerts = isDirectMesh ? (node.geometry?.attributes?.position?.count ?? 0) : 0

    const rawName = node.name || (isDirectMesh ? 'Mesh' : 'Group')
    const baseCleanName = rawName.replace(/\.baked(_\d+)?$/i, '').replace(/baked(_\d+)?$/i, '')

    let cleanName = baseCleanName
    const assoc = parser?.associations ? parser.associations.get(node) : null

    // If this is a primitive submesh inside a parent container node:
    if (isDirectMesh && parentCleanName) {
      if (assoc && typeof assoc.primitives === 'number' && assoc.nodes === undefined) {
        cleanName = `${parentCleanName}_${assoc.primitives}`
      }
      else if (baseCleanName === parentCleanName) {
        const match = rawName.match(/_(\d+)$/)
        const primIdx = match ? match[1] : '0'
        cleanName = `${parentCleanName}_${primIdx}`
      }
    }

    node.userData = node.userData || {}
    node.userData.cleanName = cleanName

    const childrenNodes: DiscoveredMeshNode[] = []
    if (node.children && Array.isArray(node.children)) {
      for (const child of node.children) {
        const childRes = processNode(child, cleanName)
        if (childRes) {
          childrenNodes.push(childRes)
        }
      }
    }

    const totalVerts = directVerts + childrenNodes.reduce((sum, c) => sum + c.vertexCount, 0)
    const hasMeshes = isDirectMesh || childrenNodes.length > 0

    if (!hasMeshes)
      return null

    return {
      id: node.uuid || cleanName,
      name: cleanName,
      isSkinned: Boolean(node.isSkinnedMesh) || childrenNodes.some(c => c.isSkinned),
      vertexCount: totalVerts,
      children: childrenNodes.length > 0 ? childrenNodes : undefined,
    }
  }

  let nodes: DiscoveredMeshNode[] = []
  if (scene?.children) {
    for (const child of scene.children) {
      const res = processNode(child)
      if (res)
        nodes.push(res)
    }
  }

  // Unwrap single top-level wrapper if it contains no direct geometry
  while (nodes.length === 1 && nodes[0].children && nodes[0].children.length > 0) {
    const single = nodes[0]
    const obj = scene.getObjectByName(single.name) || scene.children?.find((c: any) => c.uuid === single.id || c.name === single.name)
    if (obj && !obj.isMesh && !obj.isSkinnedMesh) {
      nodes = single.children ?? []
    }
    else {
      break
    }
  }

  return nodes
}

async function attachAndActivateModel(
  _vrmInfo: any,
  currentModelIdentity: string,
  isFirstLoad: boolean,
  loadId: number,
) {
  const {
    _vrm,
    _vrmGroup,
    modelCenter: vrmModelCenter,
    modelSize: vrmModelSize,
    initialCameraOffset: vrmInitialCameraOffset,
    parser: vrmParser,
    unmappedExpressions: vrmUnlockedExpressions = [],
  } = _vrmInfo

  vrm.value = _vrm
  vrmGroup.value = _vrmGroup

  _vrmGroup.name = 'VRMGroup'
  _vrmGroup.userData.isVRMModelGroup = true

  if (scene.value) {
    // Purge any stale VRM groups from the scene to prevent duplicate models
    const staleChildren = scene.value.children.filter((child: any) =>
      child !== _vrmGroup && (
        child.userData?.isVRMModelGroup
        || child.name === 'VRMGroup'
        || child.userData?.vrm
        || (child.isGroup && child.children?.some((c: any) => c.userData?.vrm))
      ),
    )
    for (const stale of staleChildren) {
      stale.removeFromParent()
    }

    if (!_vrmGroup.parent) {
      scene.value.add(_vrmGroup)
    }
  }

  // Add tether line to model group for local-to-world sync
  if (vrmClothTug.tetherLine.value && !vrmClothTug.tetherLine.value.parent) {
    _vrmGroup.add(vrmClothTug.tetherLine.value)
  }

  modelStore.activeVrm = _vrm
  modelStore.activeVrmParser = vrmParser
  modelStore.activeVrmIdentity = currentModelIdentity

  if (isFirstLoad) {
    emit('cameraPosition', {
      x: vrmModelCenter.x + vrmInitialCameraOffset.x,
      y: vrmModelCenter.y + vrmInitialCameraOffset.y,
      z: vrmModelCenter.z + vrmInitialCameraOffset.z,
    })
    emit('modelOrigin', {
      x: vrmModelCenter.x,
      y: vrmModelCenter.y,
      z: vrmModelCenter.z,
    })
    emit('modelSize', {
      x: vrmModelSize.x,
      y: vrmModelSize.y,
      z: vrmModelSize.z,
    })
    emit('modelRotationY', 0)
  }

  if (_vrm.expressionManager) {
    const nativeExpressions = Object.keys(_vrm.expressionManager.expressionMap)
    modelStore.availableExpressions = [...nativeExpressions, ...vrmUnlockedExpressions].sort()
  }

  if (!modelStore.discoveredMeshes?.length) {
    modelStore.discoveredMeshes = buildMeshHierarchy(_vrm.scene, vrmParser)
  }
  if (modelStore.hiddenMeshes.length > 0) {
    for (const name of modelStore.hiddenMeshes) {
      modelStore.applyMeshVisibility(name, false)
    }
  }

  const hipNode = _vrm.humanoid?.getNormalizedBoneNode('hips')
  if (hipNode) {
    hipNode.updateMatrixWorld(true)
    const hipWorldPosition = new Vector3()
    hipNode.getWorldPosition(hipWorldPosition)
    initialHipWorldPosition.value = hipWorldPosition
  }
  else {
    initialHipWorldPosition.value = null
  }

  // Animation setting
  vrmAnimationMixer?.stopAllAction()
  vrmAnimationMixer = new AnimationMixer(_vrm.scene)
  vrmAnimationMixer.addEventListener('finished', onAnimationFinished)

  const cycle = vrmCycleAnimationUrls.value
  if (cycle.length > 0) {
    await playNextIdleCycleAnimation()
  }
  else {
    await playBaseAnimation()
  }

  vrmEmote.value = useVRMEmote(_vrm)

  if (!airiIblProbe && scene.value)
    airiIblProbe = createIblProbeController(scene.value)

  function getEyePosition(): number | null {
    const eye = vrm.value?.humanoid?.getNormalizedBoneNode('head')
    if (!eye)
      return null
    const eyePos = new Vector3()
    eye.getWorldPosition(eyePos)
    return eyePos.y
  }
  if (isFirstLoad) {
    const eyePositionY = getEyePosition()
    if (eyePositionY) {
      emit('eyeHeight', eyePositionY)
      emit('lookAtTarget', defaultTookAt(eyePositionY))
    }
  }

  disposeBeforeRenderLoop?.()
  disposeBeforeRenderLoop = onBeforeRender(({ delta }) => {
    if (vrm.value) {
      vrmClothTug.update(vrm.value, delta, vrmEmote.value)
      vrmAnimationMixer?.update(delta)
      vrmFrameHook.value?.(vrm.value, delta)
    }
    const activeVrm = vrm.value
    if (!activeVrm)
      return

    activeVrm.update(delta)
    blink.update(activeVrm, delta)
    idleEyeSaccades.update(activeVrm, lookAtTarget, delta)
    vrmEmote.value?.update(delta)

    if (mouthOpenSize.value !== undefined) {
      activeVrm.expressionManager?.setValue('aa', mouthOpenSize.value * 0.75)
    }
    else {
      vrmLipSync.update(activeVrm, delta)
    }

    activeVrm.expressionManager?.update()
  }).off

  if (isUnmounted || loadId !== currentLoadId) {
    console.warn('[VRMModel] Component unmounted or superseded during animation load:', loadId)
    _vrmGroup.removeFromParent()
    VRMUtils.deepDispose(_vrm.scene as unknown as Object3D)
    componentCleanUp(true)
    return
  }

  lastLoadedSrc.value = modelSrc.value || ''

  emit('loaded', {
    modelIdentity: modelIdentity.value,
    modelSrc: modelSrc.value || '',
  })
  modelLoaded.value = true
}

async function loadModel() {
  try {
    if (!scene.value) {
      console.warn('Scene is not ready, cannot load VRM model.')
      return
    }

    const loadId = ++currentLoadId

    if (!modelSrc.value) {
      componentCleanUp(true)
      console.warn('NO model src, cannot load VRM model.')
      return
    }

    // Skip redundant reload if exact same source is already active
    if (modelSrc.value === lastLoadedSrc.value && vrm.value) {
      return
    }

    // Local file models are loaded through blob URLs, so a stable model identity
    // is required to avoid resetting the camera on every app restart.
    const currentModelIdentity = modelIdentity.value || modelSrc.value
    const previousModelIdentity = lastModelIdentity.value || lastModelSrc.value
    const isFirstLoad = currentModelIdentity !== previousModelIdentity

    // 1. If switching away to a different model, dispose the old model completely
    if (vrm.value) {
      componentCleanUp(true)
    }

    try {
      emit('loadStart')
      modelLoaded.value = false
      const _vrmInfo = await loadVrm(modelSrc.value, {
        lookAt: true,
        onProgress: progress => emit(
          'loadingProgress',
          Number((100 * progress.loaded / progress.total).toFixed(2)),
        ),
      })

      if (!_vrmInfo || !_vrmInfo._vrm || !_vrmInfo?._vrmGroup) {
        console.warn('VRM model loading failure!')
        return
      }

      // ASYNC GUARD: If we unmounted or a new load started, dispose this model immediately
      if (isUnmounted || loadId !== currentLoadId) {
        console.warn('[VRMModel] Discarding superseded/unmounted model load:', loadId)
        if (_vrmInfo?._vrm?.scene) {
          VRMUtils.deepDispose(_vrmInfo._vrm.scene as unknown as Object3D)
        }
        if (_vrmInfo?._vrmGroup) {
          _vrmInfo._vrmGroup.removeFromParent()
        }
        return
      }

      // Clean up previous scene attachment before activating new one
      componentCleanUp(false)

      await attachAndActivateModel(_vrmInfo, currentModelIdentity, isFirstLoad, loadId)
    }
    catch (err: any) {
      console.error('[VRMModel] Failed to load VRM model:', err?.message || err)
      componentCleanUp(true)
      modelLoaded.value = false
      emit('error', err)
    }
  }
  catch (err: any) {
    console.error('[VRMModel] Outer error in loadModel:', err?.message || err)
    componentCleanUp(true)
    modelLoaded.value = false
    emit('error', err)
  }
}

let unsubscribeTriggerMotion: (() => void) | undefined
let unsubscribeMotionTimeScale: (() => void) | undefined

onMounted(async () => {
  isUnmounted = false
  // wait until scene is not undefined
  await until(() => scene.value).toBeTruthy()
  if (isUnmounted)
    return
  await loadModel()
  if (isUnmounted)
    return

  // Register motion trigger listener (from modelStore / BroadcastChannel)
  unsubscribeTriggerMotion = modelStore.onTriggerMotion((key, options) => {
    void playTransientAnimation(key, options)
  })
  unsubscribeMotionTimeScale = modelStore.onMotionTimeScale((timeScale) => {
    if (currentAction)
      currentAction.setEffectiveTimeScale(timeScale)
  })

  /*
    * Downward info flow
    * - Pinia store value updated => command take effect
  */
  // watch if the model needs to be reloaded
  watch(modelSrc, (newSrc, oldSrc) => {
    if (newSrc && newSrc !== oldSrc && newSrc !== lastLoadedSrc.value) {
      loadModel()
    }
  })
  // watch if the animation should be paused
  watch(paused, (isPaused) => {
    if (isPaused) {
      stop()
    }
    else {
      start()
    }
  }, { immediate: true })
  // update model position
  watch([
    () => modelOffset.value.x,
    () => modelOffset.value.y,
    () => modelOffset.value.z,
    vrmGroup,
  ], () => {
    if (vrmGroup.value) {
      vrmGroup.value.position.set(
        modelOffset.value.x,
        modelOffset.value.y,
        modelOffset.value.z,
      )
    }
  }, { immediate: true })
  // update model rotation
  watch([modelRotationY, vrmGroup], () => {
    if (vrmGroup.value) {
      vrmGroup.value.rotation.y = MathUtils.degToRad(modelRotationY.value)
    }
  }, { immediate: true })
  // update NPR sky box
  watch([envSelect, skyBoxIntensity, nprIrrSH], async () => {
    if (!vrm.value)
      return
    // force the program to flush
    nprProgramVersion.value += 1
    const mode = normalizeEnvMode(envSelect.value)

    // TODO: after bumping up to three 0.180.0 with @types/three 0.180.0,
    //   Argument of type 'Group<Object3DEventMap>' is not assignable to parameter of type 'Object3D<Object3DEventMap>'.
    //     Type 'Group<Object3DEventMap>' is missing the following properties from type 'Object3D<Object3DEventMap>': setPointerCapture, releasePointerCapture, hasPointerCapture
    //
    // Currently, AFAIK, https://github.com/pmndrs/xr/blob/456aa380206e93888cd3a5741a1534e672ae3106/packages/pointer-events/src/pointer.ts#L69-L100 declares
    // declare module 'three' {
    //   interface Object3D {
    //     setPointerCapture(pointerId: number): void
    //     releasePointerCapture(pointerId: number): void
    //     hasPointerCapture(pointerId: number): boolean

    //     intersectChildren?: boolean
    //     interactableDescendants?: Array<Object3D>
    //     /**
    //      * @deprecated
    //      */
    //     ancestorsHaveListeners?: boolean
    //     ancestorsHavePointerListeners?: boolean
    //     ancestorsHaveWheelListeners?: boolean
    //   }
    // }
    //
    // And in @tresjs/core v5, it uses the @pmndrs/pointer-events internally.
    // Somehow the Object3D from @types/three and the one augmented by @pmndrs/pointer-events are not compatible.
    // This needs to be fixed later.
    updateNprShaderSetting(vrm.value?.scene as unknown as Object3D, {
      mode,
      intensity: skyBoxIntensity.value,
      sh: nprIrrSH.value ?? null,
    })
    airiIblProbe?.update(mode, skyBoxIntensity.value, nprIrrSH.value ?? null)
  }, { immediate: true })
  // update eye tracking mode
  watch(trackingMode, (newMode) => {
    stopMouseWatch?.()
    stopMouseWatch = undefined
    if (newMode === 'mouse') {
      stopMouseWatch = watch([mouseX, mouseY], ([newX, newY]) => {
        mouseTarget.value = lookAtMouse(newX, newY, camera, getCanvasRect())
        // watch to update look at target to mouse
        emit('lookAtTarget', mouseTarget.value)
      }, { immediate: true, deep: true })
    }
    else {
      emit('lookAtTarget', defaultTookAt(eyeHeight.value))
    }
  }, { immediate: true })
  watch(lookAtTarget, (newTarget) => {
    if (vrm.value) {
      idleEyeSaccades.instantUpdate(vrm.value, newTarget)
    }
  }, { deep: true })

  // watch if the idle animation should be updated
  watch(activeAnimationUrl, () => {
    playBaseAnimation()
  })

  // watch cycle animations playlist changes
  watch(vrmCycleAnimationUrls, (urls) => {
    if (!vrm.value || !vrmAnimationMixer)
      return

    if (urls.length > 0) {
      const currentClip = currentAction?.getClip()
      const isPlayingCycleItem = urls.some((url) => {
        const clip = clipCache.get(url)
        return clip && clip === currentClip
      })

      if (!isPlayingCycleItem) {
        playNextIdleCycleAnimation()
      }
    }
    else {
      playBaseAnimation()
    }
  }, { deep: true })
})

onUnmounted(() => {
  isUnmounted = true
  unsubscribeTriggerMotion?.()
  unsubscribeTriggerMotion = undefined
  unsubscribeMotionTimeScale?.()
  unsubscribeMotionTimeScale = undefined
  componentCleanUp(true)
})

if (import.meta.hot) {
  // Ensure cleanup on HMR
  import.meta.hot.dispose(() => {
    isUnmounted = true
    unsubscribeTriggerMotion?.()
    unsubscribeTriggerMotion = undefined
    unsubscribeMotionTimeScale?.()
    unsubscribeMotionTimeScale = undefined
    componentCleanUp(true)
  })
}

defineExpose({
  listExpressions() {
    return Object.keys(vrm.value?.expressionManager?.expressionMap || {})
  },
  setExpression(expression: string, intensity = 1, resetMs?: number) {
    if (resetMs !== undefined) {
      vrmEmote.value?.setEmotionWithResetAfter(expression, resetMs, intensity)
    }
    else {
      vrmEmote.value?.setEmotion(expression, intensity)
    }
  },
  playTransientAnimation(key: string, options?: TriggerMotionOptions) {
    void playTransientAnimation(key, options)
  },
  setVrmFrameHook(hook?: VrmFrameHook) {
    vrmFrameHook.value = hook
  },
  scene: computed(() => vrm.value?.scene),
  lookAtUpdate(target: Vec3) {
    if (vrm.value) {
      idleEyeSaccades.instantUpdate(vrm.value, target)
    }
  },
  stopAnimations() {
    vrmAnimationMixer?.stopAllAction()
  },
  restoreDefaultExpressions() {
    if (!vrm.value?.expressionManager)
      return
    for (const name of modelStore.availableExpressions) {
      const weight = modelStore.activeExpressions[name] || 0
      vrm.value.expressionManager.setValue(name, weight)
    }
    vrm.value.expressionManager.update()
  },
  getVRM: () => vrm.value,
  getHeadBone: () => vrm.value?.humanoid?.getNormalizedBoneNode('head'),
})

// === Manual Expression Sync ===
// Applies weights from the settings panel (activeExpressions in store)
// directly to the VRM model, bypassing the ACT emotion system.
// Watches both activeExpressions AND modelLoaded so it fires:
//   - When the user toggles an expression (change in activeExpressions)
//   - When the model finishes loading (modelLoaded becomes true)
watch([() => modelStore.activeExpressions, modelLoaded], ([active, loaded]) => {
  if (!loaded || !vrm.value?.expressionManager)
    return

  for (const name of modelStore.availableExpressions) {
    const weight = active[name] || 0
    // Optimization: query current weight to minimize manager updates
    if (vrm.value.expressionManager.getValue(name) !== weight) {
      vrm.value.expressionManager.setValue(name, weight)
    }
  }
  vrm.value.expressionManager.update()
  // NOTICE: shallow watch only — the store always replaces activeExpressions
  // via spread, so deep traversal only multiplies fires under broadcast storms.
})
</script>

<template>
  <slot v-if="modelLoaded" />
</template>
