// @vitest-environment jsdom
import type { Character } from '@proj-airi/stage-ui/types/character'
import type { Session, User } from 'better-auth'

import { useAuthStore } from '@proj-airi/stage-ui/stores/auth'
import { useCharacterStore } from '@proj-airi/stage-ui/stores/characters'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, nextTick, reactive, ref } from 'vue'

import V2Index from './index.vue'

const mockUser = ref<User | undefined>(undefined)
const mockSession = ref<Session | undefined>(undefined)
const mockAuthStore = reactive({
  user: mockUser,
  session: mockSession,
  isAuthenticated: computed(() => !!mockUser.value && !!mockSession.value),
  userId: computed(() => mockUser.value?.id ?? 'local'),
})

vi.mock('@proj-airi/stage-ui/stores/auth', () => ({
  useAuthStore: () => mockAuthStore,
}))

function makeCharacter(id: string): Character {
  const now = new Date()
  return {
    id,
    version: '1',
    coverUrl: 'https://example.com/cover.png',
    avatarUrl: undefined,
    characterAvatarUrl: undefined,
    coverBackgroundUrl: undefined,
    creatorRole: undefined,
    priceCredit: '0',
    likesCount: 0,
    bookmarksCount: 0,
    interactionsCount: 0,
    forksCount: 0,
    creatorId: 'local',
    ownerId: 'local',
    characterId: `char-${id}`,
    createdAt: now,
    updatedAt: now,
    deletedAt: undefined,
    capabilities: [],
    avatarModels: [],
    i18n: [
      {
        id: `i18n-${id}`,
        characterId: id,
        language: 'en',
        name: `Test Character ${id}`,
        description: 'Test description',
        tags: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    prompts: [],
    likes: [],
    bookmarks: [],
  }
}

async function flushUi() {
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

describe('pages/v2/index.vue authStore.userId alignment', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    mockUser.value = undefined
    mockSession.value = undefined
    setActivePinia(createPinia())
  })

  afterEach(() => {
    container.remove()
    vi.restoreAllMocks()
  })

  it('aligns offline like and bookmark state with characters store auth.userId ("local")', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)

    const authStore = useAuthStore()
    const characterStore = useCharacterStore()

    expect(authStore.user).toBeUndefined()
    expect(authStore.userId).toBe('local')

    vi.spyOn(characterStore, 'fetchList').mockResolvedValue({} as never)
    characterStore.characters.set('char-1', makeCharacter('char-1'))

    const app = createApp(V2Index)
    app.use(pinia)
    app.mount(container)
    await flushUi()

    const bookmarkBtn = container.querySelector('button[aria-label="Bookmark"]') as HTMLButtonElement
    const likeBtn = container.querySelector('button[aria-label="Like"]') as HTMLButtonElement

    expect(bookmarkBtn).not.toBeNull()
    expect(likeBtn).not.toBeNull()
    expect(bookmarkBtn.innerHTML).toContain('i-solar-star-linear')
    expect(likeBtn.innerHTML).toContain('i-solar-heart-outline')

    await characterStore.like('char-1')
    await characterStore.bookmark('char-1')
    await flushUi()

    expect(likeBtn.innerHTML).toContain('i-solar-heart-bold')
    expect(bookmarkBtn.innerHTML).toContain('i-solar-star-bold')

    app.unmount()
  })

  it('uses authenticated authStore.userId and ignores entries belonging to other users', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)

    const authStore = useAuthStore()
    authStore.user = { id: 'user-42', name: 'Tester', email: 'test@example.com' } as User
    authStore.session = { id: 'sess-42', userId: 'user-42' } as Session

    const characterStore = useCharacterStore()
    vi.spyOn(characterStore, 'fetchList').mockResolvedValue({} as never)

    const char = makeCharacter('char-2')
    char.likes = [{ userId: 'local', characterId: 'char-2' }]
    char.bookmarks = [{ userId: 'user-42', characterId: 'char-2' }]
    characterStore.characters.set('char-2', char)

    const app = createApp(V2Index)
    app.use(pinia)
    app.mount(container)
    await flushUi()

    const bookmarkBtn = container.querySelector('button[aria-label="Bookmark"]') as HTMLButtonElement
    const likeBtn = container.querySelector('button[aria-label="Like"]') as HTMLButtonElement

    expect(likeBtn.innerHTML).toContain('i-solar-heart-outline')
    expect(bookmarkBtn.innerHTML).toContain('i-solar-star-bold')

    app.unmount()
  })
})
