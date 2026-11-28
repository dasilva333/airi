import { describe, expect, it } from 'vitest'

import {
  createVTubeVirtualModelProxy,
  extractPhysicsOutputParameterIds,
  extractVTubeInputMapping,
  mapVTubeParameterValue,
} from './vtube-input-mapping'

describe('vtube-input-mapping', () => {
  it('extracts supported ParameterSettings and filters missing target params', () => {
    const summary = extractVTubeInputMapping({
      ParameterSettings: [
        {
          Input: 'FaceAngleX',
          OutputLive2D: 'ParamInputAngleX',
          InputRangeLower: -30,
          InputRangeUpper: 30,
          OutputRangeLower: -10,
          OutputRangeUpper: 10,
          ClampInput: true,
          ClampOutput: true,
          Smoothing: 15,
          UseBlinking: false,
          UseBreathing: false,
        },
        {
          Input: 'FaceAngleY',
          OutputLive2D: 'ParamMissingOnModel',
        },
        {
          Input: 'VBridgerMouthX',
          OutputLive2D: 'ParamMouthX',
        },
      ],
    }, new Set(['ParamInputAngleX', 'ParamMouthX']))

    expect(summary.status).toBe('ready')
    expect(summary.supportedBindings).toBe(1)
    expect(summary.unsupportedInputs).toEqual(['VBridgerMouthX'])
    expect(summary.hasUnsupportedOptions).toBe(true)
    expect(summary.bindings[0]).toMatchObject({
      inputId: 'FaceAngleX',
      outputParamId: 'ParamInputAngleX',
      inputRange: [-30, 30],
      outputRange: [-10, 10],
    })
  })

  it('maps ranges including reversed outputs and clamping', () => {
    const binding = {
      inputId: 'EyeOpenLeft',
      sourceParamIds: ['ParamEyeLOpen', 'PARAM_EYE_L_OPEN'] as const,
      outputParamId: 'ParamCustomEye',
      inputRange: [0, 1] as [number, number],
      outputRange: [1, 0] as [number, number],
      clampInput: true,
      clampOutput: true,
      smoothing: 0,
      useBlinking: false,
      useBreathing: false,
    }

    expect(mapVTubeParameterValue(0, binding)).toBe(1)
    expect(mapVTubeParameterValue(1, binding)).toBe(0)
    expect(mapVTubeParameterValue(0.25, binding)).toBe(0.75)
    expect(mapVTubeParameterValue(2, binding)).toBe(0)
  })

  it('resolves chained physics output parameters from physics3.json', () => {
    const outputs = extractPhysicsOutputParameterIds({
      PhysicsSettings: [
        {
          Input: [{ Source: { Id: 'ParamInputX' } }],
          Output: [{ Destination: { Id: 'ParamChain1' } }],
        },
        {
          Input: [{ Source: { Id: 'ParamChain1' } }],
          Output: [{ Destination: { Id: 'ParamAngleX' } }],
        },
        {
          Input: [{ Source: { Id: 'ParamUnrelated' } }],
          Output: [{ Destination: { Id: 'ParamSkirt' } }],
        },
      ],
    }, new Set(['ParamInputX']))

    expect(Array.from(outputs).sort()).toEqual(['ParamAngleX', 'ParamChain1'])
  })

  it('suppresses direct coreModel writes to protected physics outputs while capturing virtual values', () => {
    const written = new Map<string, number>()
    const coreModel = {
      getParameterValueById: (id: string) => written.get(id) ?? 0,
      setParameterValueById: (id: string, val: number) => written.set(id, val),
    }

    const virtualValues = new Map<string, number>()
    const proxy = createVTubeVirtualModelProxy(coreModel, new Set(['ParamAngleX']), virtualValues)

    proxy.setParameterValueById('ParamAngleX', 18)
    proxy.setParameterValueById('ParamEyeLOpen', 0.8)

    expect(virtualValues.get('ParamAngleX')).toBe(18)
    expect(written.has('ParamAngleX')).toBe(false)
    expect(written.get('ParamEyeLOpen')).toBe(0.8)
    expect(proxy.getParameterValueById('ParamAngleX')).toBe(18)
  })
})
