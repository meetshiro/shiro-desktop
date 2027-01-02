import { KIND_FOLDERS, thirdLens, type World } from '@shiro/core'
import { useMediaQuery } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import { useBoardStore } from '../stores/board'
import { useUiStore, type Beside } from '../stores/ui'
import { useWorkspaceStore } from '../stores/workspace'
import { ALONE, textScopeOf, useWriteView, type TextScope } from './useWriteView'

// The tabs on the desk above the sheet. A tab holds a thing: a scene or a note, or several scenes
// as one text (a chapter, a collection, the whole book) in Write; an entry, a media board or one of
// World's pages in World (or Research); the Board or Publish. One row per project mixes them, and
// the rail follows the open tab: a scene's tab lights Write, an entry's lights World.
//
// The rules, in order:
//
// 1. No tab open: going somewhere opens none. A project starts with an empty row, and the row and
//    its + are hidden so the sheet takes the room; Cmd+T, Cmd+O, a Cmd-click or Open in new tab
//    opens the first tabs: one for what the sheet shows, then the new one after it.
// 2. Tabs open: whatever the sheet shows has a tab, lit. The thing's tab lights if it has one;
//    otherwise a link followed from a lit tab takes that tab's place when both belong to the same
//    lens, as in a browser; anything else (another lens, the Board or Publish from the rail, a
//    result from Cmd+K) opens a new tab after the lit one.
// 3. The writer opens a tab on purpose with Cmd or Ctrl and a middle click on a link or the rail,
//    the new tab's picker (Cmd+O), Open in new tab, or the + (Cmd+T).
// 4. The rail names a lens, not a thing: Write and World go back to what was last open in them.
//
// The keys, as in a browser: Cmd+1 to Cmd+8 show the tab at that place and Cmd+9 the last one;
// Cmd+Alt+arrows or Ctrl+Tab step through the row; Cmd+W closes the lit tab (the window, with no tab
// open) and Cmd+Shift+T opens the last closed one again. The lenses take Control (Mac) or Alt and 1-4.
//
// The + after the tabs (Cmd+T) opens a blank tab, as in Obsidian: it belongs to no lens and shows
// what to do next (BlankTab). Whatever is opened from it, from its buttons, the picker, the binder
// or a link, takes its place; the Board and Publish, from the rail, open beside it instead.

/**
 * World's pages that are not an entry, a board or a folder. `home` is World's first page, its
 * folders, pages and recent entries: what World opens on until something else was open in it.
 */
export const WORLD_VIEWS = [
  'map',
  'style',
  'continuity',
  'trackers',
  'threads',
  'queue',
  'home',
] as const
export type WorldView = (typeof WORLD_VIEWS)[number]

/**
 * The lenses that are one page each, the whole book, not a thing in it: a tab of their own when the
 * writer opens one (Cmd or Ctrl, or a middle click, on the rail).
 */
export const PLACES = ['board', 'publish'] as const
export type Place = (typeof PLACES)[number]

export type TabTarget =
  | { kind: 'doc'; id: string }
  | { kind: 'text'; scope: TextScope }
  | { kind: 'entry'; id: string }
  | { kind: 'board'; id: string }
  /** One of the World outline's folders as a page: a kind's (`character`) or `own:<folder>`. */
  | { kind: 'folder'; id: string }
  | { kind: 'view'; view: WorldView }
  | { kind: 'place'; place: Place }
  | { kind: 'blank'; id: string }

/** The lens a tab belongs to: Write, World (Research in non-fiction), the Board or Publish. */
export type TabLens = 'write' | 'world' | Place

/**
 * Tabs are saved as keys: a scene or note's id, as tabs were before, or `text:`, `entry:`, `board:`
 * (a media board in World), `folder:`, `view:`, `place:`.
 */
export function tabKey(t: TabTarget): string {
  if (t.kind === 'doc') return t.id
  if (t.kind === 'text') return `text:${t.scope}`
  if (t.kind === 'view') return `view:${t.view}`
  if (t.kind === 'place') return `place:${t.place}`
  if (t.kind === 'blank') return `blank:${t.id}`
  return `${t.kind}:${t.id}`
}

export function parseTab(key: string): TabTarget {
  const scope = key.startsWith('text:') ? textScopeOf(key.slice('text:'.length)) : null
  if (scope) return { kind: 'text', scope }
  if (key.startsWith('entry:')) return { kind: 'entry', id: key.slice('entry:'.length) }
  if (key.startsWith('board:')) return { kind: 'board', id: key.slice('board:'.length) }
  if (key.startsWith('folder:')) return { kind: 'folder', id: key.slice('folder:'.length) }
  if (key.startsWith('blank:')) return { kind: 'blank', id: key.slice('blank:'.length) }
  const view = key.startsWith('view:') ? key.slice('view:'.length) : null
  if (view && (WORLD_VIEWS as readonly string[]).includes(view))
    return { kind: 'view', view: view as WorldView }
  const place = key.startsWith('place:') ? key.slice('place:'.length) : null
  if (place && (PLACES as readonly string[]).includes(place))
    return { kind: 'place', place: place as Place }
  return { kind: 'doc', id: key }
}

/** A World folder's tab key names a kind (`character`) or one of the writer's folders (`own:Factions`). */
function folderExists(w: World, id: string): boolean {
  if (id.startsWith('own:')) return w.folders().includes(id.slice('own:'.length))
  return Object.hasOwn(KIND_FOLDERS, id)
}

/** A blank tab belongs to no lens. */
export function lensOfTab(key: string): TabLens | null {
  const t = parseTab(key)
  if (t.kind === 'blank') return null
  if (t.kind === 'place') return t.place
  return t.kind === 'doc' || t.kind === 'text' ? 'write' : 'world'
}

export const isBlankTab = (key: string | null | undefined): boolean =>
  !!key && parseTab(key).kind === 'blank'

/** A new blank tab's key. */
export function blankTab(): string {
  return tabKey({ kind: 'blank', id: Math.random().toString(36).slice(2, 10) })
}

/**
 * What a tab shows in the pane beside the text in Write; several scenes as one text, boards and
 * World's pages do not go there.
 */
export function besideOf(key: string): Beside | null {
  const t = parseTab(key)
  if (t.kind === 'doc') return { kind: 'doc', id: t.id }
  if (t.kind === 'entry') return { kind: 'entry', id: t.id }
  return null
}

/** The tab the sheet shows, set by the project view; on the phone, none on the Board or in Publish. */
const shown = ref<{ project: string; key: string } | null>(null)
/** The tab being dragged, so the pane in Write can offer to take it. */
const dragging = ref<string | null>(null)

/**
 * Tabs closed in this window, per project, the last closed last: Cmd+Shift+T opens them again, as
 * in a browser. Not saved: a closed tab is a moment's regret, not a history.
 */
const closedTabs: Record<string, string[]> = {}
const CLOSED_KEPT = 20

export function useDeskTabs() {
  const ui = useUiStore()
  const workspace = useWorkspaceStore()
  const board = useBoardStore()
  const router = useRouter()
  const writeView = useWriteView()
  const phone = useMediaQuery('(max-width: 699px)')
  const project = computed(() => workspace.currentId)

  /** Whether the thing a tab holds is there to show. */
  function exists(key: string): boolean {
    void workspace.version
    void workspace.worldVersion
    const t = parseTab(key)
    if (t.kind === 'place') return !phone.value
    if (t.kind === 'blank') return true
    if (t.kind === 'doc') {
      const kind = workspace.vault?.node(t.id)?.kind
      return kind === 'scene' || kind === 'note'
    }
    if (t.kind === 'text') {
      const v = workspace.vault
      if (!v) return false
      if (t.scope === 'book') return true
      if (t.scope.startsWith('chapter:'))
        return v.node(t.scope.slice('chapter:'.length))?.kind === 'folder'
      // Collections load after the book: the tab stays until they are read.
      if (board.collectionsFor !== project.value) return true
      return board.collections.some((c) => c.id === t.scope.slice('collection:'.length))
    }
    const w = workspace.world
    if (!w) return false
    if (t.kind === 'entry') return !!w.get(t.id)
    if (t.kind === 'board') return w.boards.some((b) => b.id === t.id)
    if (t.kind === 'folder') return folderExists(w, t.id)
    if (t.view === 'home') return true
    // Threads are a series': a book on its own has none.
    if (t.view === 'threads') return !!workspace.series && w.root !== 'Research'
    // Research has no map, continuity or queue.
    return t.view === 'style' || w.root !== 'Research'
  }
  /**
   * The saved row without scenes and notes that are gone. Entries and boards stay while World is
   * away (it loads after the book, and a series World can stand in for the book's): they show again
   * once it is back.
   */
  function saved(): string[] {
    const id = project.value
    if (!id) return []
    const vault = workspace.vault
    return (ui.tabs[id] ?? []).filter((k) => !vault || lensOfTab(k) !== 'write' || exists(k))
  }
  function save(keys: string[]) {
    if (project.value) ui.setTabs(project.value, [...new Set(keys)])
  }

  const current = computed(() =>
    shown.value && shown.value.project === project.value ? shown.value.key : null,
  )
  /** The row on the desk: the tabs the writer opened. What the sheet shows may have none. */
  const tabs = computed(() => {
    const id = project.value
    return (id ? (ui.tabs[id] ?? []) : []).filter(exists)
  })

  function routeOf(key: string): RouteLocationRaw {
    const t = parseTab(key)
    const projectId = project.value ?? ''
    if (t.kind === 'place') return { name: 'lens', params: { projectId, lens: t.place } }
    if (t.kind === 'doc') {
      // A scene's tab shows it alone, even when Write shows scenes as one text.
      const query =
        writeView.view.value !== 'scene' && workspace.vault?.node(t.id)?.kind === 'scene'
          ? { scene: t.id, scope: ALONE }
          : { scene: t.id }
      return { name: 'lens', params: { projectId, lens: 'write' }, query }
    }
    if (t.kind === 'text')
      return { name: 'lens', params: { projectId, lens: 'write' }, query: { scope: t.scope } }
    if (t.kind === 'blank') {
      // A blank tab stays in the lens in view, Write or World, so the rail does not move.
      const now = String(router.currentRoute.value.params.lens ?? '')
      const lens = now === 'world' || now === 'research' ? now : 'write'
      return { name: 'lens', params: { projectId, lens }, query: { blank: t.id } }
    }
    const lens = thirdLens(workspace.current?.type ?? 'novel')
    const query =
      t.kind === 'entry'
        ? { entry: t.id }
        : t.kind === 'board'
          ? { board: t.id }
          : t.kind === 'folder'
            ? { folder: t.id }
            : { view: t.view }
    return { name: 'lens', params: { projectId, lens }, query }
  }
  function show(key: string) {
    return router.push(routeOf(key))
  }
  /**
   * Puts a tab after the lit one, or at the end when none is lit, unless it is open already. What
   * the sheet shows outside the tabs (no tab open yet, or its tab closed) gets a tab first, so
   * opening another tab keeps it, as in a browser.
   */
  function insert(key: string) {
    // No tabs on a phone: what opens shows in place.
    if (phone.value) return
    const list = saved()
    if (list.includes(key)) return
    const c = current.value
    if (c && c !== key && !list.includes(c) && exists(c)) list.push(c)
    const i = c ? list.indexOf(c) : -1
    list.splice(i >= 0 ? i + 1 : list.length, 0, key)
    save(list)
  }
  /**
   * Shows a thing: in a new tab, or in the open one when it belongs to the same lens. From a blank
   * tab, the thing takes the blank tab's place (or shows its own tab, and the blank one goes).
   */
  function open(key: string, opts: { newTab?: boolean } = {}) {
    const c = current.value
    if (c && isBlankTab(c) && c !== key) {
      const list = saved()
      if (!list.includes(c)) list.push(c)
      const i = list.indexOf(c)
      if (list.includes(key)) list.splice(i, 1)
      else list[i] = key
      save(list)
    } else if (opts.newTab) insert(key)
    return show(key)
  }
  /** Opens a blank tab after the open one. */
  function openBlank() {
    if (phone.value) return
    const key = blankTab()
    insert(key)
    return show(key)
  }
  /**
   * Any tab closes, the last one too. Closing the lit tab shows its neighbour; with none left, the
   * sheet keeps what it shows, now outside the tabs (rule 1), or leaves a blank tab for its lens.
   */
  /** Remembers closed tabs for Cmd+Shift+T; blank tabs hold nothing to reopen. */
  function remember(keys: string[]) {
    const id = project.value
    if (!id) return
    const list = (closedTabs[id] ??= [])
    for (const k of keys) if (!isBlankTab(k)) list.push(k)
    if (list.length > CLOSED_KEPT) list.splice(0, list.length - CLOSED_KEPT)
  }
  function close(key: string) {
    const row = tabs.value
    if (!row.includes(key)) return
    remember([key])
    const i = row.indexOf(key)
    const rest = row.filter((k) => k !== key)
    save(saved().filter((k) => k !== key))
    if (key !== current.value) return
    const next = rest[i] ?? rest[i - 1]
    if (next) void show(next)
    else if (isBlankTab(key)) {
      const lens = String(router.currentRoute.value.params.lens ?? 'write')
      void router.push({ name: 'lens', params: { projectId: project.value ?? '', lens } })
    }
  }
  function closeOthers(key: string) {
    remember(tabs.value.filter((k) => k !== key))
    save([key])
    if (key !== current.value) void show(key)
  }
  /** Closes the tabs after this one; the lit tab among them hands the sheet to this one. */
  function closeRight(key: string) {
    const row = tabs.value
    const i = row.indexOf(key)
    if (i < 0) return
    const gone = row.slice(i + 1)
    remember(gone)
    save(saved().filter((k) => !gone.includes(k)))
    if (current.value && gone.includes(current.value)) void show(key)
  }
  /** Opens the last closed tab that is still there and not open again, after the lit one. */
  function reopen(): boolean {
    if (phone.value) return false
    const list = project.value ? closedTabs[project.value] : undefined
    while (list?.length) {
      const key = list.pop()!
      if (!exists(key) || tabs.value.includes(key)) continue
      insert(key)
      void show(key)
      return true
    }
    return false
  }
  /** Whether a closed tab is there to open again. */
  function canReopen(): boolean {
    const list = project.value ? closedTabs[project.value] : undefined
    return !!list?.some((k) => exists(k) && !tabs.value.includes(k))
  }
  /** Shows the tab at a place in the row, from 0; -1 is the last tab. */
  function showAt(index: number) {
    const row = tabs.value
    const key = index < 0 ? row.at(-1) : row[index]
    if (key && key !== current.value) void show(key)
  }
  function cycle(step: number) {
    const row = tabs.value
    const i = row.indexOf(current.value ?? '')
    // With a tab lit, one alone has nowhere to go; with none lit, the keys reach the row.
    if (!row.length || (i >= 0 && row.length < 2)) return
    const from = i < 0 ? (step > 0 ? -1 : 0) : i
    const next = row[(from + step + row.length) % row.length]
    if (next) void show(next)
  }
  /** Moves a tab before another, or to the end. */
  function move(key: string, before: string | null) {
    if (key === before) return
    const list = tabs.value.filter((k) => k !== key)
    const i = before ? list.indexOf(before) : -1
    list.splice(i >= 0 ? i : list.length, 0, key)
    // Keep what is saved but not shown (World away) after the row.
    save([...list, ...saved().filter((k) => !list.includes(k))])
  }
  /**
   * What a lens opens on: the thing last shown in it, in a tab or not, while it is there; else its
   * last tab in the row.
   */
  function lastOf(lens: 'write' | 'world'): string | null {
    const row = tabs.value
    const last = project.value ? ui.lastTab[project.value]?.[lens] : undefined
    if (last && lensOfTab(last) === lens && exists(last)) return last
    return [...row].reverse().find((k) => lensOfTab(k) === lens) ?? null
  }
  /**
   * The tab a lens opens in a new tab (a Cmd click or its menu on the rail): what was last open in
   * it, else the scene last written in, or World's home.
   */
  function tabFor(lens: 'write' | 'world'): string | null {
    const last = lastOf(lens)
    if (last) return last
    if (lens === 'write') {
      const scene = workspace.lastScene
      return scene && exists(scene) ? scene : null
    }
    return tabKey({ kind: 'view', view: 'home' })
  }
  /**
   * Pins a tab's scene, note or entry beside the text in Write and shows Write, on another of its
   * tabs when this one is the scene being written (a scene is never beside itself).
   */
  function openBeside(key: string) {
    const what = besideOf(key)
    const id = project.value
    if (!what || !id) return
    // No pane on a phone: it opens in place instead.
    if (phone.value) return void show(key)
    ui.pin(id, what)
    const c = current.value
    if (c && c !== key && lensOfTab(c) === 'write') return
    const last = lastOf('write')
    const other =
      last && last !== key
        ? last
        : [...tabs.value].reverse().find((k) => k !== key && lensOfTab(k) === 'write')
    if (other) void show(other)
    else if (c === null || lensOfTab(c) !== 'write')
      void router.push({ name: 'lens', params: { projectId: id, lens: 'write' } })
  }

  return {
    tabs,
    current,
    dragging,
    exists,
    routeOf,
    show,
    open,
    openBlank,
    insert,
    close,
    closeOthers,
    closeRight,
    reopen,
    canReopen,
    showAt,
    cycle,
    move,
    lastOf,
    tabFor,
    openBeside,
  }
}

/**
 * Keeps the lit tab in step with what the sheet shows, and sends the rail to what was last open in
 * a lens. Called once, by the project view, with the key of what the sheet shows.
 */
export function useDeskTabsHost(showing: () => string | null) {
  const ui = useUiStore()
  const workspace = useWorkspaceStore()
  const router = useRouter()
  const desk = useDeskTabs()

  /** What the sheet showed last, while something was shown: where a link was followed from. */
  let before: { project: string; key: string } | null = null
  watch(
    () => [workspace.currentId, showing()] as const,
    ([project, key]) => {
      shown.value = project && key ? { project, key } : null
      if (!project || !key) return
      const prev = before?.project === project ? before.key : null
      before = { project, key }
      const lens = lensOfTab(key)
      if (lens === 'write' || lens === 'world') ui.setLastTab(project, lens, key)
      const vault = workspace.vault
      const list = (ui.tabs[project] ?? []).filter(
        (k) => !vault || lensOfTab(k) !== 'write' || desk.exists(k),
      )
      if (list.includes(key)) return
      // Rule 1: with no tab open, going somewhere opens none, nor does a thing not there to hold a
      // tab.
      if (!list.length || !desk.exists(key)) return
      // Rule 2: a link takes the place of the lit tab it was followed from within a lens, and a
      // thing opened from a blank tab takes its place (not the Board or Publish, which open beside
      // it). Anything else opens a new tab after the lit one, or at the end: what the project
      // opens on too, when no tab holds it (nothing came before it).
      const i = prev ? list.indexOf(prev) : -1
      if (prev && i >= 0) {
        const fills = isBlankTab(prev) && parseTab(key).kind !== 'place'
        if (fills || lensOfTab(prev) === lensOfTab(key)) list[i] = key
        else list.splice(i + 1, 0, key)
      } else list.push(key)
      ui.setTabs(project, list)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => (shown.value = null))

  // Rule 4: the rail, the lens keys and the phone's bar name a lens, not a thing: show what was
  // last open in it. The Board and Publish are one page each: their tab lights, or opens (rule 2).
  const off = router.beforeEach((to, from) => {
    if (to.name !== 'lens' || from.name !== 'lens') return
    if (to.params.projectId !== from.params.projectId || to.params.lens === from.params.lens) return
    const lens = String(to.params.lens)
    const q = to.query
    if (q.blank) return
    const tabLens: 'write' | 'world' | null =
      lens === 'write' ? 'write' : lens === 'world' || lens === 'research' ? 'world' : null
    if (!tabLens) return
    if (tabLens === 'write' && (q.scene || q.scope)) return
    if (tabLens === 'world' && (q.entry || q.board || q.view || q.folder)) return
    const last = desk.lastOf(tabLens)
    if (!last) return
    const target = desk.routeOf(last) as {
      name: string
      params: Record<string, string>
      query: Record<string, string>
    }
    return { ...target, query: { ...q, ...target.query } }
  })
  onBeforeUnmount(off)

  return desk
}
