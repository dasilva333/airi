import type { Plugin } from 'vue'
import type { RouteRecordRaw } from 'vue-router'

import Tres from '@tresjs/core'

import { autoAnimatePlugin } from '@formkit/auto-animate/vue'
import { MotionPlugin } from '@vueuse/motion'
import { createPinia } from 'pinia'
import { setupLayouts } from 'virtual:generated-layouts'
import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import { routes } from 'vue-router/auto-routes'

import App from './App.vue'

import { i18n } from './modules/i18n'

import '@unocss/reset/tailwind.css'
import 'splitpanes/dist/splitpanes.css'
import 'vue-sonner/style.css'
import './styles/main.css'
import 'uno.css'
// Fonts
import '@proj-airi/font-cjkfonts-allseto/index.css'
import '@proj-airi/font-xiaolai/index.css'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/jura'
import '@fontsource-variable/quicksand'
import '@fontsource-variable/urbanist'
import '@fontsource-variable/comfortaa'
import '@fontsource/dm-mono'
import '@fontsource/dm-serif-display'
import '@fontsource/gugi'
import '@fontsource/kiwi-maru'
import '@fontsource/m-plus-rounded-1c'
import '@fontsource/sniglet'

const pinia = createPinia()

const router = createRouter({
  history: createWebHashHistory(),
  // TODO: vite-plugin-vue-layouts is long deprecated, replace with another layout solution
  routes: setupLayouts(routes as RouteRecordRaw[]),
})

// Ground rule: a settings window must never fall through to the Control Strip
// ('/') when backing out of its root. Declared via route meta so individual
// layouts don't string-match `route.path === '/settings'`.
// Conversely, the Control Strip window (booted at '/') must never navigate away
// to another surface (e.g. '/settings/*' or '/actor') inside its 48px pill window.
const initialRouteHash = typeof window !== 'undefined' ? (window.location.hash || '').split('?')[0] : ''
const bootedAsControlStrip = initialRouteHash === '' || initialRouteHash === '#' || initialRouteHash === '#/'

router.beforeEach((to, from) => {
  if (bootedAsControlStrip && to.path !== '/')
    return false
  if (to.path === '/modules/artistry')
    return '/settings/modules/artistry'
  if (from.meta?.rootOfSettings && to.path === '/')
    return false
})

createApp(App)
  .use(MotionPlugin)
  // TODO: Fix autoAnimatePlugin type error
  .use(autoAnimatePlugin as unknown as Plugin)
  .use(router)
  .use(pinia)
  .use(i18n)
  .use(Tres)
  .mount('#app')

if (typeof window !== 'undefined') {
  const win = window as any
  win.spawnSticker = (stickerId: string, options: { weight?: number, pos?: string, ttlMs?: number } = {}) => {
    return win.electron?.ipcRenderer?.invoke('eventa:invoke:electron:windows:widgets:add', [{
      componentName: 'sticker',
      componentProps: {
        stickerId,
        weight: options.weight ?? 0.5,
        pos: options.pos ?? 'random',
      },
      ttlMs: options.ttlMs ?? 0,
    }])
  }
  win.clearStickers = () => {
    return win.electron?.ipcRenderer?.invoke('eventa:invoke:electron:windows:widgets:clear')
  }
}
