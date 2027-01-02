<script setup lang="ts">
import SceneMenuHost from '../components/menu/SceneMenuHost.vue'
import TemplateQuestionsSheet from '../components/templates/TemplateQuestionsSheet.vue'
import SettingUpHost from '../components/start/SettingUpHost.vue'
import { homeLens, isLensFor, thirdLens, type Lens } from '@shiro/core'
import { useMediaQuery } from '@vueuse/core'
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  watchEffect,
} from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import BrandArt from '../components/base/BrandArt.vue'
import AppShell from '../components/shell/AppShell.vue'
import { useStarters } from '../stores/starters'
import BoardHeader from '../components/board/BoardHeader.vue'
import PublishHeader from '../components/publish/PublishHeader.vue'
import WorldHeader from '../components/world/WorldHeader.vue'
import InspectSheet from '../components/shell/InspectSheet.vue'
import ReplaceSheet from '../components/shell/ReplaceSheet.vue'
import NewerSchema from '../components/shell/NewerSchema.vue'
import TemplateEditBanner from '../components/templates/TemplateEditBanner.vue'
import { useTemplateEditStore } from '../stores/templateEdit'
import InboxSheet from '../components/inbox/InboxSheet.vue'
import DeskTabs from '../components/shell/DeskTabs.vue'
import TabPicker from '../components/shell/TabPicker.vue'
import BlankTab from '../components/shell/BlankTab.vue'
import EmptyState from '../components/base/EmptyState.vue'
import { useBackend } from '../backend/types'
import { useAgentExports } from '../composables/useAgentExports'
import { usePresenceStore } from '../stores/presence'
import { tabKey, useDeskTabsHost } from '../composables/useDeskTabs'
import { sceneFromUrl } from '../composables/sceneFromUrl'
import { useOpenSettings } from '../composables/useOpenSettings'
import { useShortcuts } from '../composables/useShortcuts'
import { useSlowly } from '../composables/useSlowly'
import { useStrayTyping } from '../composables/useStrayTyping'
import { useWorld } from '../composables/useWorld'
import { textScopeOf, useWriteViewHost } from '../composables/useWriteView'
import { usePlatform } from '../platform'
import { useShiroStore } from '../stores/shiro'
import { useBoardStore } from '../stores/board'
import { useAnalysisStore } from '../stores/analysis'
import { usePassesStore } from '../stores/passes'
import { useStructuresStore } from '../stores/structures'
import { useUiStore } from '../stores/ui'
import { useSettingUpStore } from '../stores/settingUp'
import { useWorkspaceStore } from '../stores/workspace'
import { whenIdle } from '../composables/whenIdle'
import { LENS, preloadLenses } from './lenses/load'
import TranslationView from '../components/write/TranslationView.vue'
import LanguagePill from '../components/write/LanguagePill.vue'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const workspace = useWorkspaceStore()
const ui = useUiStore()
const boardStore = useBoardStore()
const platform = usePlatform()
useShortcuts(
  () => ({ replace: () => (ui.replaceOpen = true), history: () => ui.openHistory() }),
  platform.mac,
)
// Letters typed with no field focused land in the last field typed in on this lens, else the
// lens's main text, else the project search (useStrayTyping).
useStrayTyping({
  screen: () => String(route.params.lens ?? ''),
  root: () => document.querySelector<HTMLElement>('.shell'),
  enabled: () => route.name === 'lens' && !!project.value,
  fallback: (key) => {
    ui.paletteSeed = key
    ui.paletteOpen = true
  },
})
// The project's history lives in the panel, under Versions: every change to the book on the
// whole book, one scene's beside its versions. On the Board, the whole book's opens in its own
// panel; asked for from anywhere else, Write opens to show it.
watch(
  () => ui.historyAsk,
  (a) => {
    if (!a || !project.value) return
    if (!a.scene && route.name === 'lens' && route.params.lens === 'board') {
      ui.historyHeard = a.n
      boardStore.selected = null
      ui.openBoardSection('versions')
      return
    }
    const inWrite = route.name === 'lens' && route.params.lens === 'write'
    if (a.scene && inWrite) return
    if (!a.scene && inWrite && route.query.scope === 'book') return
    void router.push({
      name: 'lens',
      params: { projectId: project.value.id, lens: 'write' },
      query: a.scene ? { scene: a.scene } : { ...(inWrite ? route.query : {}), scope: 'book' },
    })
  },
)
const opening = ref(true)
const waiting = useSlowly(opening)
const backend = useBackend()
const cloud = backend.cloud ?? null
/** A cloud project that could not open because Shiro is out of reach: the heron waits with it. */
const offline = ref<null | 'offline' | 'mode'>(null)

async function openProject(id: string) {
  opening.value = true
  offline.value = null
  const ok = await workspace.open(id).catch(() => false)
  opening.value = false
  if (ok) return
  const cloudProject = workspace.projects.find((p) => p.id === id)?.storage === 'cloud'
  if (cloud && cloudProject && cloud.state.offlineMode) offline.value = 'mode'
  else if (cloud && cloudProject && !cloud.state.online) offline.value = 'offline'
  else router.replace('/')
}
watch(() => String(route.params.projectId), openProject, { immediate: true })
// Back online: try again on its own.
watch(
  () => cloud?.state.online,
  (on) => {
    if (on && offline.value === 'offline') void openProject(String(route.params.projectId))
  },
)
// Offline mode turned off in Privacy (the button below opens it over this book): open it now.
watch(
  () => cloud?.state.offlineMode,
  (on) => {
    if (!on && offline.value === 'mode') void openProject(String(route.params.projectId))
  },
)
const openSettings = useOpenSettings()

// Each lens loads when it is first shown (views/lenses/load.ts), the others once the book is up.
const BoardLens = defineAsyncComponent(LENS.board)
const WriteLens = defineAsyncComponent(LENS.write)
const WorldLens = defineAsyncComponent(LENS.world)
const PublishLens = defineAsyncComponent(LENS.publish)
onMounted(() => whenIdle(preloadLenses, 4000))

const project = computed(() => (opening.value ? null : workspace.current))
const templateEdit = useTemplateEditStore()
const settingUp = useSettingUpStore()
/** The Settings › Book sections a template being edited is made of. */
const TEMPLATE_PARTS = ['templates', 'structure', 'labels']
const lens = computed<Lens>(() => {
  const p = project.value
  const l = String(route.params.lens)
  if (!p) return 'write'
  // A template being edited is no book to publish (Edit template, docs/templates/README.md,
  // “Edit template”), but what it is made of opens: its templates, structure and labels
  // (docs/templates/README.md, “Edit template”).
  if (
    l === 'publish' &&
    templateEdit.active &&
    !TEMPLATE_PARTS.includes(String(route.query.section ?? ''))
  )
    return 'write'
  // World and Research are the same lens; follow the project's type if the URL names the other.
  // While With AI's Reading has not said which it is, the book shows its Board.
  if (l === 'world' || l === 'research')
    return settingUp.notebookWaits ? 'board' : thirdLens(p.type)
  // A lens the project does not have (any lens but the Notebook's in a Carnet): its own first.
  return isLensFor(p.type, l) ? l : homeLens(p.type)
})

// The lens the book is on screen in, shared with Shiro Cloud: an outside agent learns which book
// the writer has open, and where (stores/presence `inLens`).
const presence = usePresenceStore()
watch(
  [() => presence.project, lens],
  ([id, l]) => {
    if (id) presence.inLens(l)
  },
  { immediate: true },
)
onBeforeUnmount(() => presence.inLens(null))
// An outside agent's export of the book is said, with its file (useAgentExports).
useAgentExports()

// A check of the draft against a structure opens on the Board, in Structure mode (docs/structures).
const structures = useStructuresStore()
watch(
  () => structures.check,
  (c) => {
    if (c && project.value && lens.value !== 'board')
      void router.push({ name: 'lens', params: { projectId: project.value.id, lens: 'board' } })
  },
)

watchEffect(() => {
  // The same route, so You stays open over the book while its lens is corrected.
  if (project.value && route.params.lens !== lens.value)
    router.replace({
      name: route.name === 'lens-settings' ? 'lens-settings' : 'lens',
      params: { ...route.params, projectId: project.value.id, lens: lens.value },
      query: route.query,
    })
})

/** The scene or note open in Write: from the URL, else the first scene of the manuscript. */
const sceneId = computed(() => {
  void workspace.version
  const v = workspace.vault
  if (!v) return null
  return sceneFromUrl(v, typeof route.query.scene === 'string' ? route.query.scene : null)
})
/** A language of the book shown side by side with the original in Write (docs/translations.md). */
const translating = computed(() => {
  const l = route.query.tl
  return typeof l === 'string' && l && l !== workspace.vault?.project.language ? l : null
})
/** Several scenes as one text in Write: a chapter, a collection or the whole book. */
const scope = computed(() => textScopeOf(route.query.scope))
/** A blank tab's id, in Write or World: the sheet shows what to do next instead of the lens. */
const blank = computed(() =>
  project.value &&
  typeof route.query.blank === 'string' &&
  route.query.blank &&
  (lens.value === 'write' || lens.value === 'world' || lens.value === 'research')
    ? route.query.blank
    : null,
)

const crumbs = computed(() => {
  void workspace.version
  const v = workspace.vault
  if (blank.value) return [t('tabs.new')]
  // Write's whole book or one scene: the outline and the page say which.
  if (lens.value === 'write' && v && scope.value?.startsWith('collection:'))
    return [t('lens.write'), t('continuous.asOneText')]
  // Anything else names nothing here: the rail, the tab, the columns, the outline, the side list and
  // the page say what is open.
  return []
})

const world = useWorld()
const shiro = useShiroStore()
// Background reading follows the open project (docs/analysis section 10).
useAnalysisStore()
const passes = usePassesStore()

// ---------------------------------------------------------------- tabs

const phone = useMediaQuery('(max-width: 699px)')
/**
 * What the sheet shows, as a tab key, whether a tab holds it or not: a scene or note, or several
 * scenes as one text, in Write; what World has open (its own page while it is empty); the Board or
 * Publish, except on the phone, whose bar names them; else nothing.
 */
const shownTab = computed(() => {
  if (!project.value) return null
  if (blank.value) return tabKey({ kind: 'blank', id: blank.value })
  if (lens.value === 'board' || lens.value === 'publish')
    return phone.value ? null : tabKey({ kind: 'place', place: lens.value })
  if (lens.value === 'write') {
    if (scope.value) return tabKey({ kind: 'text', scope: scope.value })
    return sceneId.value
  }
  if (lens.value !== 'world' && lens.value !== 'research') return null
  const s = world.selection.value
  // Nothing while the World loads; its home is a page of its own, as the Board is.
  // A draft being made with Shiro is not kept, so it never takes a tab.
  if (s.type === 'none' || s.type === 'create') return null
  if (s.type === 'entry' || s.type === 'board') return tabKey({ kind: s.type, id: s.id })
  if (s.type === 'folder') return tabKey({ kind: 'folder', id: s.key })
  return tabKey({ kind: 'view', view: s.type })
})
const tabs = useDeskTabsHost(() => shownTab.value)
// After the tabs: the rail sends Write back to its last tab before the setting applies.
useWriteViewHost()
/** The new tab's picker: a blank tab's Go to, Cmd+O and Cmd+K. */
const picking = ref(false)
/**
 * Closes the lit tab. From the keys, with no tab open, it closes the window instead, as Cmd+W did
 * before tabs took it.
 */
function closeTab(window = false) {
  const lit = tabs.current.value
  if (lit) tabs.close(lit)
  else if (window && !tabs.tabs.value.length) void backend.closeWindow?.()
}
watch(
  () => ui.command,
  (c) => {
    if (c?.name === 'open-tab') picking.value = true
    else if (c?.name === 'new-tab') void tabs.openBlank()
    else if (c?.name === 'close-tab') closeTab()
    else if (c?.name === 'reopen-tab') tabs.reopen()
  },
)
useShortcuts(
  // You, open over the book, hides the tabs: their keys wait until it closes.
  () =>
    route.name === 'lens-settings'
      ? {}
      : {
          // A blank tab, as in Obsidian; Cmd+O finds a thing to open.
          'tab-new': () => void tabs.openBlank(),
          'tab-find': () => (picking.value = true),
          'tab-close': () => closeTab(true),
          'tab-reopen': () => tabs.reopen(),
          // Only with tabs open, so the keys stay free in the text otherwise.
          ...(tabs.tabs.value.length > 0
            ? {
                'tab-next': () => tabs.cycle(1),
                'tab-previous': () => tabs.cycle(-1),
                // Cmd+1 to Cmd+8 show that tab, Cmd+9 the last one, as in a browser.
                ...Object.fromEntries(
                  [1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`tab-${n}`, () => tabs.showAt(n - 1)]),
                ),
                'tab-last': () => tabs.showAt(-1),
              }
            : {}),
        },
  platform.mac,
)

// What Shiro sees outside Write (Write reports its scene and selection itself).
watchEffect(() => {
  if (lens.value === 'board') shiro.focus = { view: 'board', scenes: [], mode: boardStore.mode }
  else if (lens.value === 'world' || lens.value === 'research')
    shiro.focus = { view: 'world', ...(world.entry.value ? { entry: world.entry.value.id } : {}) }
  else if (lens.value === 'publish') shiro.focus = { view: 'publish', tab: 'overview' }
})

/**
 * The suggestions model writes the chat's starters from the view; without it there are none. While
 * With AI's sheet is up there is no chat (`settingUp.chatless`), and no chips of the stage's own.
 */
const suggestions = useStarters(
  computed(() => (passes.mode === 'revise' ? passes.active?.name : undefined)),
)
</script>

<template>
  <AppShell
    v-if="project"
    :project="project"
    :active="lens"
    :crumbs="crumbs"
    :focusable="lens === 'write' && !blank"
    :no-page="lens === 'write' && !blank && !sceneId && !scope"
    :no-lead="(lens === 'write' || lens === 'publish') && !blank"
    :float-header="
      (lens === 'write' || lens === 'world' || lens === 'research' || lens === 'publish') && !blank
    "
    :suggestions="suggestions"
    :bare="settingUp.onSheet"
  >
    <template v-if="blank" #header />
    <template v-else-if="lens === 'board'" #header><BoardHeader /></template>
    <template v-else-if="lens === 'world' || lens === 'research'" #header><WorldHeader /></template>
    <template v-else-if="lens === 'publish'" #header><PublishHeader /></template>
    <!-- Write names nothing in the header (the title, the tab and the outline do): the scene's menu and
         the sprint timer sit at its right end, before Focus; the save state is in the line under the
         text (WordCount). How the writer is working (ModeMenu)
         is at the right of the line under the text. -->
    <template v-else-if="lens === 'write'" #header>
      <LanguagePill />
      <span id="write-title-tools" class="write-title-tools" />
    </template>
    <!-- Where Write's or the Notebook's outline does not fit beside the page, the page's place sits
         here and opens it (PlaceButton). -->
    <template v-if="(lens === 'write' || lens === 'world' || lens === 'research') && !blank" #crumb>
      <span id="lens-place" class="lens-place-slot" :class="{ keep: lens !== 'write' }" />
    </template>
    <!-- No tabs on a phone: the row would take a line of the text. -->
    <template v-if="tabs.tabs.value.length > 0 && !phone" #tabs>
      <DeskTabs desk />
    </template>
    <!-- With AI's outline is asked on the setup sheet (AiSetupDialog), beside the chat: nothing
         of the book behind it until it is kept. -->
    <span v-if="settingUp.onSheet" aria-hidden="true" />
    <BlankTab v-else-if="blank" :key="blank" />
    <BoardLens v-else-if="lens === 'board'" />
    <TranslationView
      v-else-if="lens === 'write' && translating"
      :scene-id="sceneId"
      :lang="translating"
      :only="route.query.tv === 'only'"
    />
    <WriteLens v-else-if="lens === 'write'" :scene-id="sceneId" :scope="scope" />
    <WorldLens v-else-if="lens === 'world' || lens === 'research'" :kind="lens" />
    <PublishLens v-else />
    <ReplaceSheet v-if="workspace.vault" />
    <InboxSheet v-if="workspace.vault" />
    <NewerSchema />
    <TemplateEditBanner />
    <InspectSheet v-if="workspace.vault" />
    <TabPicker v-if="workspace.vault" v-model:open="picking" />
    <SceneMenuHost v-if="workspace.vault" />
    <TemplateQuestionsSheet v-if="workspace.vault" />
    <SettingUpHost v-if="workspace.vault" />
  </AppShell>
  <div v-else-if="offline" class="opening">
    <EmptyState
      art="heron-offline"
      :text="t(offline === 'mode' ? 'states.offlineMode' : 'states.offlineProject')"
    >
      <span class="ways">
        <button
          v-if="offline === 'mode'"
          type="button"
          class="back"
          data-testid="offline-privacy"
          @click="openSettings({ section: 'privacy' })"
        >
          {{ t('settings.openPage', { page: t('settings.sections.privacy') }) }}
        </button>
        <RouterLink to="/" :class="offline === 'mode' ? 'shiro-button' : 'back'">{{
          t('states.backHome')
        }}</RouterLink>
      </span>
    </EmptyState>
  </div>
  <div v-else class="opening" role="status" :aria-label="t('states.loading')">
    <!-- The heron over the app's name, which breathes while the project opens. -->
    <div v-if="waiting" class="opening-mark" aria-hidden="true">
      <BrandArt name="heron-waiting" class="opening-heron" />
      <span class="opening-name">{{ t('app.name') }}</span>
    </div>
  </div>
</template>

<style scoped>
/* Write's scene menu and star (teleported from WriteLens) and the sprint timer (from WordCount) land
   here, as items of the header. */
.lens-place-slot {
  display: flex;
  min-width: 0;
}
/* The Notebook's header holds little beside it ("Facts as of" in a series, which scrolls on its
   own): its place keeps its name rather than giving way to it. */
.lens-place-slot.keep {
  flex-shrink: 0;
  max-width: 50%;
}
.write-title-tools {
  display: contents;
}
.opening {
  display: flex;
  height: 100%;
  background: var(--desk);
}
.opening-mark {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-7);
  padding: var(--space-7) var(--space-5);
}
.opening-heron {
  width: 160px;
  height: 153px;
  color: var(--ink);
}
/* Set like the wordmark on Home: lower-case sans, tight. */
.opening-name {
  font: 600 25px/1 var(--font-sans);
  letter-spacing: -0.035em;
  text-transform: lowercase;
  color: var(--ink);
  animation: opening-pulse 1.8s ease-in-out infinite;
}
@keyframes opening-pulse {
  50% {
    opacity: 0.3;
  }
}
@media (prefers-reduced-motion: reduce) {
  .opening-name {
    animation: none;
  }
}
.ways {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
.ways .shiro-button {
  height: 32px;
  text-decoration: none;
}
.back {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--radius-md);
  background: var(--ink);
  color: var(--on-ink);
  font: var(--type-ui-body-strong);
  text-decoration: none;
}
.back:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
</style>
