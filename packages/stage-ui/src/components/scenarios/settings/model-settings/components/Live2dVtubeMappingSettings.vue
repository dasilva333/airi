<script setup lang="ts">
import type { VTubeInputMappingMode } from '@proj-airi/stage-ui-live2d'

import { useLive2d } from '@proj-airi/stage-ui-live2d'
import { Select } from '@proj-airi/ui'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'

const props = defineProps<{
  modelId: string
}>()

const live2dStore = useLive2d()
const {
  vtubeInputMappingMode,
  vtubeInputMappingMetadata,
} = storeToRefs(live2dStore)

const summary = computed(() => {
  return vtubeInputMappingMetadata.value[props.modelId] ?? {
    status: 'none' as const,
    totalBindings: 0,
    supportedBindings: 0,
    unsupportedInputs: [],
    hasUnsupportedOptions: false,
    bindings: [],
  }
})

const selectedMode = computed<VTubeInputMappingMode>({
  get: () => vtubeInputMappingMode.value[props.modelId] ?? 'airi',
  set: (mode) => {
    live2dStore.setVTubeInputMappingMode(props.modelId, mode)
  },
})

const isMappingSelectable = computed(() => summary.value.status === 'ready')

const modeOptions = computed(() => [
  { label: 'AIRI default', value: 'airi' },
  {
    label: 'VTube Studio input mapping',
    value: 'vtube',
    disabled: !isMappingSelectable.value,
  },
])

const hasPartialSupport = computed(() =>
  summary.value.status === 'ready'
  && (summary.value.hasUnsupportedOptions || summary.value.unsupportedInputs.length > 0),
)
</script>

<template>
  <div :class="['flex flex-col gap-3', 'rounded-xl border border-neutral-200/70 bg-neutral-50/70 p-3.5', 'dark:border-neutral-800 dark:bg-neutral-900/50']">
    <div :class="['flex flex-col gap-1']">
      <div :class="['text-xs font-semibold text-neutral-800', 'dark:text-neutral-100']">
        Control mapping
      </div>
      <p :class="['text-[11px] leading-relaxed text-neutral-500', 'dark:text-neutral-400']">
        If AIRI cannot control this model correctly, try its VTube Studio input mapping (.vtube.json). AIRI sends its control signals to the author's input parameters.
      </p>
    </div>

    <Select
      v-model="selectedMode"
      :options="modeOptions"
      :disabled="summary.status === 'loading' || !isMappingSelectable"
      :class="['w-full']"
    />

    <!-- Loading -->
    <div v-if="summary.status === 'loading'" :class="['flex flex-col gap-1.5 py-1']">
      <div :class="['h-3 w-3/4 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800']" />
      <div :class="['h-3 w-1/2 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800']" />
    </div>

    <!-- No mapping -->
    <div
      v-else-if="summary.status === 'none'"
      :class="['rounded-lg bg-neutral-100 px-3 py-2 text-[11px] text-neutral-500', 'dark:bg-neutral-800/80 dark:text-neutral-400']"
    >
      No input mapping found. Include the matching .vtube.json file in the model archive.
    </div>

    <!-- Invalid mapping -->
    <div
      v-else-if="summary.status === 'invalid'"
      :class="['flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700', 'dark:text-amber-300']"
    >
      <div :class="['i-solar:danger-circle-bold-duotone shrink-0 text-sm']" />
      <span>The input mapping is invalid. Check the .vtube.json file and import the model again.</span>
    </div>

    <!-- Unsupported inputs -->
    <div
      v-else-if="summary.status === 'unsupported'"
      :class="['flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700', 'dark:text-amber-300']"
    >
      <div :class="['i-solar:danger-circle-bold-duotone shrink-0 text-sm']" />
      <span>This model has no input mappings that AIRI supports.</span>
    </div>

    <!-- Ready / Active / Partial Support -->
    <div v-else :class="['flex flex-col gap-1 text-[11px] leading-relaxed text-neutral-500', 'dark:text-neutral-400']">
      <div :class="['font-medium text-neutral-700 dark:text-neutral-300']">
        Input mappings available: {{ summary.supportedBindings }}
      </div>
      <div v-if="hasPartialSupport" :class="['text-amber-600 dark:text-amber-400']">
        Some input settings are unsupported. AIRI keeps its own motion smoothing.
      </div>
      <div>
        Only supported input mappings are used. AIRI uses its own control signals and motion smoothing. AIRI does not reproduce VTube Studio tracking or VBridger calculations.
      </div>
    </div>
  </div>
</template>
