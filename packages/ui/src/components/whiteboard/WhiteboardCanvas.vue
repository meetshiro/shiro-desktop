<script setup lang="ts">
import { useTabsAllowed } from '../../composables/phoneNav'
import DropSpot from '../base/DropSpot.vue'
import RichField from '../base/RichField.vue'
import { dragTakes, fileDrag, takesImage } from '../../drop/fileDrag'
import { droppedFiles } from '../../drop/scan'
import { brainstormAround } from '@shiro/ai'
import {
  alignRects,
  applyCanvasOrder,
  canvasBounds,
  canvasItems,
  canvasNodeId,
  chapterForNode,
  distributeRects,
  docCard,
  entryCard,
  facingSide,
  mergeScenes,
  noteToScene,
  parseCanvas,
  plainLines,
  readingOrder,
  ringAround,
  sceneFromNote,
  serializeCanvas,
  sidePoint,
  tidyRects,
  whiteboardFile,
  worldPath,
  type Align,
  type BinderNode,
  type CanvasEdge,
  type CanvasItem,
  type CanvasNode,
  type CanvasSide,
  type CommitPlan,
  type Entry,
  type JsonCanvas,
  type Rect,
} from '@shiro/core'
import {
  Group,
  ImagePlus,
  PanelLeft,
  Maximize,
  MoreHorizontal,
  Redo2,
  StickyNote,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-vue-next'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuTrigger,
} from 'reka-ui'
import SubmenuTrigger from '../menu/SubmenuTrigger.vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useBoardRights } from '../../composables/useBoardRights'
import { useSettingsAction } from '../../composables/useOpenSettings'
import { useNoticesStore } from '../../stores/notices'
import { DOC_DRAG, useCanvas } from '../../composables/useCanvas'
import { fileBytes, useMediaUrls } from '../../composables/useMediaUrl'
import { usePlatform } from '../../platform'
import { useAiStore } from '../../stores/ai'
import { useBookmarksStore } from '../../stores/bookmarks'
import { useCommentsStore } from '../../stores/comments'
import { useShiroStore } from '../../stores/shiro'
import { useWorkspaceStore } from '../../stores/workspace'
import CanvasBinder from './CanvasBinder.vue'
import CanvasCard from './CanvasCard.vue'
import CanvasCommit from './CanvasCommit.vue'
import CanvasPicker from './CanvasPicker.vue'
import CanvasSceneDialog from './CanvasSceneDialog.vue'
import CanvasSelectionBar from './CanvasSelectionBar.vue'
import { tabKey, useDeskTabs } from '../../composables/useDeskTabs'

// A whiteboard (docs/world/README.md, "Whiteboards"): a freeform board of scene cards, notes, World
// entries, images and arrows, kept in its own JSON Canvas file beside its page in the World, so
// Obsidian opens it too. It is not the Board, whose views show the chapters. Drag the background to pan,
// Ctrl or Cmd and the wheel (or two fingers) to zoom. Cards move by drag or with the arrow keys,
// Alt and the arrows go to the nearest card; the dot on a card's right edge draws an arrow.
// Scene cards show where they sit in the book. A note becomes a scene from its menu, and Shiro
// can brainstorm around a card: its ideas wait, dashed, until the writer keeps or discards them.
// Commit to manuscript reorders the book from the cards. Past a few hundred cards, only those
// near the screen are drawn.
const props = defineProps<{ entry: Entry }>()
const emit = defineEmits<{ open: [id: string]; details: [id: string] }>()
const { t } = useI18n()
const router = useRouter()
const platform = usePlatform()
const workspace = useWorkspaceStore()
/**
 * A whiteboard is the book's own file: changing it needs the book's role. What reaches into the
 * manuscript (commit, a note made a scene, merging) also needs the chapters it changes.
 */
const rights = useBoardRights()
/** Locked (docs/world, "Locks"), the whiteboard is looked at, never changed, by anyone's role. */
const edit = computed(() => rights.value.book && props.entry.data.locked !== true)
const cv = useCanvas(
  () => {
    const w = workspace.world
    return w
      ? {
          id: props.entry.id,
          fs: w.fs,
          path: whiteboardFile(props.entry),
          title: props.entry.name,
        }
      : null
  },
  () => edit.value,
)
const folderOf = (id: string) => workspace.vault?.parentOf(id)?.path ?? ''
const ai = useAiStore()
const shiro = useShiroStore()
const comments = useCommentsStore()
const bookmarks = useBookmarksStore()

const SNAP = 10
const CARD = { width: 240, height: 140 }
const GAP = 40
const ZOOM_MIN = 0.2
const ZOOM_MAX = 2
/** From this many cards on, only those near the screen are drawn. */
const CULL_AT = 200
const NOTE = { width: 240, height: 120 }
/** Set on cards and arrows Shiro proposed and the writer has not kept yet. */
const SUGGESTED = 'shiroSuggested'

const announce = ref('')
const notices = useNoticesStore()
const settingsAction = useSettingsAction()
const viewport = ref<HTMLElement>()
const pan = ref({ x: 40, y: 60 })
const zoom = ref(1)
const selected = ref<string[]>([])
const selectedEdge = ref<string | null>(null)
const menuFor = ref<string | null>(null)
const editing = ref<string | null>(null)
const draft = ref('')
// In the cards' v-for, so Vue fills an array (one note is edited at a time).
const noteField = ref<InstanceType<typeof RichField>[]>([])
const edgeEditing = ref<string | null>(null)
const edgeDraft = ref('')
/** The card an arrow is being drawn from with the keyboard or the menu. */
const connectFrom = ref<string | null>(null)
const picker = ref<'docs' | 'entries' | null>(null)
const pickerOpen = computed({
  get: () => !!picker.value,
  set: (o) => {
    if (!o) picker.value = null
  },
})
const committing = ref(false)
const imageInput = ref<HTMLInputElement>()
const binderOpen = ref(false)
/** The card a note-to-scene dialog is for, with what it proposes. */
const sceneFor = ref<{ id: string; title: string; synopsis: string; chapter: string } | null>(null)
const sceneOpen = computed({
  get: () => !!sceneFor.value,
  set: (o) => {
    if (!o) sceneFor.value = null
  },
})
/** The card Shiro is brainstorming around. */
const thinking = ref<string | null>(null)
/** The card with the focus, kept drawn on large boards. */
const focusId = ref<string | null>(null)

// ---------------------------------------------------------------- what is on the canvas

const nodes = computed(() => cv.canvas.value.nodes)
const items = computed(() => {
  void workspace.version
  void workspace.worldVersion
  const scope = cv.scope.value
  return scope ? canvasItems(cv.canvas.value, scope) : new Map<string, CanvasItem>()
})
const itemOf = (n: CanvasNode): CanvasItem => items.value.get(n.id) ?? { kind: 'text' }

/** Ids of the scenes, notes and entries on the canvas, for the picker. */
const onCanvas = computed(() => {
  const ids = new Set<string>()
  for (const it of items.value.values()) {
    if (it.kind === 'doc') ids.add(it.node.id)
    else if (it.kind === 'entry') ids.add(it.entry.id)
  }
  return ids
})

const imagePaths = (root: 'vault' | 'world') =>
  computed(() =>
    [...items.value.values()].flatMap((it) =>
      it.kind === 'image' && it.root === root ? [it.path] : [],
    ),
  )
const entryPaths = computed(() =>
  [...items.value.values()].flatMap((it) => (it.kind === 'entry' ? it.entry.media : [])),
)
const vaultUrls = useMediaUrls(() => workspace.vault?.fs, imagePaths('vault'))
const worldUrls = useMediaUrls(() => workspace.world?.fs, imagePaths('world'))
const urls = computed(() => ({
  ...Object.fromEntries(Object.entries(vaultUrls.value).map(([k, v]) => [`vault:${k}`, v])),
  ...Object.fromEntries(Object.entries(worldUrls.value).map(([k, v]) => [`world:${k}`, v])),
}))
const entryUrls = useMediaUrls(() => workspace.world?.fs, entryPaths)

/** Where each scene sits in the book: its chapter's number and its place in the chapter. */
const positions = computed(() => {
  void workspace.version
  const v = workspace.vault
  const out = new Map<string, { chapter: number | null; n: number }>()
  if (!v) return out
  // Chapters numbered as Shiro names them (on through the book or in each part); the scenes loose
  // in the book or in a part have no chapter.
  const numbers = v.chapterNumbers()
  const o = v.outline()
  o.loose.forEach((s, i) => out.set(s.id, { chapter: null, n: i + 1 }))
  for (const p of o.parts) p.loose.forEach((s, i) => out.set(s.id, { chapter: null, n: i + 1 }))
  for (const c of o.chapters)
    v.scenes(c).forEach((s, i) => out.set(s.id, { chapter: numbers.get(c) ?? null, n: i + 1 }))
  return out
})
function badgeOf(n: CanvasNode): string | null {
  const it = itemOf(n)
  if (it.kind !== 'doc' || it.node.kind !== 'scene') return null
  const p = positions.value.get(it.node.id)
  if (!p) return null
  return p.chapter === null
    ? t('whiteboard.positionLoose', { n: p.n })
    : t('whiteboard.position', { chapter: p.chapter, n: p.n })
}
/** Scenes of the book that have no card yet. */
const missingScenes = computed(() => {
  void workspace.version
  return (workspace.vault?.scenes() ?? []).filter((s) => !onCanvas.value.has(s.id)).length
})
const suggested = computed(() => nodes.value.filter((n) => n[SUGGESTED]))

function nameOf(n: CanvasNode): string {
  const it = itemOf(n)
  if (it.kind === 'doc') return it.node.title || t('write.untitled')
  if (it.kind === 'entry') return it.entry.name
  if (it.kind === 'image' || it.kind === 'missing' || it.kind === 'markdown')
    return it.path.slice(it.path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
  if (n.type === 'group') return n.label?.trim() || t('whiteboard.untitledGroup')
  if (n.type === 'link') return n.url
  if (n.type === 'text')
    return sceneFromNote(n.text).title.slice(0, 60) || t('whiteboard.emptyNote')
  return ''
}
function labelOf(n: CanvasNode): string {
  const it = itemOf(n)
  const v = 'whiteboard'
  if (it.kind === 'doc' && it.node.kind === 'scene') {
    const synopsis =
      typeof it.node.meta.synopsis === 'string' ? plainLines(it.node.meta.synopsis) : ''
    const p = positions.value.get(it.node.id)
    if (!p) return t(`${v}.sceneCard`, { title: nameOf(n), synopsis })
    return p.chapter === null
      ? t(`${v}.sceneCardLoose`, { title: nameOf(n), n: p.n, synopsis })
      : t(`${v}.sceneCardAt`, { title: nameOf(n), chapter: p.chapter, n: p.n, synopsis })
  }
  if (it.kind === 'markdown') return t(`${v}.markdownCard`, { name: nameOf(n) })
  if (n[SUGGESTED] && n.type === 'text') return t(`${v}.suggestion`, { text: n.text.trim() })
  if (it.kind === 'doc') return t(`${v}.noteCard`, { title: nameOf(n) })
  if (it.kind === 'entry') {
    const key = `world.kind.${it.entry.kind}`
    const kind = t(key) === key ? it.entry.kind : t(key)
    return t(`${v}.entryCard`, { name: it.entry.name, kind })
  }
  if (it.kind === 'image') return t(`${v}.imageCard`, { name: nameOf(n) })
  if (it.kind === 'missing') return t(`${v}.missingCard`, { path: it.path })
  if (n.type === 'group') return t(`${v}.groupCard`, { label: nameOf(n) })
  if (n.type === 'link') return t(`${v}.linkCard`, { url: n.url })
  return t(`${v}.textCard`, { text: n.type === 'text' ? n.text.trim() || t(`${v}.emptyNote`) : '' })
}

// ---------------------------------------------------------------- colours

/** JSON Canvas presets drawn with the label colours; `'3'` (yellow) has none of its own. */
const PRESETS = [
  { value: '1', name: 'vermilion' },
  { value: '2', name: 'ochre' },
  { value: '4', name: 'moss' },
  { value: '5', name: 'indigo' },
  { value: '6', name: 'plum' },
] as const
function colourOf(c: string | undefined): string | undefined {
  if (!c) return undefined
  if (c.startsWith('#')) return c
  const name = c === '3' ? 'ochre' : PRESETS.find((p) => p.value === c)?.name
  return name ? `var(--label-${name})` : undefined
}
function setColour(ids: string[], colour: string) {
  const set = new Set(ids)
  cv.change((c) => {
    for (const n of c.nodes)
      if (set.has(n.id)) {
        if (colour) n.color = colour
        else delete n.color
      }
  })
}

// ---------------------------------------------------------------- geometry

type Gesture =
  | { kind: 'pan'; sx: number; sy: number; px: number; py: number; moved: boolean }
  | { kind: 'move'; sx: number; sy: number; ids: Set<string>; moved: boolean }
  | { kind: 'resize'; id: string; sx: number; sy: number; w: number; h: number }
  | { kind: 'link'; from: string }
  | {
      kind: 'marquee'
      sx: number
      sy: number
      /** What was selected before, kept: Shift adds to the selection. */
      base: string[]
      /** A group the drag started on, picked or dropped by a Shift-click that does not move. */
      group: string | null
      moved: boolean
    }
let gesture: Gesture | null = null
const drag = ref<{ ids: Set<string>; dx: number; dy: number } | null>(null)
const resize = ref<{ id: string; w: number; h: number } | null>(null)
const linkEnd = ref<{ from: string; x: number; y: number } | null>(null)
/** The selection rectangle, in canvas units. */
const marquee = ref<Rect | null>(null)

/** Cards the rectangle touches, and groups it holds whole, so a drag inside a group skips it. */
function inMarquee(m: Rect): string[] {
  return nodes.value
    .filter((n) =>
      n.type === 'group'
        ? n.x >= m.x &&
          n.y >= m.y &&
          n.x + n.width <= m.x + m.width &&
          n.y + n.height <= m.y + m.height
        : n.x < m.x + m.width &&
          n.x + n.width > m.x &&
          n.y < m.y + m.height &&
          n.y + n.height > m.y,
    )
    .map((n) => n.id)
}
function startMarquee(e: PointerEvent, group: string | null) {
  const p = toCanvas(e.clientX, e.clientY)
  gesture = { kind: 'marquee', sx: p.x, sy: p.y, base: [...selected.value], group, moved: false }
  selectedEdge.value = null
  listen()
}

function rectOf(n: CanvasNode): Rect {
  const d = drag.value
  if (d?.ids.has(n.id)) return { x: n.x + d.dx, y: n.y + d.dy, width: n.width, height: n.height }
  const r = resize.value
  if (r?.id === n.id) return { x: n.x, y: n.y, width: r.w, height: r.h }
  return n
}
const rects = computed(() => new Map(nodes.value.map((n) => [n.id, rectOf(n)])))

/** Groups first, biggest at the back, then cards in reading order: also the tab order. */
const ordered = computed(() => {
  const groups = nodes.value
    .filter((n) => n.type === 'group')
    .sort((a, b) => b.width * b.height - a.width * a.height)
  return [...groups, ...readingOrder(nodes.value.filter((n) => n.type !== 'group'))]
})
/** The viewport's size, for drawing only what is near the screen on a large board. */
const size = ref({ w: 0, h: 0 })
let resized: ResizeObserver | null = null
watch(viewport, (el) => {
  resized?.disconnect()
  if (!el || typeof ResizeObserver === 'undefined') return
  resized = new ResizeObserver(() => (size.value = { w: el.clientWidth, h: el.clientHeight }))
  resized.observe(el)
})
onBeforeUnmount(() => resized?.disconnect())
/** What is on screen, and half a screen around it, in canvas units. */
const view = computed<Rect>(() => {
  const w = size.value.w / zoom.value
  const h = size.value.h / zoom.value
  return {
    x: -pan.value.x / zoom.value - w / 2,
    y: -pan.value.y / zoom.value - h / 2,
    width: w * 2,
    height: h * 2,
  }
})
const culling = computed(() => nodes.value.length >= CULL_AT && size.value.w > 0)
/** The cards drawn: all of them, or on a large board those near the screen and those in use. */
const shown = computed(() => {
  if (!culling.value) return ordered.value
  const v = view.value
  const keep = new Set([
    ...selected.value,
    ...(drag.value?.ids ?? []),
    focusId.value,
    editing.value,
    menuFor.value,
    connectFrom.value,
  ])
  return ordered.value.filter((n) => {
    if (keep.has(n.id)) return true
    const r = rects.value.get(n.id)!
    return (
      r.x < v.x + v.width && r.x + r.width > v.x && r.y < v.y + v.height && r.y + r.height > v.y
    )
  })
})
const shownIds = computed(() => new Set(shown.value.map((n) => n.id)))

function toCanvas(clientX: number, clientY: number) {
  const r = viewport.value!.getBoundingClientRect()
  return {
    x: (clientX - r.left - pan.value.x) / zoom.value,
    y: (clientY - r.top - pan.value.y) / zoom.value,
  }
}
const snap = (v: number) => Math.round(v / SNAP) * SNAP

const NORMAL: Record<CanvasSide, [number, number]> = {
  top: [0, -1],
  bottom: [0, 1],
  left: [-1, 0],
  right: [1, 0],
}
function arrowHead(tip: { x: number; y: number }, side: CanvasSide) {
  const [nx, ny] = NORMAL[side]
  const bx = tip.x + nx * 11
  const by = tip.y + ny * 11
  return `${tip.x},${tip.y} ${bx - ny * 5},${by + nx * 5} ${bx + ny * 5},${by - nx * 5}`
}
function curve(
  p: { x: number; y: number },
  ps: CanvasSide,
  q: { x: number; y: number },
  qs: CanvasSide,
) {
  const d = Math.max(40, Math.hypot(q.x - p.x, q.y - p.y) / 3)
  const c1 = { x: p.x + NORMAL[ps][0] * d, y: p.y + NORMAL[ps][1] * d }
  const c2 = { x: q.x + NORMAL[qs][0] * d, y: q.y + NORMAL[qs][1] * d }
  return {
    d: `M${p.x},${p.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${q.x},${q.y}`,
    mid: { x: (p.x + 3 * c1.x + 3 * c2.x + q.x) / 8, y: (p.y + 3 * c1.y + 3 * c2.y + q.y) / 8 },
  }
}

interface ShownEdge {
  edge: CanvasEdge
  d: string
  mid: { x: number; y: number }
  heads: string[]
  colour?: string
  name: string
}
const edges = computed<ShownEdge[]>(() => {
  const byId = new Map(nodes.value.map((n) => [n.id, n]))
  return cv.canvas.value.edges.flatMap((e) => {
    if (culling.value && !shownIds.value.has(e.fromNode) && !shownIds.value.has(e.toNode)) return []
    const a = rects.value.get(e.fromNode)
    const b = rects.value.get(e.toNode)
    if (!a || !b) return []
    const fs = facingSide(a, b)
    const ts = facingSide(b, a)
    const p = sidePoint(a, fs)
    const q = sidePoint(b, ts)
    const { d, mid } = curve(p, fs, q, ts)
    const heads: string[] = []
    if (e.toEnd !== 'none') heads.push(arrowHead(q, ts))
    if (e.fromEnd === 'arrow') heads.push(arrowHead(p, fs))
    const from = nameOf(byId.get(e.fromNode)!)
    const to = nameOf(byId.get(e.toNode)!)
    const name = e.label
      ? t('whiteboard.edgeLabelled', { from, to, label: e.label })
      : t('whiteboard.edge', { from, to })
    return [{ edge: e, d, mid, heads, colour: colourOf(e.color), name }]
  })
})
const linkPreview = computed(() => {
  const l = linkEnd.value
  const a = l && rects.value.get(l.from)
  if (!l || !a) return null
  const end = { x: l.x, y: l.y, width: 0, height: 0 }
  const fs = facingSide(a, end)
  const p = sidePoint(a, fs)
  const ts = facingSide(end, a)
  return curve(p, fs, l, ts).d
})

// ---------------------------------------------------------------- view

const transform = computed(
  () => `translate(${pan.value.x}px, ${pan.value.y}px) scale(${zoom.value})`,
)
function zoomAt(next: number, cx?: number, cy?: number) {
  const el = viewport.value
  if (!el) return
  const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next))
  const r = el.getBoundingClientRect()
  const x = cx ?? r.width / 2
  const y = cy ?? r.height / 2
  pan.value = {
    x: x - ((x - pan.value.x) * z) / zoom.value,
    y: y - ((y - pan.value.y) * z) / zoom.value,
  }
  zoom.value = z
}
function fit() {
  const el = viewport.value
  const b = canvasBounds(nodes.value)
  if (!el) return
  if (!b) {
    zoom.value = 1
    pan.value = { x: 40, y: 60 }
    return
  }
  const pad = 60
  const z = Math.min(
    1,
    (el.clientWidth - pad * 2) / b.width,
    (el.clientHeight - pad * 2) / b.height,
  )
  zoom.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))
  pan.value = {
    x: (el.clientWidth - b.width * zoom.value) / 2 - b.x * zoom.value,
    y: (el.clientHeight - b.height * zoom.value) / 2 - b.y * zoom.value,
  }
}
/** Where the writer left each whiteboard: pan and zoom, kept on this device. */
const VIEW_KEY = 'shiro.whiteboard.view'
const viewId = () => (workspace.currentId ? `${workspace.currentId}:${props.entry.id}` : null)
function savedViews(): Record<string, { x: number; y: number; z: number }> {
  try {
    return JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Record<
      string,
      { x: number; y: number; z: number }
    >
  } catch {
    return {}
  }
}
watch(
  () => cv.loaded.value,
  (l) => {
    if (!l) return
    const id = viewId()
    const saved = id ? savedViews()[id] : undefined
    if (saved && nodes.value.length) {
      pan.value = { x: saved.x, y: saved.y }
      zoom.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, saved.z))
    } else void nextTick(fit)
  },
  { immediate: true },
)
let viewTimer: ReturnType<typeof setTimeout> | null = null
watch([pan, zoom], () => {
  if (viewTimer) clearTimeout(viewTimer)
  viewTimer = setTimeout(() => {
    const id = viewId()
    if (!id || !cv.loaded.value) return
    try {
      const all = savedViews()
      all[id] = { x: Math.round(pan.value.x), y: Math.round(pan.value.y), z: zoom.value }
      localStorage.setItem(VIEW_KEY, JSON.stringify(all))
    } catch {
      // Private windows may refuse storage; the whiteboard then opens fitted to the screen.
    }
  }, 300)
})

// ---------------------------------------------------------------- two fingers

/** Fingers on the canvas; with two, they zoom and pan, and whatever one finger began stops. */
const touches = new Map<number, { x: number; y: number }>()
let pinch: { d: number; z: number; mx: number; my: number; px: number; py: number } | null = null
function onTouchDown(e: PointerEvent) {
  if (e.pointerType !== 'touch') return
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (touches.size === 1) {
    window.addEventListener('pointermove', onTouchMove)
    window.addEventListener('pointerup', onTouchUp)
    window.addEventListener('pointercancel', onTouchUp)
  }
  if (touches.size !== 2) return
  // A second finger: drop the drag, resize or selection the first one started.
  gesture = null
  unlisten()
  drag.value = null
  resize.value = null
  linkEnd.value = null
  marquee.value = null
  const [a, b] = [...touches.values()] as [{ x: number; y: number }, { x: number; y: number }]
  const r = viewport.value!.getBoundingClientRect()
  pinch = {
    d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    z: zoom.value,
    mx: (a.x + b.x) / 2 - r.left,
    my: (a.y + b.y) / 2 - r.top,
    px: pan.value.x,
    py: pan.value.y,
  }
}
function onTouchMove(e: PointerEvent) {
  if (!touches.has(e.pointerId)) return
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (!pinch || touches.size < 2) return
  const [a, b] = [...touches.values()] as [{ x: number; y: number }, { x: number; y: number }]
  const r = viewport.value!.getBoundingClientRect()
  const z = Math.min(
    ZOOM_MAX,
    Math.max(ZOOM_MIN, (pinch.z * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d),
  )
  const mx = (a.x + b.x) / 2 - r.left
  const my = (a.y + b.y) / 2 - r.top
  // The canvas point under the fingers' first midpoint follows the midpoint.
  pan.value = {
    x: mx - ((pinch.mx - pinch.px) * z) / pinch.z,
    y: my - ((pinch.my - pinch.py) * z) / pinch.z,
  }
  zoom.value = z
}
function onTouchUp(e: PointerEvent) {
  touches.delete(e.pointerId)
  if (touches.size < 2) pinch = null
  if (touches.size) return
  window.removeEventListener('pointermove', onTouchMove)
  window.removeEventListener('pointerup', onTouchUp)
  window.removeEventListener('pointercancel', onTouchUp)
}
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onTouchMove)
  window.removeEventListener('pointerup', onTouchUp)
  window.removeEventListener('pointercancel', onTouchUp)
})
/** Focusing a card scrolls the viewport to show it; that scroll becomes a pan instead. */
function onScroll() {
  const el = viewport.value
  if (!el || (!el.scrollLeft && !el.scrollTop)) return
  pan.value = { x: pan.value.x - el.scrollLeft, y: pan.value.y - el.scrollTop }
  el.scrollLeft = 0
  el.scrollTop = 0
}
function onWheel(e: WheelEvent) {
  e.preventDefault()
  if (e.ctrlKey || e.metaKey) {
    const r = viewport.value!.getBoundingClientRect()
    zoomAt(zoom.value * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
  } else pan.value = { x: pan.value.x - e.deltaX, y: pan.value.y - e.deltaY }
}
/** The middle of what is on screen, in canvas units. */
function centre() {
  const el = viewport.value
  if (!el) return { x: 0, y: 0 }
  return {
    x: (el.clientWidth / 2 - pan.value.x) / zoom.value,
    y: (el.clientHeight / 2 - pan.value.y) / zoom.value,
  }
}
/**
 * Rects for `count` new cards in rows of four, as near the middle of the screen as they fit
 * without covering a card already there.
 */
function slots(count: number, size = CARD) {
  const c = centre()
  const perRow = Math.min(4, count)
  const rows = Math.ceil(count / 4)
  const block = {
    width: perRow * (size.width + GAP) - GAP,
    height: rows * (size.height + GAP) - GAP,
  }
  // Cards, and the strip above each group where its name is written.
  const cards: Rect[] = nodes.value.map((n) =>
    n.type === 'group' ? { x: n.x, y: n.y - 30, width: n.width, height: 30 } : n,
  )
  const free = (x: number, y: number) =>
    cards.every(
      (n) =>
        x + block.width + GAP / 2 <= n.x ||
        n.x + n.width + GAP / 2 <= x ||
        y + block.height + GAP / 2 <= n.y ||
        n.y + n.height + GAP / 2 <= y,
    )
  const x0 = snap(c.x - block.width / 2)
  const y0 = snap(c.y - block.height / 2)
  let at = { x: x0, y: y0 }
  // Rings of candidate places around the middle, nearest first.
  search: for (let r = 0; r <= 12; r++)
    for (let i = -r; i <= r; i++)
      for (const j of r ? [-r, r] : [0])
        for (const [dx, dy] of [
          [i, j],
          [j, i],
        ] as const) {
          const x = x0 + dx * (size.width + GAP)
          const y = y0 + dy * (size.height + GAP)
          if (free(x, y)) {
            at = { x, y }
            break search
          }
        }
  return Array.from({ length: count }, (_, i) => ({
    x: at.x + (i % 4) * (size.width + GAP),
    y: at.y + Math.floor(i / 4) * (size.height + GAP),
    ...size,
  }))
}

// ---------------------------------------------------------------- pointer

function listen() {
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}
function unlisten() {
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onUp)
  window.removeEventListener('pointercancel', onUp)
}
onBeforeUnmount(unlisten)

function onBackgroundDown(e: PointerEvent) {
  if (e.button !== 0 && e.button !== 1) return
  const target = e.target as HTMLElement
  if (e.button === 0 && target.closest('[data-node], [data-edge], .toolbar, .edge-input')) return
  if (editing.value) finishEdit()
  // So that Ctrl or Cmd and V pastes here.
  viewport.value?.focus({ preventScroll: true })
  if (e.button === 0 && e.shiftKey && !connectFrom.value) {
    startMarquee(e, null)
    return
  }
  gesture = {
    kind: 'pan',
    sx: e.clientX,
    sy: e.clientY,
    px: pan.value.x,
    py: pan.value.y,
    moved: false,
  }
  listen()
}

let pointerOnNode = false
function onNodeDown(e: PointerEvent, n: CanvasNode) {
  if (e.button !== 0) return
  const target = e.target as HTMLElement
  if (target.closest('.card-menu, .resize, .link-dot, textarea, input, a')) return
  e.stopPropagation()
  if (connectFrom.value) {
    finishConnect(n.id)
    return
  }
  pointerOnNode = true
  if (!edit.value) {
    selected.value = [n.id]
    return
  }
  selectedEdge.value = null
  if (n.type === 'group' && e.shiftKey && target === e.currentTarget) {
    startMarquee(e, n.id)
    return
  }
  if (e.shiftKey || e.metaKey || e.ctrlKey)
    selected.value = selected.value.includes(n.id)
      ? selected.value.filter((x) => x !== n.id)
      : [...selected.value, n.id]
  else if (!selected.value.includes(n.id)) selected.value = [n.id]
  if (!selected.value.includes(n.id)) return
  gesture = {
    kind: 'move',
    sx: e.clientX,
    sy: e.clientY,
    ids: withContents(selected.value),
    moved: false,
  }
  listen()
}
/** The cards to move with these: a group carries what sits inside it. */
function withContents(ids: string[]): Set<string> {
  const out = new Set(ids)
  for (const id of ids) {
    const g = nodes.value.find((n) => n.id === id)
    if (g?.type !== 'group') continue
    for (const n of nodes.value) {
      const cx = n.x + n.width / 2
      const cy = n.y + n.height / 2
      if (cx >= g.x && cx <= g.x + g.width && cy >= g.y && cy <= g.y + g.height) out.add(n.id)
    }
  }
  return out
}
function onResizeDown(e: PointerEvent, n: CanvasNode) {
  if (e.button !== 0 || !edit.value) return
  e.stopPropagation()
  gesture = { kind: 'resize', id: n.id, sx: e.clientX, sy: e.clientY, w: n.width, h: n.height }
  listen()
}
function onLinkDown(e: PointerEvent, n: CanvasNode) {
  if (e.button !== 0 || !edit.value) return
  e.stopPropagation()
  gesture = { kind: 'link', from: n.id }
  linkEnd.value = { from: n.id, ...toCanvas(e.clientX, e.clientY) }
  listen()
}

function onMove(e: PointerEvent) {
  const g = gesture
  if (!g) return
  if (g.kind === 'pan') {
    if (Math.abs(e.clientX - g.sx) + Math.abs(e.clientY - g.sy) > 3) g.moved = true
    pan.value = { x: g.px + e.clientX - g.sx, y: g.py + e.clientY - g.sy }
  } else if (g.kind === 'move') {
    const dx = (e.clientX - g.sx) / zoom.value
    const dy = (e.clientY - g.sy) / zoom.value
    if (!g.moved && Math.abs(dx) + Math.abs(dy) < 4 / zoom.value) return
    g.moved = true
    drag.value = { ids: g.ids, dx: snap(dx), dy: snap(dy) }
  } else if (g.kind === 'resize') {
    resize.value = {
      id: g.id,
      w: Math.max(80, snap(g.w + (e.clientX - g.sx) / zoom.value)),
      h: Math.max(40, snap(g.h + (e.clientY - g.sy) / zoom.value)),
    }
  } else if (g.kind === 'marquee') {
    const p = toCanvas(e.clientX, e.clientY)
    if (!g.moved && Math.abs(p.x - g.sx) + Math.abs(p.y - g.sy) < 4 / zoom.value) return
    g.moved = true
    const m = {
      x: Math.min(g.sx, p.x),
      y: Math.min(g.sy, p.y),
      width: Math.abs(p.x - g.sx),
      height: Math.abs(p.y - g.sy),
    }
    marquee.value = m
    selected.value = [...new Set([...g.base, ...inMarquee(m)])]
  } else if (linkEnd.value) {
    linkEnd.value = { from: g.from, ...toCanvas(e.clientX, e.clientY) }
  }
}

function onUp(e: PointerEvent) {
  const g = gesture
  gesture = null
  pointerOnNode = false
  unlisten()
  if (!g) return
  if (g.kind === 'marquee') {
    marquee.value = null
    if (g.moved) {
      const n = selected.value.length
      announce.value = t('whiteboard.selected', { n }, n)
    } else if (g.group)
      selected.value = g.base.includes(g.group)
        ? g.base.filter((x) => x !== g.group)
        : [...g.base, g.group]
  } else if (g.kind === 'pan') {
    if (!g.moved && !e.shiftKey) {
      selected.value = []
      selectedEdge.value = null
      if (connectFrom.value) cancelConnect()
    }
  } else if (g.kind === 'move') {
    const d = drag.value
    drag.value = null
    if (d && (d.dx || d.dy))
      cv.change((c) => {
        for (const n of c.nodes)
          if (d.ids.has(n.id)) {
            n.x += d.dx
            n.y += d.dy
          }
      })
  } else if (g.kind === 'resize') {
    const r = resize.value
    resize.value = null
    if (r) cv.update(r.id, { width: r.w, height: r.h })
  } else if (g.kind === 'link') {
    const end = linkEnd.value
    linkEnd.value = null
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-node]')
    const to = el?.dataset.node
    if (to && to !== g.from) {
      cv.connect(g.from, to)
      announceArrow(g.from, to)
    } else if (!to && end) {
      // Dropped on the empty canvas: a new note at the end of the arrow.
      const id = newNote({ x: snap(end.x), y: snap(end.y - CARD.height / 2) }, false)
      cv.connect(g.from, id)
      startEdit(id)
    }
  }
}

function onBackgroundDblClick(e: MouseEvent) {
  if (!edit.value) return
  if ((e.target as HTMLElement).closest('[data-node], [data-edge], .toolbar, .edge-input')) return
  const p = toCanvas(e.clientX, e.clientY)
  newNote({ x: snap(p.x - CARD.width / 2), y: snap(p.y - 60) })
}

// ---------------------------------------------------------------- keyboard

const nodeEls = new Map<string, HTMLElement>()
function setNodeEl(id: string, el: unknown) {
  if (el instanceof HTMLElement) nodeEls.set(id, el)
  else nodeEls.delete(id)
}
function focusNode(id: string) {
  void nextTick(() => nodeEls.get(id)?.focus())
}
function onNodeFocus(n: CanvasNode) {
  focusId.value = n.id
  if (!pointerOnNode && !selected.value.includes(n.id)) selected.value = [n.id]
}

/**
 * The nearest card from `from` in a direction: among cards whose centre lies that way, the one
 * closest along it, cards off to the side counting as further.
 */
function nearest(from: CanvasNode, dx: number, dy: number): CanvasNode | null {
  const cx = from.x + from.width / 2
  const cy = from.y + from.height / 2
  let best: { n: CanvasNode; score: number } | null = null
  for (const n of nodes.value) {
    if (n.id === from.id || n.type === 'group') continue
    const ox = n.x + n.width / 2 - cx
    const oy = n.y + n.height / 2 - cy
    const along = ox * dx + oy * dy
    if (along <= 0) continue
    const side = Math.abs(ox * dy - oy * dx)
    const score = along + side * 2
    if (!best || score < best.score) best = { n, score }
  }
  return best?.n ?? null
}
/** Pans, and zooms out if it must, so that all of `r` is on screen. */
function reveal(r: Rect) {
  const el = viewport.value
  if (!el) return
  const pad = 40
  const left = r.x * zoom.value + pan.value.x
  const top = r.y * zoom.value + pan.value.y
  if (
    left >= pad &&
    top >= pad &&
    left + r.width * zoom.value <= el.clientWidth - pad &&
    top + r.height * zoom.value <= el.clientHeight - pad
  )
    return
  zoom.value = Math.max(
    ZOOM_MIN,
    Math.min(
      zoom.value,
      (el.clientWidth - pad * 2) / r.width,
      (el.clientHeight - pad * 2) / r.height,
    ),
  )
  pan.value = {
    x: el.clientWidth / 2 - (r.x + r.width / 2) * zoom.value,
    y: el.clientHeight / 2 - (r.y + r.height / 2) * zoom.value,
  }
}
/** Pans so the card is on screen, then focuses it. */
function goTo(n: CanvasNode) {
  const el = viewport.value
  if (el) {
    const left = n.x * zoom.value + pan.value.x
    const top = n.y * zoom.value + pan.value.y
    const right = left + n.width * zoom.value
    const bottom = top + n.height * zoom.value
    if (left < 0 || top < 0 || right > el.clientWidth || bottom > el.clientHeight)
      pan.value = {
        x: el.clientWidth / 2 - (n.x + n.width / 2) * zoom.value,
        y: el.clientHeight / 2 - (n.y + n.height / 2) * zoom.value,
      }
  }
  focusId.value = n.id
  selected.value = [n.id]
  focusNode(n.id)
}

function onNodeKey(e: KeyboardEvent, n: CanvasNode) {
  if (e.target !== e.currentTarget) return
  const key = e.key
  const step = e.shiftKey ? SNAP * 5 : SNAP
  const ids = selected.value.includes(n.id) ? selected.value : [n.id]
  const by = (dx: number, dy: number) => {
    const all = withContents(ids)
    cv.change((c) => {
      for (const m of c.nodes)
        if (all.has(m.id)) {
          m.x += dx
          m.y += dy
        }
    })
    // Cards are laid out in reading order, so a move can reorder them and lose the focus.
    focusNode(n.id)
  }
  const DIRS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }
  if (e.altKey && DIRS[key]) {
    const next = nearest(n, ...DIRS[key]!)
    if (next) goTo(next)
  } else if (!edit.value && DIRS[key]) return
  else if (key === 'ArrowLeft') by(-step, 0)
  else if (key === 'ArrowRight') by(step, 0)
  else if (key === 'ArrowUp') by(0, -step)
  else if (key === 'ArrowDown') by(0, step)
  else if (key === 'Enter') {
    if (connectFrom.value) finishConnect(n.id)
    else openNode(n)
  } else if (key === 'F2' && edit.value) startEdit(n.id)
  else if ((key === 'Delete' || key === 'Backspace') && edit.value) removeNodes(ids)
  else if (key === 'Escape') {
    if (connectFrom.value) cancelConnect()
    else selected.value = []
  } else if (key === 'ContextMenu' || (key === 'F10' && e.shiftKey)) menuFor.value = n.id
  else return
  e.preventDefault()
}

function onEdgeKey(e: KeyboardEvent, edge: CanvasEdge) {
  if (!edit.value) return
  if (e.key === 'Delete' || e.key === 'Backspace') {
    cv.remove([edge.id])
    selectedEdge.value = null
  } else if (e.key === 'Enter' || e.key === 'F2') startEdgeEdit(edge)
  else if (e.key === 'Escape') selectedEdge.value = null
  else return
  e.preventDefault()
}

function onKey(e: KeyboardEvent) {
  const typing = (e.target as HTMLElement).closest('textarea, input, [contenteditable="true"]')
  if (typing) return
  const mod = platform.mac ? e.metaKey : e.ctrlKey
  const changes = ['z', 'y', 'x', 'd'].includes(e.key.toLowerCase())
  if (mod && changes && !edit.value) return
  if (mod && e.key.toLowerCase() === 'z') {
    if (e.shiftKey) cv.redo()
    else cv.undo()
  } else if (mod && e.key.toLowerCase() === 'y') cv.redo()
  else if (mod && e.key.toLowerCase() === 'a') selected.value = nodes.value.map((n) => n.id)
  else if (mod && e.key.toLowerCase() === 'c' && selected.value.length) copySelection()
  else if (mod && e.key.toLowerCase() === 'x' && selected.value.length) {
    copySelection()
    removeNodes([...selected.value])
  } else if (mod && e.key.toLowerCase() === 'd' && selected.value.length) duplicate()
  else if (!mod && (e.key === '+' || e.key === '=')) zoomAt(zoom.value * 1.2)
  else if (!mod && e.key === '-') zoomAt(zoom.value / 1.2)
  else if (!mod && e.key === '0') fit()
  else if (e.key === 'Escape' && connectFrom.value) cancelConnect()
  else if (e.key === 'Escape' && (selected.value.length || selectedEdge.value)) {
    selected.value = []
    selectedEdge.value = null
  } else return
  e.preventDefault()
}

// ---------------------------------------------------------------- arrows

function startConnect(id: string) {
  connectFrom.value = id
  announce.value = t('whiteboard.arrowPick')
}
function finishConnect(to: string) {
  const from = connectFrom.value
  connectFrom.value = null
  if (!from || from === to) {
    announce.value = t('whiteboard.arrowCancelled')
    return
  }
  cv.connect(from, to)
  announceArrow(from, to)
}
function cancelConnect() {
  const from = connectFrom.value
  connectFrom.value = null
  announce.value = t('whiteboard.arrowCancelled')
  if (from) focusNode(from)
}
function announceArrow(from: string, to: string) {
  const a = nodes.value.find((n) => n.id === from)
  const b = nodes.value.find((n) => n.id === to)
  if (a && b) announce.value = t('whiteboard.arrowMade', { from: nameOf(a), to: nameOf(b) })
}

function startEdgeEdit(edge: CanvasEdge) {
  if (!edit.value) return
  edgeEditing.value = edge.id
  edgeDraft.value = edge.label ?? ''
  void nextTick(() => document.getElementById('canvas-edge-input')?.focus())
}
function finishEdgeEdit(keep = true) {
  const id = edgeEditing.value
  edgeEditing.value = null
  if (!id) return
  if (keep) cv.updateEdge(id, { label: edgeDraft.value.trim() })
  void nextTick(() => document.querySelector<HTMLElement>(`[data-edge="${id}"]`)?.focus())
}
const editingEdge = computed(() => edges.value.find((e) => e.edge.id === edgeEditing.value))

// ---------------------------------------------------------------- cards

function newNote(at?: { x: number; y: number }, edit = true): string {
  const id = canvasNodeId()
  const place = at ?? slots(1, { width: CARD.width, height: 120 })[0]!
  cv.add({ id, type: 'text', text: '', x: place.x, y: place.y, width: CARD.width, height: 120 })
  selected.value = [id]
  if (edit) startEdit(id)
  return id
}
function newGroup() {
  const id = canvasNodeId()
  const chosen = nodes.value.filter((n) => selected.value.includes(n.id))
  const b = canvasBounds(chosen)
  const place = b
    ? { x: b.x - 30, y: b.y - 30, width: b.width + 60, height: b.height + 60 }
    : { ...slots(1, { width: 600, height: 400 })[0]! }
  cv.add({ id, type: 'group', label: t('whiteboard.untitledGroup'), ...place })
  selected.value = [id]
  startEdit(id)
}

function startEdit(id: string) {
  if (!edit.value) return
  const n = nodes.value.find((x) => x.id === id)
  if (!n || (n.type !== 'text' && n.type !== 'group')) return
  editing.value = id
  draft.value = n.type === 'text' ? n.text : (n.label ?? '')
  void nextTick(() =>
    n.type === 'text'
      ? noteField.value[0]?.focus()
      : document.getElementById('canvas-edit')?.focus(),
  )
}
function finishEdit(focus = false) {
  const id = editing.value
  editing.value = null
  const n = nodes.value.find((x) => x.id === id)
  if (!n) return
  if (n.type === 'text' && n.text !== draft.value) cv.update(n.id, { text: draft.value })
  if (n.type === 'group' && (n.label ?? '') !== draft.value.trim())
    cv.update(n.id, { label: draft.value.trim() })
  if (focus) focusNode(n.id)
}
function onEditKey(e: KeyboardEvent) {
  if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
    e.preventDefault()
    finishEdit(true)
  } else if (
    e.key === 'Enter' &&
    editing.value &&
    nodes.value.find((n) => n.id === editing.value)?.type === 'group'
  ) {
    e.preventDefault()
    finishEdit(true)
  }
}

function openNode(n: CanvasNode) {
  const it = itemOf(n)
  if (it.kind === 'doc') emit('open', it.node.id)
  else if (it.kind === 'entry') {
    const lens = workspace.world?.root === 'Research' ? 'research' : 'world'
    void router.push({
      name: 'lens',
      params: { projectId: workspace.currentId, lens },
      query: { entry: it.entry.id },
    })
  } else if (n.type === 'text' || n.type === 'group') startEdit(n.id)
  else if (n.type === 'link') window.open(n.url, '_blank', 'noopener')
}
function sceneIdOf(n: CanvasNode): string | null {
  const it = itemOf(n)
  return it.kind === 'doc' && it.node.kind === 'scene' ? it.node.id : null
}
/** The tab a scene, a note or an entry on the canvas opens in, for Open in new tab. */
const desk = useDeskTabs()
function tabOf(n: CanvasNode): string | null {
  const it = itemOf(n)
  if (it.kind === 'doc') return tabKey({ kind: 'doc', id: it.node.id })
  if (it.kind === 'entry') return tabKey({ kind: 'entry', id: it.entry.id })
  return null
}
const canOpen = (n: CanvasNode) => {
  const k = itemOf(n).kind
  return k === 'doc' || k === 'entry' || n.type === 'link'
}

function removeNodes(ids: string[]) {
  if (!ids.length) return
  const next = ordered.value.find((n) => !ids.includes(n.id))
  cv.remove(ids)
  selected.value = []
  announce.value = t('whiteboard.removed', { n: ids.length }, ids.length)
  if (next) focusNode(next.id)
}

function addDocs(ids: string[]) {
  const v = workspace.vault
  if (!v) return
  const docs = ids.flatMap((id) => {
    const n = v.node(id)
    return n ? [n] : []
  })
  const places = slots(docs.length)
  const scope = cv.scope.value!
  const made = docs.map((d, i) => docCard(scope, d, places[i]!))
  cv.add(...made)
  selected.value = made.map((m) => m.id)
  announce.value = t('whiteboard.added', { n: made.length }, made.length)
}
function addEntries(ids: string[]) {
  const w = workspace.world
  if (!w) return
  const entries = ids.flatMap((id) => {
    const e = w.get(id)
    return e ? [e] : []
  })
  const places = slots(entries.length, { width: CARD.width, height: 120 })
  const scope = cv.scope.value!
  const made = entries.map((e, i) => entryCard(scope, e, places[i]!))
  cv.add(...made)
  selected.value = made.map((m) => m.id)
  announce.value = t('whiteboard.added', { n: made.length }, made.length)
}
function onPicked(ids: string[]) {
  if (picker.value === 'entries') addEntries(ids)
  else addDocs(ids)
}

/** Every scene not on the canvas yet, a group per chapter, to the right of what is there. */
function layOutEveryScene() {
  const v = workspace.vault
  if (!v) return
  const b = canvasBounds(nodes.value)
  let x = b ? snap(b.x + b.width + 120) : 0
  const y0 = b ? b.y : 0
  const pad = 30
  const made: CanvasNode[] = []
  // A column per chapter (Vault.sceneGroups); the book's loose scenes in one with no title.
  const columns = v.sceneGroups().map((g) => ({
    title: g.folder.id === v.manuscript.id ? null : g.title,
    scenes: g.scenes,
  }))
  for (const col of columns) {
    const scenes = col.scenes.filter((s) => !onCanvas.value.has(s.id))
    if (!scenes.length) continue
    const inner = scenes.map((s, i) =>
      docCard(cv.scope.value!, s, { x: x + pad, y: y0 + pad + i * (CARD.height + 20), ...CARD }),
    )
    if (col.title)
      made.push({
        id: canvasNodeId(),
        type: 'group',
        label: col.title,
        x,
        y: y0,
        width: CARD.width + pad * 2,
        height: pad * 2 + scenes.length * (CARD.height + 20) - 20,
      })
    made.push(...inner)
    x += CARD.width + pad * 2 + GAP
  }
  if (!made.length) return
  cv.add(...made)
  announce.value = t('whiteboard.added', { n: made.length }, made.length)
  void nextTick(fit)
}

// ---------------------------------------------------------------- images

async function addImages(files: File[], at?: { x: number; y: number }) {
  const w = workspace.world
  const images = files.filter((f) => f.type.startsWith('image/'))
  if (!w || !images.length) return
  const made: CanvasNode[] = []
  const places = slots(images.length, { width: 260, height: 180 })
  for (const [i, f] of images.entries()) {
    // Beside the whiteboards, in their folder's assets (the World leaves them out of its outline).
    const name = f.name.includes('.') ? f.name : `${f.name || 'image'}.png`
    const path = await w.addFile(props.entry.folder || 'Whiteboards', name, await fileBytes(f))
    const dims = await naturalSize(f)
    const width = 260
    const height = dims ? snap(Math.max(60, Math.min(600, (width * dims.h) / dims.w))) : 180
    const p = at ? { x: snap(at.x + i * 30), y: snap(at.y + i * 30) } : places[i]!
    made.push({
      id: canvasNodeId(),
      type: 'file',
      file: cv.scope.value ? worldPath(cv.scope.value, path) : path,
      x: p.x,
      y: p.y,
      width,
      height,
    })
  }
  cv.add(...made)
  announce.value = t('whiteboard.added', { n: made.length }, made.length)
}
async function naturalSize(f: File): Promise<{ w: number; h: number } | null> {
  const url = URL.createObjectURL(f)
  try {
    return await new Promise((resolve) => {
      const img = new Image()
      img.onload = () =>
        resolve(img.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : null)
      img.onerror = () => resolve(null)
      img.src = url
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}
function onImagePicked(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  void addImages(files)
}
// Only images become cards; other files are turned away while still in the air (pick 4A).
const dropRefused = computed(() =>
  fileDrag.active && !dragTakes(takesImage) ? t('dropSpot.imagesOnly') : null,
)
function onDragOver(e: DragEvent) {
  if (!edit.value) return
  const types = e.dataTransfer?.types ?? []
  if ((types.includes('Files') && !dropRefused.value) || types.includes(DOC_DRAG)) {
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  }
}
function onDrop(e: DragEvent) {
  if (!edit.value) return
  if (onDropBook(e)) {
    e.preventDefault()
    return
  }
  const files = droppedFiles(e.dataTransfer)
  if (!files.length) return
  e.preventDefault()
  void addImages(files, toCanvas(e.clientX, e.clientY))
}

// ---------------------------------------------------------------- commit

async function commit(plan: CommitPlan) {
  const v = workspace.vault
  if (!v) return
  const copy = parseCanvas(serializeCanvas(cv.canvas.value))
  await applyCanvasOrder(cv.scope.value!, plan, copy)
  cv.change((c) => {
    c.nodes = copy.nodes
  })
  await cv.flush()
  workspace.touch()
  announce.value = t('whiteboard.commitView.done', { n: plan.moved.length }, plan.moved.length)
}
// ---------------------------------------------------------------- copy and paste

/** What was copied last, for when the system clipboard cannot be written or read. */
let clipboard = ''
/** The picked cards and the arrows between them, as JSON Canvas, which Obsidian pastes too. */
function selectionCanvas(): JsonCanvas {
  const ids = withContents(selected.value)
  return {
    nodes: nodes.value.filter((n) => ids.has(n.id)),
    edges: cv.canvas.value.edges.filter((e) => ids.has(e.fromNode) && ids.has(e.toNode)),
  }
}
function copySelection() {
  const c = selectionCanvas()
  clipboard = serializeCanvas(c)
  void navigator.clipboard?.writeText(clipboard).catch(() => undefined)
  announce.value = t('whiteboard.copied', { n: c.nodes.length }, c.nodes.length)
}
/** Places copies of the cards with new ids, their top-left corner at `at`. */
function pasteCanvas(c: JsonCanvas, at: { x: number; y: number }) {
  const b = canvasBounds(c.nodes)
  if (!b) return
  const ids = new Map(c.nodes.map((n) => [n.id, canvasNodeId()]))
  const nodesIn = c.nodes.map((n) => ({
    ...n,
    id: ids.get(n.id)!,
    x: snap(at.x + n.x - b.x),
    y: snap(at.y + n.y - b.y),
  }))
  const edgesIn = c.edges.map((e) => ({
    ...e,
    id: canvasNodeId(),
    fromNode: ids.get(e.fromNode)!,
    toNode: ids.get(e.toNode)!,
  }))
  cv.change((x) => {
    x.nodes.push(...nodesIn)
    x.edges.push(...edgesIn)
  })
  selected.value = nodesIn.map((n) => n.id)
  announce.value = t('whiteboard.pasted', { n: nodesIn.length }, nodesIn.length)
}
function duplicate() {
  const c = selectionCanvas()
  const b = canvasBounds(c.nodes)
  if (b) pasteCanvas(c, { x: b.x + 30, y: b.y + 30 })
}
/** Where the pointer last was over the canvas, for pasting there. */
let pointerAt: { x: number; y: number } | null = null
function onPointerMove(e: PointerEvent) {
  pointerAt = toCanvas(e.clientX, e.clientY)
}
function onPaste(e: ClipboardEvent) {
  if ((e.target as HTMLElement).closest('textarea, input, [contenteditable="true"]') || !edit.value)
    return
  const files = [...(e.clipboardData?.files ?? [])]
  if (files.length) {
    e.preventDefault()
    void addImages(files, pointerAt ?? undefined)
    return
  }
  const text = e.clipboardData?.getData('text/plain') || clipboard
  if (!text.trim()) return
  e.preventDefault()
  const pasted = text.trim().startsWith('{') ? parseCanvas(text) : null
  const at = pointerAt ?? slots(1)[0]!
  if (pasted?.nodes.length) {
    pasteCanvas(pasted, at)
    return
  }
  const id = canvasNodeId()
  const place = { x: snap(at.x), y: snap(at.y), ...NOTE }
  const url = /^https?:\/\/\S+$/.test(text.trim())
  cv.add(
    url
      ? { id, type: 'link', url: text.trim(), ...place, height: 80 }
      : { id, type: 'text', text: text.trim(), ...place },
  )
  selected.value = [id]
  announce.value = t('whiteboard.pasted', { n: 1 }, 1)
}

// ---------------------------------------------------------------- several cards

/** The scenes behind the picked cards, in reading order. */
const pickedScenes = computed(() =>
  readingOrder(nodes.value.filter((n) => selected.value.includes(n.id))).flatMap((n) => {
    const it = itemOf(n)
    return it.kind === 'doc' && it.node.kind === 'scene' ? [it.node.id] : []
  }),
)
const pickedRects = () =>
  nodes.value.filter((n) => selected.value.includes(n.id) && n.type !== 'group')
function alignPicked(how: Align) {
  cv.place(alignRects(pickedRects(), how))
}
function distributePicked(axis: 'horizontal' | 'vertical') {
  cv.place(distributeRects(pickedRects(), axis))
}
/**
 * Tidies the picked cards into rows. A group alone tidies what it holds and fits around it; the
 * cards inside move with their group when it moves.
 */
function tidy(ids: string[]) {
  const picked = nodes.value.filter((n) => ids.includes(n.id))
  const g = picked.length === 1 && picked[0]!.type === 'group' ? picked[0]! : null
  if (g) {
    const inside = withContents([g.id])
    inside.delete(g.id)
    const cards = nodes.value.filter((n) => inside.has(n.id) && n.type !== 'group')
    const b = canvasBounds(cards)
    if (!b) return
    // Rows from the group's corner, inside its margin.
    const moved = new Map(
      [...tidyRects(cards, GAP)].map(([id, p]) => [
        id,
        { x: p.x - b.x + g.x + 30, y: p.y - b.y + g.y + 30 },
      ]),
    )
    const after = cards.map((n) => ({ ...n, ...moved.get(n.id) }))
    const box = canvasBounds(after)
    cv.change((c) => {
      for (const n of c.nodes) {
        const p = moved.get(n.id)
        if (p) Object.assign(n, p)
        if (n.id === g.id && box) {
          n.width = Math.max(n.width, box.x + box.width + 30 - g.x)
          n.height = box.y + box.height + 30 - g.y
        }
      }
    })
    return
  }
  cv.place(
    tidyRects(
      picked.filter((n) => n.type !== 'group'),
      GAP,
    ),
  )
}
/**
 * Merges the picked scenes into the first of them in reading order, as on the Board. The merged
 * scenes' cards go; their arrows now point at the card that stays.
 */
/** Merging rewrites each scene's chapter and sends all but the first to the book's trash. */
const mayMerge = computed(
  () =>
    pickedScenes.value.length > 1 &&
    edit.value &&
    pickedScenes.value.every((id) => rights.value.folder(folderOf(id))),
)
async function mergePicked() {
  const v = workspace.vault
  const ids = pickedScenes.value
  if (!v || ids.length < 2) return
  if (!mayMerge.value) {
    announce.value = t('board.mergeNotAllowed')
    return
  }
  if (ids.some((id) => shiro.isLocked(id))) {
    announce.value = t('board.mergeLocked')
    return
  }
  const cardOf = (sceneId: string) =>
    nodes.value.find((n) => {
      const it = itemOf(n)
      return it.kind === 'doc' && it.node.id === sceneId
    })!
  const keep = cardOf(ids[0]!)
  const gone = new Set(ids.slice(1).map((id) => cardOf(id).id))
  const node = await mergeScenes(v, ids, { snapshot: t('write.beforeMerge') })
  cv.change((c) => {
    c.nodes = c.nodes.filter((n) => !gone.has(n.id))
    for (const e of c.edges) {
      if (gone.has(e.fromNode)) e.fromNode = keep.id
      if (gone.has(e.toNode)) e.toNode = keep.id
    }
    c.edges = c.edges.filter((e) => e.fromNode !== e.toNode)
  })
  selected.value = [keep.id]
  void comments.load()
  void bookmarks.load()
  workspace.touch()
  announce.value = t('board.merged', { title: node.title, n: ids.length })
}

// ---------------------------------------------------------------- from the binder

function addFromBook(kind: 'doc' | 'entry', id: string, at?: { x: number; y: number }) {
  const scope = cv.scope.value
  if (!scope) return
  const size = kind === 'entry' ? NOTE : CARD
  const place = at
    ? { x: snap(at.x - size.width / 2), y: snap(at.y - 30), ...size }
    : slots(1, size)[0]!
  let made: CanvasNode | null = null
  if (kind === 'entry') {
    const e = workspace.world?.get(id)
    if (e) made = entryCard(scope, e, place)
  } else {
    const d = scope.vault.node(id)
    if (d && d.kind !== 'folder') made = docCard(scope, d, place)
  }
  if (!made) return
  cv.add(made)
  selected.value = [made.id]
  announce.value = t('whiteboard.added', { n: 1 }, 1)
}

// ---------------------------------------------------------------- notes into scenes

/** A new scene goes at the end of a chapter: the writer's role must let them change it. */
const mayAddTo = (path: string) => edit.value && rights.value.folder(path)
const sceneChapters = computed(() => {
  void workspace.version
  const v = workspace.vault
  if (!v) return []
  // Chapters, those in parts too, not the parts (Vault.outline).
  const o = v.outline()
  const folders = o.chapters
  const loose = o.loose.length > 0 || !folders.length
  return [...(loose ? [v.manuscript] : []), ...folders].filter((f) => mayAddTo(f.path))
})
/** A chapter's name in the list, with its part's when it is in one ("Arrival › The harbour"). */
function chapterName(f: BinderNode) {
  const part = workspace.vault?.partOf(f.id)
  return part && part.id !== f.id ? `${part.title} › ${f.title}` : f.title
}
function askScene(n: CanvasNode) {
  const scope = cv.scope.value
  if (!scope || n.type !== 'text' || !sceneChapters.value.length) return
  const { title, synopsis } = sceneFromNote(n.text)
  const near = chapterForNode(cv.canvas.value, scope, n.id)
  sceneFor.value = {
    id: n.id,
    title,
    synopsis,
    chapter: mayAddTo(near.path) ? near.id : sceneChapters.value[0]!.id,
  }
}
async function makeScene(v: { title: string; synopsis: string; chapter: string }) {
  const scope = cv.scope.value
  const id = sceneFor.value?.id
  const chapter = workspace.vault?.node(v.chapter)
  if (!scope || !id || !chapter || !mayAddTo(chapter.path)) return
  const copy = parseCanvas(serializeCanvas(cv.canvas.value))
  const scene = await noteToScene(scope, copy, id, v)
  cv.change((c) => {
    c.nodes = copy.nodes
  })
  workspace.touch()
  announce.value = t('whiteboard.madeScene', {
    title: scene.title,
    chapter: scope.vault.parentOf(scene.id)?.title ?? '',
  })
  focusNode(id)
}

// ---------------------------------------------------------------- Shiro's ideas

async function brainstorm(n: CanvasNode) {
  const b = shiro.book()
  if (!b || thinking.value || !edit.value) return
  const m = await ai.handle('board-ideas')
  if (!m) {
    // Said where it is seen too, with the way to Models (the notice is itself a live region).
    notices.say({
      text: t('whiteboard.noModel'),
      ms: 10_000,
      action: settingsAction({ section: 'tasks' }),
    })
    return
  }
  thinking.value = n.id
  announce.value = t('whiteboard.brainstorming', { name: nameOf(n) })
  try {
    await cv.flush()
    const ideas = await brainstormAround(m, b, cv.canvas.value, n.id)
    if (!ideas.length) {
      announce.value = t('whiteboard.brainstormNone')
      return
    }
    const spots = ringAround(cv.canvas.value, n.id, ideas.length, NOTE)
    const made = ideas.slice(0, spots.length).map((text, i) => ({
      id: canvasNodeId(),
      type: 'text' as const,
      text,
      [SUGGESTED]: true,
      ...spots[i]!,
    }))
    cv.change((c) => {
      c.nodes.push(...made)
      for (const s of made)
        c.edges.push({
          id: canvasNodeId(),
          fromNode: n.id,
          toNode: s.id,
          toEnd: 'arrow',
          [SUGGESTED]: true,
        })
    })
    reveal(canvasBounds([n, ...made])!)
    announce.value = t('whiteboard.brainstormed', { n: made.length, name: nameOf(n) }, made.length)
  } catch {
    announce.value = t('whiteboard.brainstormFailed')
  } finally {
    thinking.value = null
  }
}
/** Keeps Shiro's suggestions as the writer's own notes, with their arrows. */
function keepSuggestions(ids: string[]) {
  const set = new Set(ids)
  cv.change((c) => {
    for (const n of c.nodes) if (set.has(n.id)) delete n[SUGGESTED]
    for (const e of c.edges) if (set.has(e.toNode) || set.has(e.fromNode)) delete e[SUGGESTED]
  })
}
function discardSuggestions(ids: string[]) {
  cv.remove(ids)
  selected.value = selected.value.filter((x) => !ids.includes(x))
}

// ---------------------------------------------------------------- dropped from elsewhere

function onDropBook(e: DragEvent): boolean {
  const raw = e.dataTransfer?.getData(DOC_DRAG)
  if (!raw) return false
  try {
    const d = JSON.parse(raw) as { kind: 'doc' | 'entry'; id: string }
    addFromBook(d.kind, d.id, toCanvas(e.clientX, e.clientY))
  } catch {
    return false
  }
  return true
}
/** No tabs on a phone. */
const tabsOk = useTabsAllowed()
</script>

<template>
  <div class="canvas-wrap" data-own-keys @keydown="onKey" @paste="onPaste">
    <div class="toolbar" role="toolbar" :aria-label="t('whiteboard.tools')">
      <template v-if="edit">
        <button
          type="button"
          class="tb icon"
          :aria-pressed="binderOpen"
          :aria-label="t('whiteboard.binder')"
          :title="t('whiteboard.binder')"
          @click="binderOpen = !binderOpen"
        >
          <PanelLeft :size="16" :stroke-width="1.8" aria-hidden="true" />
        </button>
        <button type="button" class="tb" @click="newNote()">
          <StickyNote :size="16" :stroke-width="1.8" aria-hidden="true" />{{ t('whiteboard.note') }}
        </button>
        <button type="button" class="tb" @click="picker = 'docs'">
          {{ t('whiteboard.scenes') }}
        </button>
        <button v-if="workspace.world" type="button" class="tb" @click="picker = 'entries'">
          {{ t('whiteboard.entries') }}
        </button>
        <button type="button" class="tb" @click="imageInput?.click()">
          <ImagePlus :size="16" :stroke-width="1.8" aria-hidden="true" />{{ t('whiteboard.image') }}
        </button>
        <button type="button" class="tb" @click="newGroup">
          <Group :size="16" :stroke-width="1.8" aria-hidden="true" />{{ t('whiteboard.group') }}
        </button>
        <span class="sep" aria-hidden="true" />
        <button
          type="button"
          class="tb icon"
          :disabled="!cv.canUndo.value"
          :aria-label="t('whiteboard.undo')"
          :title="t('whiteboard.undo')"
          @click="cv.undo()"
        >
          <Undo2 :size="16" :stroke-width="1.8" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="tb icon"
          :disabled="!cv.canRedo.value"
          :aria-label="t('whiteboard.redo')"
          :title="t('whiteboard.redo')"
          @click="cv.redo()"
        >
          <Redo2 :size="16" :stroke-width="1.8" aria-hidden="true" />
        </button>
        <span class="sep" aria-hidden="true" />
      </template>
      <!-- Locked, the page's own note says so: the toolbar names the role only when it is why. -->
      <span v-else-if="!rights.book" class="view-only" data-testid="canvas-view-only">{{
        t('whiteboard.viewOnlyWhiteboard')
      }}</span>
      <button
        type="button"
        class="tb icon"
        :aria-label="t('whiteboard.zoomOut')"
        :title="t('whiteboard.zoomOut')"
        @click="zoomAt(zoom / 1.2)"
      >
        <ZoomOut :size="16" :stroke-width="1.8" aria-hidden="true" />
      </button>
      <span class="pct mono-count" aria-live="polite">{{
        t('whiteboard.zoom', { n: Math.round(zoom * 100) })
      }}</span>
      <button
        type="button"
        class="tb icon"
        :aria-label="t('whiteboard.zoomIn')"
        :title="t('whiteboard.zoomIn')"
        @click="zoomAt(zoom * 1.2)"
      >
        <ZoomIn :size="16" :stroke-width="1.8" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="tb icon"
        :aria-label="t('whiteboard.fit')"
        :title="t('whiteboard.fit')"
        @click="fit"
      >
        <Maximize :size="16" :stroke-width="1.8" aria-hidden="true" />
      </button>
      <span class="grow" />
      <button v-if="edit" type="button" class="shiro-button primary" @click="committing = true">
        {{ t('whiteboard.commit') }}
      </button>
      <input
        ref="imageInput"
        type="file"
        accept="image/*"
        multiple
        hidden
        @change="onImagePicked"
      />
    </div>

    <div class="body">
      <CanvasBinder
        v-if="binderOpen && edit"
        :on-canvas="onCanvas"
        @add="(k, id) => addFromBook(k, id)"
      />
      <div class="stage">
        <DropSpot v-if="edit" :label="t('dropSpot.board')" :refuse="dropRefused" />
        <div
          ref="viewport"
          class="viewport"
          :class="{ connecting: !!connectFrom }"
          role="region"
          tabindex="-1"
          :aria-label="t('whiteboard.label')"
          aria-describedby="canvas-help"
          data-testid="board-canvas"
          @pointerdown.capture="onTouchDown"
          @pointermove="onPointerMove"
          @pointerdown="onBackgroundDown"
          @dblclick="onBackgroundDblClick"
          @wheel="onWheel"
          @scroll="onScroll"
          @dragover="onDragOver"
          @drop="onDrop"
        >
          <div class="plane" :style="{ transform }">
            <svg class="edges" aria-hidden="false">
              <g
                v-for="e in edges"
                :key="e.edge.id"
                class="edge"
                :class="{ on: selectedEdge === e.edge.id, suggested: !!e.edge[SUGGESTED] }"
                :style="e.colour ? { '--c': e.colour } : undefined"
                :data-edge="e.edge.id"
                role="button"
                tabindex="0"
                :aria-label="e.name"
                @pointerdown.stop="selectedEdge = e.edge.id"
                @dblclick.stop="startEdgeEdit(e.edge)"
                @focus="selectedEdge = e.edge.id"
                @keydown="onEdgeKey($event, e.edge)"
              >
                <path class="hit" :d="e.d" />
                <path class="line" :d="e.d" />
                <polygon v-for="(h, i) in e.heads" :key="i" class="head" :points="h" />
              </g>
              <path v-if="linkPreview" class="line preview" :d="linkPreview" />
            </svg>

            <div
              v-for="n in shown"
              :key="n.id"
              :ref="(el) => setNodeEl(n.id, el)"
              class="node"
              :class="[
                n.type,
                itemOf(n).kind,
                {
                  selected: selected.includes(n.id),
                  coloured: !!n.color,
                  source: connectFrom === n.id,
                  suggested: !!n[SUGGESTED],
                  thinking: thinking === n.id,
                },
              ]"
              :style="{
                left: `${rects.get(n.id)!.x}px`,
                top: `${rects.get(n.id)!.y}px`,
                width: `${rects.get(n.id)!.width}px`,
                height: `${rects.get(n.id)!.height}px`,
                '--c': colourOf(n.color),
              }"
              :data-node="n.id"
              role="button"
              tabindex="0"
              :aria-label="labelOf(n)"
              aria-describedby="canvas-help"
              @pointerdown="onNodeDown($event, n)"
              @dblclick.stop="openNode(n)"
              @focus="onNodeFocus(n)"
              @keydown="onNodeKey($event, n)"
              @contextmenu.prevent="menuFor = n.id"
            >
              <template v-if="n.type === 'group'">
                <input
                  v-if="editing === n.id"
                  id="canvas-edit"
                  v-model="draft"
                  class="group-input"
                  :aria-label="t('whiteboard.groupName')"
                  @blur="finishEdit()"
                  @keydown="onEditKey"
                />
                <span v-else class="group-label">{{ nameOf(n) }}</span>
              </template>
              <!-- A note is written as it shows: formatted, its Markdown kept in the canvas. -->
              <RichField
                v-else-if="editing === n.id"
                ref="noteField"
                v-model="draft"
                class="note-input"
                :label="t('whiteboard.noteText')"
                @blur="finishEdit()"
                @keydown="onEditKey"
                @pointerdown.stop
              />
              <CanvasCard v-else :node="n" :item="itemOf(n)" :urls="urls" :entry-urls="entryUrls" />
              <span v-if="badgeOf(n)" class="badge mono-count" aria-hidden="true">{{
                badgeOf(n)
              }}</span>
              <span v-if="n[SUGGESTED] && editing !== n.id && edit" class="suggest">
                <button
                  type="button"
                  class="shiro-button"
                  :aria-label="t('whiteboard.keepThis')"
                  @pointerdown.stop
                  @click.stop="keepSuggestions([n.id])"
                >
                  {{ t('whiteboard.keep') }}
                </button>
                <button
                  type="button"
                  class="shiro-button"
                  :aria-label="t('whiteboard.discardThis')"
                  @pointerdown.stop
                  @click.stop="discardSuggestions([n.id])"
                >
                  {{ t('whiteboard.discard') }}
                </button>
              </span>

              <DropdownMenuRoot
                :open="menuFor === n.id"
                @update:open="(o) => (menuFor = o ? n.id : null)"
              >
                <DropdownMenuTrigger
                  class="card-menu"
                  tabindex="-1"
                  :aria-label="t('whiteboard.menu', { name: nameOf(n) })"
                  @keydown.stop
                  @click.stop
                  @dblclick.stop
                >
                  <MoreHorizontal :size="14" :stroke-width="1.8" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent
                    class="shiro-menu"
                    align="end"
                    :side-offset="4"
                    @close-auto-focus.prevent="!connectFrom && !editing && focusNode(n.id)"
                  >
                    <DropdownMenuItem
                      v-if="canOpen(n)"
                      class="shiro-menu-item"
                      @select="openNode(n)"
                      >{{ t('whiteboard.open') }}</DropdownMenuItem
                    >
                    <DropdownMenuItem
                      v-if="tabOf(n) && tabsOk"
                      class="shiro-menu-item"
                      data-testid="menu-new-tab"
                      @select="desk.open(tabOf(n)!, { newTab: true })"
                      >{{ t('itemMenu.openInNewTab') }}</DropdownMenuItem
                    >
                    <DropdownMenuItem
                      v-if="sceneIdOf(n)"
                      class="shiro-menu-item"
                      @select="emit('details', sceneIdOf(n)!)"
                      >{{ t('whiteboard.details') }}</DropdownMenuItem
                    >
                    <DropdownMenuItem
                      v-if="edit && (n.type === 'text' || n.type === 'group')"
                      class="shiro-menu-item"
                      @select="startEdit(n.id)"
                      >{{
                        t(n.type === 'group' ? 'whiteboard.rename' : 'whiteboard.edit')
                      }}</DropdownMenuItem
                    >
                    <DropdownMenuItem
                      v-if="n.type === 'text' && !n[SUGGESTED] && sceneChapters.length"
                      class="shiro-menu-item"
                      @select="askScene(n)"
                      >{{ t('whiteboard.makeScene') }}</DropdownMenuItem
                    >
                    <DropdownMenuItem
                      v-if="edit && n.type === 'group'"
                      class="shiro-menu-item"
                      @select="tidy([n.id])"
                      >{{ t('whiteboard.tidy') }}</DropdownMenuItem
                    >
                    <DropdownMenuItem
                      v-if="edit && !ai.toolsOff && n.type !== 'group' && !n[SUGGESTED]"
                      class="shiro-menu-item"
                      :disabled="!!thinking"
                      @select="brainstorm(n)"
                      >{{ t('whiteboard.brainstorm') }}</DropdownMenuItem
                    >
                    <template v-if="n[SUGGESTED] && edit">
                      <DropdownMenuItem class="shiro-menu-item" @select="keepSuggestions([n.id])">{{
                        t('whiteboard.keepThis')
                      }}</DropdownMenuItem>
                      <DropdownMenuItem
                        class="shiro-menu-item"
                        @select="discardSuggestions([n.id])"
                        >{{ t('whiteboard.discardThis') }}</DropdownMenuItem
                      >
                    </template>
                    <template v-if="edit">
                      <DropdownMenuItem
                        class="shiro-menu-item"
                        @select="(selected.includes(n.id) || (selected = [n.id]), duplicate())"
                        >{{ t('whiteboard.duplicate') }}</DropdownMenuItem
                      >
                      <DropdownMenuSub>
                        <SubmenuTrigger class="shiro-menu-item">{{
                          t('whiteboard.colour')
                        }}</SubmenuTrigger>
                        <DropdownMenuPortal>
                          <DropdownMenuSubContent class="shiro-menu">
                            <DropdownMenuRadioGroup
                              :model-value="n.color ?? ''"
                              @update:model-value="
                                (c) =>
                                  setColour(selected.includes(n.id) ? selected : [n.id], String(c))
                              "
                            >
                              <DropdownMenuRadioItem value="" class="shiro-menu-item">{{
                                t('whiteboard.noColour')
                              }}</DropdownMenuRadioItem>
                              <DropdownMenuRadioItem
                                v-for="p in PRESETS"
                                :key="p.value"
                                :value="p.value"
                                class="shiro-menu-item"
                              >
                                <span
                                  class="swatch"
                                  :style="{ background: `var(--label-${p.name})` }"
                                  aria-hidden="true"
                                />{{ t(`values.colours.${p.name}`) }}
                              </DropdownMenuRadioItem>
                            </DropdownMenuRadioGroup>
                          </DropdownMenuSubContent>
                        </DropdownMenuPortal>
                      </DropdownMenuSub>
                      <DropdownMenuItem class="shiro-menu-item" @select="startConnect(n.id)">{{
                        t('whiteboard.arrow')
                      }}</DropdownMenuItem>
                      <DropdownMenuSeparator class="shiro-menu-sep" />
                      <DropdownMenuItem
                        class="shiro-menu-item"
                        @select="removeNodes(selected.includes(n.id) ? selected : [n.id])"
                        >{{ t('whiteboard.remove') }}</DropdownMenuItem
                      >
                    </template>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenuRoot>
              <span
                v-if="edit"
                class="link-dot"
                :title="t('whiteboard.arrowFrom', { name: nameOf(n) })"
                aria-hidden="true"
                @pointerdown="onLinkDown($event, n)"
              />
              <span
                v-if="edit"
                class="resize"
                :title="t('whiteboard.resize', { name: nameOf(n) })"
                aria-hidden="true"
                @pointerdown="onResizeDown($event, n)"
              />
            </div>

            <div
              v-if="marquee"
              class="marquee"
              aria-hidden="true"
              :style="{
                left: `${marquee.x}px`,
                top: `${marquee.y}px`,
                width: `${marquee.width}px`,
                height: `${marquee.height}px`,
              }"
            />
            <input
              v-if="editingEdge"
              id="canvas-edge-input"
              v-model="edgeDraft"
              class="edge-input"
              :style="{ left: `${editingEdge.mid.x}px`, top: `${editingEdge.mid.y}px` }"
              :aria-label="t('whiteboard.edgeLabel')"
              @blur="finishEdgeEdit()"
              @keydown.enter.prevent="finishEdgeEdit()"
              @keydown.escape.prevent="finishEdgeEdit(false)"
              @pointerdown.stop
            />
            <template v-for="e in edges" :key="`l-${e.edge.id}`">
              <span
                v-if="e.edge.label && edgeEditing !== e.edge.id"
                class="edge-label"
                :style="{ left: `${e.mid.x}px`, top: `${e.mid.y}px` }"
                aria-hidden="true"
                >{{ e.edge.label }}</span
              >
            </template>
          </div>

          <div v-if="cv.loaded.value && !nodes.length" class="empty">
            <p>{{ t(edit ? 'whiteboard.empty' : 'whiteboard.emptyViewOnly') }}</p>
            <button v-if="edit" type="button" class="shiro-button" @click="layOutEveryScene">
              {{ t('whiteboard.everyScene') }}
            </button>
          </div>
        </div>
        <div v-if="selectedEdge && !edgeEditing && edit" class="edge-bar">
          <button
            type="button"
            class="shiro-button"
            @click="startEdgeEdit(cv.canvas.value.edges.find((e) => e.id === selectedEdge)!)"
          >
            {{ t('whiteboard.edgeLabel') }}
          </button>
          <button
            type="button"
            class="shiro-button"
            @click="(cv.remove([selectedEdge!]), (selectedEdge = null))"
          >
            {{ t('whiteboard.removeEdge') }}
          </button>
        </div>
        <CanvasSelectionBar
          v-else-if="selected.length > 1 && edit"
          :count="selected.length"
          :scenes="pickedScenes"
          :can-merge="mayMerge"
          @align="alignPicked"
          @distribute="distributePicked"
          @tidy="tidy(selected)"
          @group="newGroup"
          @duplicate="duplicate"
          @merge="mergePicked"
          @remove="removeNodes([...selected])"
          @clear="selected = []"
        />
        <div
          v-else-if="suggested.length && edit"
          class="edge-bar"
          role="toolbar"
          :aria-label="t('whiteboard.suggestions', { n: suggested.length }, suggested.length)"
        >
          <span class="bar-text">{{
            t('whiteboard.suggestions', { n: suggested.length }, suggested.length)
          }}</span>
          <button
            type="button"
            class="shiro-button"
            @click="keepSuggestions(suggested.map((n) => n.id))"
          >
            {{ t('whiteboard.keepAll') }}
          </button>
          <button
            type="button"
            class="shiro-button"
            @click="discardSuggestions(suggested.map((n) => n.id))"
          >
            {{ t('whiteboard.discardAll') }}
          </button>
        </div>
        <div v-else-if="nodes.length && missingScenes && edit" class="edge-bar quiet">
          <span class="bar-text">{{
            t('whiteboard.missingScenes', { n: missingScenes }, missingScenes)
          }}</span>
          <button type="button" class="shiro-button" @click="layOutEveryScene">
            {{ t('whiteboard.addMissing', missingScenes) }}
          </button>
        </div>
      </div>
    </div>

    <p id="canvas-help" class="sr-only">{{ t('whiteboard.help') }}</p>
    <p class="sr-only" role="status" aria-live="assertive">{{ announce }}</p>
    <CanvasPicker
      v-model:open="pickerOpen"
      :kind="picker ?? 'docs'"
      :on-canvas="onCanvas"
      @add="onPicked"
    />
    <CanvasCommit
      v-model:open="committing"
      :canvas="cv.canvas.value"
      :scope="cv.scope.value"
      :may-reorder="(path: string) => rights.folder(path)"
      :may-create="rights.book"
      @apply="commit"
    />
    <CanvasSceneDialog
      v-model:open="sceneOpen"
      :proposal="sceneFor ?? { title: '', synopsis: '', chapter: '' }"
      :chapters="sceneChapters.map((f) => ({ id: f.id, title: chapterName(f) }))"
      @submit="makeScene"
    />
  </div>
</template>

<style scoped>
.canvas-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  padding: 4px 20px 8px;
}
.tb {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink-muted);
  font: var(--type-ui-body-strong);
  white-space: nowrap;
}
.tb.icon {
  width: 32px;
  padding: 0;
  justify-content: center;
}
.tb:hover:not(:disabled) {
  background: var(--hover);
  color: var(--ink);
}
.tb:disabled {
  opacity: 0.4;
}
.sep {
  width: 1px;
  height: 18px;
  margin: 0 6px;
  background: var(--line);
}
.grow {
  flex: 1;
}
.pct {
  min-width: 44px;
  text-align: center;
  color: var(--ink-faint);
}
.body {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 12px;
  margin: 0 20px 20px;
}
.stage {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
}
.viewport {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  outline: none;
  border-radius: var(--radius-sheet);
  background-color: var(--sheet-sunken);
  background-image: radial-gradient(circle, var(--line-strong) 1px, transparent 1px);
  background-size: 20px 20px;
  cursor: grab;
  touch-action: none;
  /* A Shift-drag picks cards, not text; and selected text would start a native drag. */
  user-select: none;
}
.note-input,
.group-input,
.edge-input {
  user-select: text;
}
.viewport:active {
  cursor: grabbing;
}
.viewport.connecting,
.viewport.connecting .node {
  cursor: crosshair;
}
.plane {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
}
.edges {
  position: absolute;
  top: 0;
  left: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
}
.edge {
  --c: var(--ink-faint);
  color: var(--c);
  cursor: pointer;
  outline: none;
}
.edge .hit {
  fill: none;
  stroke: transparent;
  stroke-width: 14px;
}
.edge .line,
.line.preview {
  fill: none;
  stroke: var(--c, var(--ink-faint));
  stroke-width: 2px;
}
.line.preview {
  stroke-dasharray: 6 4;
}
.marquee {
  position: absolute;
  z-index: 3;
  border: 1px solid var(--ai);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--ai-soft) 50%, transparent);
  pointer-events: none;
}
.edge .head {
  fill: var(--c);
}
.edge.on .line,
.edge:focus-visible .line {
  stroke: var(--focus);
  stroke-width: 3px;
}
.edge.on .head,
.edge:focus-visible .head {
  fill: var(--focus);
}
.edge-label,
.edge-input {
  position: absolute;
  transform: translate(-50%, -50%);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink-muted);
  font: var(--type-ui-body);
  white-space: nowrap;
  pointer-events: none;
}
.edge-input {
  pointer-events: auto;
  border: 1px solid var(--focus);
  color: var(--ink);
}
.node {
  position: absolute;
  border-radius: var(--radius-card);
  cursor: default;
}
.node:not(.group) {
  box-shadow: inset 0 0 0 0 transparent;
}
.node.coloured:not(.group)::before {
  content: '';
  position: absolute;
  z-index: 1;
  top: 0;
  left: 0;
  bottom: 0;
  width: 4px;
  border-radius: var(--radius-card) 0 0 var(--radius-card);
  background: var(--c);
  pointer-events: none;
}
.node.selected {
  outline: 2px solid var(--ai);
  outline-offset: 2px;
}
.node:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 3px;
}
.node.source {
  outline: 2px dashed var(--focus);
  outline-offset: 3px;
}
.node.group {
  border: 2px solid var(--c, var(--line-strong));
  background: var(--sheet);
  background: color-mix(in srgb, var(--c, var(--line-strong)) 8%, transparent);
}
.group-label,
.group-input {
  position: absolute;
  left: 0;
  bottom: 100%;
  margin-bottom: 6px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: var(--type-ui-heading);
  color: var(--ink-muted);
}
.group-input {
  width: 100%;
  padding: 2px 6px;
  border: 1px solid var(--focus);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
}
.note-input {
  width: 100%;
  height: 100%;
  padding: 12px 14px;
  resize: none;
  border: 0;
  border-radius: var(--radius-card);
  background: var(--sheet);
  box-shadow: var(--shadow-card);
  color: var(--ink);
  font: var(--type-ui-body);
  outline: 2px solid var(--focus);
  overflow-y: auto;
}
/* As the card shows it once written (CanvasCard): headings in the interface's heading type. */
.note-input :deep(h1),
.note-input :deep(h2),
.note-input :deep(h3) {
  margin: 0 0 4px;
  font: var(--type-ui-heading);
}
.note-input :deep(p),
.note-input :deep(ul),
.note-input :deep(ol),
.note-input :deep(blockquote) {
  margin: 0 0 6px;
}
.note-input :deep(ul),
.note-input :deep(ol) {
  padding-left: 18px;
}
.card-menu {
  position: absolute;
  z-index: 2;
  top: 8px;
  right: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink-faint);
  opacity: 0;
}
.node.group > .card-menu {
  top: -32px;
  right: 0;
}
.node:hover > .card-menu,
.node:focus-visible > .card-menu,
.node.selected > .card-menu,
.card-menu[data-state='open'] {
  opacity: 1;
}
.card-menu:hover {
  color: var(--ink);
  background: var(--hover);
}
.link-dot {
  position: absolute;
  z-index: 2;
  top: 50%;
  right: -9px;
  width: 18px;
  height: 18px;
  margin-top: -9px;
  border: 2px solid var(--sheet);
  border-radius: 50%;
  background: var(--ai);
  cursor: crosshair;
  opacity: 0;
}
.resize {
  position: absolute;
  z-index: 2;
  right: -4px;
  bottom: -4px;
  width: 14px;
  height: 14px;
  cursor: nwse-resize;
}
.node:hover > .link-dot,
.node.selected > .link-dot {
  opacity: 1;
}
.swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 8px;
  border-radius: 50%;
}
.view-only {
  padding: 0 8px;
  font: var(--type-ui-body);
  color: var(--ink-muted);
}
.empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  padding: var(--space-6);
  text-align: center;
  color: var(--ink-faint);
  pointer-events: none;
}
.empty p {
  max-width: 420px;
  margin: 0;
  font: var(--type-ui-body);
}
.empty button {
  pointer-events: auto;
}
.edge-bar {
  position: absolute;
  left: 50%;
  bottom: 16px;
  width: max-content;
  max-width: calc(100% - 32px);
  z-index: 3;
  display: flex;
  gap: 8px;
  padding: 6px;
  transform: translateX(-50%);
  border-radius: var(--radius-pill);
  background: var(--sheet);
  box-shadow: var(--shadow-float);
}
.edge-bar.quiet {
  left: auto;
  right: 16px;
  transform: none;
  background: color-mix(in srgb, var(--sheet) 85%, transparent);
  box-shadow: none;
}
.edge.suggested .line {
  stroke-dasharray: 5 4;
}
.node.suggested {
  outline: 2px dashed var(--ai);
  outline-offset: 2px;
  border-radius: var(--radius-card);
}
.node.suggested :deep(.sheet) {
  background: var(--ai-soft);
  padding-bottom: 44px;
}
.node.thinking {
  outline: 2px solid var(--ai);
  outline-offset: 4px;
  animation: think 1.2s ease-in-out infinite alternate;
}
@keyframes think {
  from {
    outline-color: var(--ai);
  }
  to {
    outline-color: var(--ai-soft);
  }
}
@media (prefers-reduced-motion: reduce) {
  .node.thinking {
    animation: none;
  }
}
.badge {
  position: absolute;
  z-index: 1;
  left: 8px;
  bottom: 100%;
  margin-bottom: 4px;
  padding: 0 6px;
  border-radius: var(--radius-pill);
  background: var(--sheet);
  color: var(--ink-faint);
  white-space: nowrap;
  pointer-events: none;
}
.suggest {
  position: absolute;
  z-index: 2;
  left: 10px;
  bottom: 8px;
  display: flex;
  gap: 6px;
}
.suggest .shiro-button {
  height: 28px;
  padding: 0 10px;
}
.bar-text {
  align-self: center;
  padding: 0 4px 0 8px;
  font: var(--type-ui-body);
  color: var(--ink-muted);
}
@media (max-width: 699px) {
  .toolbar {
    padding: 4px var(--space-4) 8px;
  }
  .body {
    margin: 0 var(--space-4) var(--space-4);
  }
}
</style>
