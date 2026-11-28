export type VTubeInputMappingMode = 'airi' | 'vtube'

export type VTubeInputMappingStatus = 'loading' | 'none' | 'invalid' | 'unsupported' | 'ready'

export interface VTubeParameterBinding {
  inputId: string
  sourceParamIds: readonly [string, string]
  outputParamId: string
  inputRange: [number, number]
  outputRange: [number, number]
  clampInput: boolean
  clampOutput: boolean
  smoothing: number
  useBlinking: boolean
  useBreathing: boolean
}

export interface VTubeInputMappingSummary {
  status: VTubeInputMappingStatus
  totalBindings: number
  supportedBindings: number
  unsupportedInputs: string[]
  hasUnsupportedOptions: boolean
  bindings: VTubeParameterBinding[]
}

/**
 * Maps supported VTube Studio input names to AIRI's standard Cubism v4/v2 parameter IDs.
 */
const VTS_INPUT_TO_AIRI_PARAMS: Record<string, readonly [string, string]> = {
  FaceAngleX: ['ParamAngleX', 'PARAM_ANGLE_X'],
  FaceAngleY: ['ParamAngleY', 'PARAM_ANGLE_Y'],
  FaceAngleZ: ['ParamAngleZ', 'PARAM_ANGLE_Z'],
  EyeOpenLeft: ['ParamEyeLOpen', 'PARAM_EYE_L_OPEN'],
  EyeOpenRight: ['ParamEyeROpen', 'PARAM_EYE_R_OPEN'],
  EyeSmileLeft: ['ParamEyeSmile', 'PARAM_EYE_SMILE'],
  EyeSmileRight: ['ParamEyeSmile', 'PARAM_EYE_SMILE'],
  EyeX: ['ParamEyeBallX', 'PARAM_EYE_BALL_X'],
  EyeLeftX: ['ParamEyeBallX', 'PARAM_EYE_BALL_X'],
  EyeRightX: ['ParamEyeBallX', 'PARAM_EYE_BALL_X'],
  EyeY: ['ParamEyeBallY', 'PARAM_EYE_BALL_Y'],
  EyeLeftY: ['ParamEyeBallY', 'PARAM_EYE_BALL_Y'],
  EyeRightY: ['ParamEyeBallY', 'PARAM_EYE_BALL_Y'],
  MouthOpen: ['ParamMouthOpenY', 'PARAM_MOUTH_OPEN_Y'],
  MouthSmile: ['ParamMouthForm', 'PARAM_MOUTH_FORM'],
  Brows: ['ParamBrowLY', 'PARAM_BROW_L_Y'],
  BrowLeftY: ['ParamBrowLY', 'PARAM_BROW_L_Y'],
  BrowRightY: ['ParamBrowRY', 'PARAM_BROW_R_Y'],
  BrowForm: ['ParamBrowLForm', 'PARAM_BROW_L_FORM'],
  BrowLeftForm: ['ParamBrowLForm', 'PARAM_BROW_L_FORM'],
  BrowRightForm: ['ParamBrowRForm', 'PARAM_BROW_R_FORM'],
  BrowAngle: ['ParamBrowLAngle', 'PARAM_BROW_L_ANGLE'],
  BrowLeftAngle: ['ParamBrowLAngle', 'PARAM_BROW_L_ANGLE'],
  BrowRightAngle: ['ParamBrowRAngle', 'PARAM_BROW_R_ANGLE'],
  CheekPuff: ['ParamCheek', 'PARAM_CHEEK'],
  BodyAngleX: ['ParamBodyAngleX', 'PARAM_BODY_ANGLE_X'],
  BodyAngleY: ['ParamBodyAngleY', 'PARAM_BODY_ANGLE_Y'],
  BodyAngleZ: ['ParamBodyAngleZ', 'PARAM_BODY_ANGLE_Z'],
  Breath: ['ParamBreath', 'PARAM_BREATH'],
}

function toFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function createEmptyVTubeInputMappingSummary(
  status: VTubeInputMappingStatus = 'none',
): VTubeInputMappingSummary {
  return {
    status,
    totalBindings: 0,
    supportedBindings: 0,
    unsupportedInputs: [],
    hasUnsupportedOptions: false,
    bindings: [],
  }
}

/**
 * Extracts supported VTube Studio `ParameterSettings` bindings from parsed `.vtube.json`.
 * When `existingParamIds` is provided, bindings targeting nonexistent parameters are filtered out.
 */
export function extractVTubeInputMapping(
  vtubeData: Record<string, unknown>,
  existingParamIds?: Set<string>,
): VTubeInputMappingSummary {
  if (!vtubeData || typeof vtubeData !== 'object') {
    return createEmptyVTubeInputMappingSummary('invalid')
  }

  const rawSettings = vtubeData.ParameterSettings
  if (rawSettings === undefined) {
    return createEmptyVTubeInputMappingSummary('unsupported')
  }
  if (!Array.isArray(rawSettings)) {
    return createEmptyVTubeInputMappingSummary('invalid')
  }

  const bindings: VTubeParameterBinding[] = []
  const unsupportedSet = new Set<string>()
  let hasUnsupportedOptions = false

  for (const item of rawSettings) {
    if (!item || typeof item !== 'object')
      continue

    const entry = item as Record<string, unknown>
    const inputId = typeof entry.Input === 'string' ? entry.Input.trim() : ''
    const outputParamId = typeof entry.OutputLive2D === 'string' ? entry.OutputLive2D.trim() : ''
    if (!inputId || !outputParamId)
      continue

    const sourceParamIds = VTS_INPUT_TO_AIRI_PARAMS[inputId]
    if (!sourceParamIds) {
      unsupportedSet.add(inputId)
      continue
    }

    if (existingParamIds && !existingParamIds.has(outputParamId))
      continue

    const smoothing = toFiniteNumber(entry.Smoothing, 0)
    const useBlinking = Boolean(entry.UseBlinking)
    const useBreathing = Boolean(entry.UseBreathing)
    if (smoothing > 0 || useBlinking || useBreathing) {
      hasUnsupportedOptions = true
    }

    bindings.push({
      inputId,
      sourceParamIds,
      outputParamId,
      inputRange: [
        toFiniteNumber(entry.InputRangeLower, -1),
        toFiniteNumber(entry.InputRangeUpper, 1),
      ],
      outputRange: [
        toFiniteNumber(entry.OutputRangeLower, -1),
        toFiniteNumber(entry.OutputRangeUpper, 1),
      ],
      clampInput: entry.ClampInput !== false,
      clampOutput: entry.ClampOutput !== false,
      smoothing,
      useBlinking,
      useBreathing,
    })
  }

  const totalBindings = rawSettings.length
  const supportedBindings = bindings.length
  const unsupportedInputs = Array.from(unsupportedSet)
  const status: VTubeInputMappingStatus = supportedBindings > 0 ? 'ready' : 'unsupported'

  return {
    status,
    totalBindings,
    supportedBindings,
    unsupportedInputs,
    hasUnsupportedOptions,
    bindings,
  }
}

/**
 * Maps an AIRI control value through a VTube Studio binding's input/output ranges and clamps.
 * Naturally supports reversed ranges when `outputRange[0] > outputRange[1]` or `inputRange[0] > inputRange[1]`.
 */
export function mapVTubeParameterValue(rawValue: number, binding: VTubeParameterBinding): number {
  const [inLower, inUpper] = binding.inputRange
  const [outLower, outUpper] = binding.outputRange

  let inputVal = Number.isFinite(rawValue) ? rawValue : 0
  if (binding.clampInput) {
    const minIn = Math.min(inLower, inUpper)
    const maxIn = Math.max(inLower, inUpper)
    inputVal = Math.max(minIn, Math.min(maxIn, inputVal))
  }

  const inSpan = inUpper - inLower
  let mapped = inSpan === 0
    ? outLower
    : outLower + ((inputVal - inLower) / inSpan) * (outUpper - outLower)

  if (binding.clampOutput) {
    const minOut = Math.min(outLower, outUpper)
    const maxOut = Math.max(outLower, outUpper)
    mapped = Math.max(minOut, Math.min(maxOut, mapped))
  }

  return mapped
}

/**
 * Extracts reachable Cubism physics output parameter IDs from parsed `.physics3.json`.
 * Follows chained physics groups when `seedInputParamIds` is provided.
 */
export function extractPhysicsOutputParameterIds(
  physicsData: unknown,
  seedInputParamIds?: Set<string>,
): Set<string> {
  const outputs = new Set<string>()
  if (!physicsData || typeof physicsData !== 'object')
    return outputs

  const settings = (physicsData as { PhysicsSettings?: unknown }).PhysicsSettings
  if (!Array.isArray(settings))
    return outputs

  const groups = settings.map((group) => {
    const g = (group && typeof group === 'object') ? group as Record<string, unknown> : {}
    const rawInputs = Array.isArray(g.Input) ? g.Input : []
    const rawOutputs = Array.isArray(g.Output) ? g.Output : []

    const inputIds = rawInputs
      .map(i => (i && typeof i === 'object' ? (i as { Source?: { Id?: unknown } }).Source?.Id : undefined))
      .filter((id): id is string => typeof id === 'string' && id.length > 0)

    const outputIds = rawOutputs
      .map(o => (o && typeof o === 'object' ? (o as { Destination?: { Id?: unknown } }).Destination?.Id : undefined))
      .filter((id): id is string => typeof id === 'string' && id.length > 0)

    return { inputIds, outputIds }
  })

  if (!seedInputParamIds || seedInputParamIds.size === 0) {
    for (const g of groups) {
      for (const id of g.outputIds)
        outputs.add(id)
    }
    return outputs
  }

  const activeSignals = new Set<string>(seedInputParamIds)
  let changed = true
  while (changed) {
    changed = false
    for (const g of groups) {
      const triggered = g.inputIds.some(id => activeSignals.has(id))
      if (!triggered)
        continue
      for (const outId of g.outputIds) {
        if (!outputs.has(outId)) {
          outputs.add(outId)
          changed = true
        }
        if (!activeSignals.has(outId)) {
          activeSignals.add(outId)
          changed = true
        }
      }
    }
  }

  return outputs
}

/**
 * Creates a reusable model proxy that captures AIRI's per-frame virtual parameter writes
 * while suppressing conflicting standard writes to reachable Cubism physics outputs.
 */
export function createVTubeVirtualModelProxy(
  coreModel: any,
  protectedOutputIds: Set<string>,
  virtualValues: Map<string, number>,
) {
  return {
    getParameterValueById(id: string): number {
      if (virtualValues.has(id))
        return virtualValues.get(id)!
      return coreModel.getParameterValueById?.(id) ?? 0
    },
    setParameterValueById(id: string, value: number) {
      virtualValues.set(id, value)
      if (!protectedOutputIds.has(id)) {
        coreModel.setParameterValueById?.(id, value)
      }
    },
  }
}
