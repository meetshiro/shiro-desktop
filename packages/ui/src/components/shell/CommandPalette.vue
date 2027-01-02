<script setup lang="ts">
import AiMark from '../base/AiMark.vue'
import MarkdownText from '../base/MarkdownText.vue'
import { inLang } from '../../i18n/inLang'
import { langOf, plainMarkdown } from '@shiro/core'
import {
  bookMarkers,
  preview,
  sceneInfo,
  resolveBookmarks,
  occurrenceIn,
  searchVault,
  textAsRead,
  type Bookmark,
  type BookmarkItem,
  type Passage,
  type PassageHit,
  type SearchHit,
} from '@shiro/core'
import { useMediaQuery } from '@vueuse/core'
import {
  AppWindow,
  Archive,
  BookOpen,
  BookText,
  BookUser,
  ChevronLeft,
  Columns2,
  Command as CommandIcon,
  CornerDownLeft,
  FilePlus2,
  FileText,
  Fingerprint,
  Focus,
  FolderPlus,
  Globe,
  Highlighter,
  Image as ImageIcon,
  History,
  House,
  ImageOff,
  Import,
  LayoutGrid,
  LifeBuoy,
  Library,
  Merge,
  MessageSquare,
  MessageSquareText,
  Mic,
  PanelTop,
  PenLine,
  Pilcrow,
  Plus,
  Puzzle,
  Replace,
  RotateCcw,
  ScanText,
  Scissors,
  Search,
  Settings,
  Star,
  StickyNote,
  SunMoon,
  Timer,
  Trash2,
  TrendingUp,
  Volume2,
  X,
  type LucideIcon,
} from 'lucide-vue-next'
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useBackend } from '../../backend/types'
import { useHindiTyping } from '../../composables/useHindiTyping'
import { useBookmarks } from '../../composables/useBookmarks'
import { tabKey, useDeskTabs } from '../../composables/useDeskTabs'
import { usePlatform } from '../../platform'
import { actionTitle } from '@shiro/ai'
import { useAccountStore } from '../../stores/account'
import { useActionsStore } from '../../stores/actions'
import { useAiStore } from '../../stores/ai'
import { useInspectorStore } from '../../stores/inspector'
import { useMeaningStore } from '../../stores/meaning'
import { usePluginsStore } from '../../stores/plugins'
import { useRecentStore, type RecentItem } from '../../stores/recent'
import { useShiroStore } from '../../stores/shiro'
import { useReportStore } from '../../stores/report'
import { useSprintStore } from '../../stores/sprint'
import { useShortcutsStore } from '../../stores/shortcuts'
import { useCommentsStore } from '../../stores/comments'
import { useCommentWritersStore } from '../../stores/commentWriters'
import { MANUSCRIPT_SIZES, useUiStore, type EditorFont } from '../../stores/ui'
import { useFontsStore } from '../../stores/fonts'
import { FONT_GROUPS, editorFontLabel } from '../../fonts/editor'
import { flipTheme } from '../../theme'
import { useInboxStore } from '../../stores/inbox'
import { useOpenExtras } from '../../extras/open'
import { useAdaptStore } from '../../stores/adapt'
import { useCoursesStore } from '../../stores/courses'
import { useWorkspaceStore } from '../../stores/workspace'
import { useOutlineDraftStore } from '../../stores/outlineDraft'
import { useSettingUpStore } from '../../stores/settingUp'
import { useStartStore } from '../../stores/start'
import { helpUrl, matchHelp, type HelpPage } from '../../onboarding/help'
import { PHONE } from '../../composables/phoneNav'

// Cmd+K: search and commands in one list, and the project's only search (the header's Search the
// project opens it). Inside a project it lists the bookmarks first, then searches every scene and
// note (titles first, then synopses and text), the World or Research entries (names and aliases
// first, then their notes), markers, comments, Shiro's conversations, then passages by meaning
// (docs/search, section 6.1); on Home it finds projects.
// Before the writer types it shows what was open last, the stars and the commands run most. A sign
// typed first narrows the list to one kind (> commands, @ World, # scenes and notes, ! comments,
// ? Shiro), shown as a chip. The best match leads, a preview of the lit result sits beside the list
// on wide windows, → lists what else can be done with it, and the last row asks Shiro.
const { t, n, locale } = useI18n()
const ui = useUiStore()
const hindiTyping = useHindiTyping()
const inbox = useInboxStore()
const comments = useCommentsStore()
const writers = useCommentWritersStore()
const route = useRoute()
const router = useRouter()
const platform = usePlatform()
const shortcuts = useShortcutsStore()
const workspace = useWorkspaceStore()
const adapt = useAdaptStore()
const plugins = usePluginsStore()
const actions = useActionsStore()
const ai = useAiStore()
const inspector = useInspectorStore()
const shiro = useShiroStore()
const meaning = useMeaningStore()
const sprint = useSprintStore()
const report = useReportStore()
const backend = useBackend()
const { store: bookmarks, open: openBookmark, kindOf } = useBookmarks()

const query = ref('')
const active = ref(0)
const input = ref<HTMLInputElement>()
const inProject = computed(() => route.name === 'lens' && !!workspace.vault)

/**
 * With AI's sheet up over this book (SH4): the book behind it is not the writer's yet, so the
 * palette offers only what does not act on it (another book, Home, the app's own pages and looks).
 * While the book is being made or its outline kept (SH2), nothing leaves it either: a run there
 * would go on in a book no longer open.
 */
const settingUp = useSettingUpStore()
const start = useStartStore()
const outlineDraft = useOutlineDraftStore()
const sheetUp = computed(() => settingUp.sheetIn(route.params.projectId))
const holding = computed(() => sheetUp.value && (start.making || outlineDraft.keeping))
/** The commands that leave the book: another one, Home, or Home's own pages and dialogs. */
const LEAVES = /^(p-.*|home|new-project|new-series|library-.*|import|courses|course-.*)$/
/** The commands that leave the book behind the sheet alone: the app's own and its looks. */
const OFF_BOOK =
  /^(help|display|text-bigger|text-smaller|(leading|width|font|revise-font)-.*|new-pen-name|new-window|extras|extras-.*|progress|usage|plan|settings|theme-.*)$/
function offered(i: Item) {
  if (!sheetUp.value) return true
  if (LEAVES.test(i.id)) return !holding.value
  return i.group === 'help' || OFF_BOOK.test(i.id)
}

/** The kinds of command, in the order the list of all commands shows them. */
const CATEGORIES = ['navigate', 'scene', 'writing', 'view', 'shiro', 'plugins', 'app'] as const
type Category = (typeof CATEGORIES)[number]
const CATEGORY_OF: Record<string, Category> = {
  home: 'navigate',
  progress: 'navigate',
  'new-scene': 'scene',
  'split-scene': 'scene',
  'merge-scene': 'scene',
  'trash-scene': 'scene',
  snapshot: 'scene',
  'book-page': 'navigate',
  history: 'scene',
  inbox: 'navigate',
  'inbox-page': 'navigate',
  'read-scene': 'scene',
  'read-chapter': 'scene',
  replace: 'writing',
  'read-aloud': 'writing',
  dictate: 'writing',
  'show-markers': 'writing',
  'show-stash': 'writing',
  'clean-images': 'writing',
  sprint: 'writing',
  'read-book': 'writing',
  notes: 'view',
  prose: 'view',
  authorship: 'view',
  focus: 'view',
  'open-beside': 'view',
  'new-tab': 'view',
  'open-tab': 'view',
  'continuous-book': 'view',
  display: 'view',
  'text-bigger': 'view',
  'text-smaller': 'view',
  'one-scene': 'view',
  shiro: 'shiro',
  'manuscript-report': 'shiro',
  'manuscript-report-open': 'shiro',
  write: 'shiro',
  inspect: 'shiro',
}
function categoryOf(id: string): Category {
  const own = CATEGORY_OF[id]
  if (own) return own
  if (id.startsWith('go-') || id.startsWith('bookmark-')) return 'navigate'
  if (id.startsWith('action-')) return 'shiro'
  if (id.startsWith('plugin-')) return 'plugins'
  if (/^(font|revise-font|leading|width)-/.test(id)) return 'view'
  return 'app'
}

interface Item {
  id: string
  group:
    | 'best'
    | 'recent'
    | 'bookmarks'
    | 'results'
    | 'entries'
    | 'markers'
    | 'comments'
    | 'conversations'
    | 'meaning'
    | 'projects'
    | 'commands'
    | 'replace'
    | 'ask'
    | 'help'
    | 'inbox'
    | 'actions'
  label: string
  detail?: string
  keys?: string
  hit?: SearchHit
  /** A passage's first words, for results by meaning, or what was said in a conversation. */
  snippet?: string
  /** Where the words matched in an entry's notes. */
  found?: { pre: string; mark: string; post: string }
  /** A World or Research entry, or one of Shiro's conversations, for its icon. */
  entry?: boolean
  conversation?: boolean
  starred?: boolean
  /** The scene, note or entry the row opens, for its preview and its actions. */
  target?: { kind: 'doc' | 'entry'; id: string }
  /** When it was last open, for recent rows. */
  when?: string
  /** A comment's quoted passage, for the preview. */
  quote?: string
  icon?: PaletteIcon
  /** For commands: the kind of thing it does, which heads it in the list of all commands. */
  category?: Category
  /** Keeps the palette open: the row changes what it lists. */
  stay?: boolean
  run: () => void
}

const close = () => (ui.paletteOpen = false)
const openExtras = useOpenExtras()
const courses = useCoursesStore()
const account = useAccountStore()
const lensRoute = (lens: string, query: Record<string, string> = {}) => ({
  name: 'lens',
  params: { projectId: workspace.currentId!, lens },
  query,
})

/** Runs a lens command, opening Write first when the current lens cannot carry it out. */

async function inLens(lenses: string[], name: string) {
  if (!lenses.includes(String(route.params.lens))) {
    await router.push(lensRoute('write', workspace.lastScene ? { scene: workspace.lastScene } : {}))
    await nextTick()
  }
  ui.run(name)
}

/** Opens Write if another lens is showing, then does `then`. */
async function inWrite(then: () => void) {
  if (String(route.params.lens) !== 'write') {
    await router.push(lensRoute('write', workspace.lastScene ? { scene: workspace.lastScene } : {}))
    await nextTick()
  }
  then()
}

/** The chapter of the scene last open, or the whole book, as one text in Write. */
/** Write's two views: the whole book, or the scene the writer is in on its own. */
async function showAs(what: 'book' | 'scene') {
  const scene = typeof route.query.scene === 'string' ? route.query.scene : workspace.lastScene
  if (what === 'scene' && !scene) return
  await router.push(lensRoute('write', { ...(scene ? { scene } : {}), scope: what }))
}

/**
 * Runs an action from Cmd+K (AI spec sections 3.1 and 5.2): Write and Rewrite open in the editor,
 * Analyze and Chat run on the scene the writer is in.
 */
async function runAction(key: string) {
  const a = actions.byKey(key)
  if (!a) return
  if (a.kind === 'write' || a.kind === 'rewrite') {
    if (String(route.params.lens) !== 'write') {
      await router.push(
        lensRoute('write', workspace.lastScene ? { scene: workspace.lastScene } : {}),
      )
      await nextTick()
    }
    shiro.requested = { action: a.key, instruction: '', at: Date.now() }
    return
  }
  const scene =
    shiro.focus.view === 'write' ? shiro.focus.scene : (workspace.lastScene ?? undefined)
  void actions.start(a, scene ? { scene } : {})
}

/**
 * What is open now, for the bookmark commands: the scene or note in Write, and the chapter when it
 * is read as one text; the entry or board in World.
 */
const here = computed<BookmarkItem[]>(() => {
  void workspace.version
  void workspace.worldVersion
  const f = shiro.focus
  const v = workspace.vault
  const scope = typeof route.query.scope === 'string' ? route.query.scope : ''
  const open: Bookmark[] =
    f.view === 'write'
      ? [
          ...(f.scene ? [{ kind: 'doc' as const, id: f.scene }] : []),
          ...(scope.startsWith('chapter:')
            ? [{ kind: 'folder' as const, id: scope.slice('chapter:'.length) }]
            : []),
        ]
      : f.view === 'world' && typeof route.query.board === 'string'
        ? [{ kind: 'board', id: route.query.board }]
        : f.view === 'world' && f.entry
          ? [{ kind: 'entry', id: f.entry }]
          : []
  return v ? resolveBookmarks(open, v, workspace.world) : []
})

/** Every manuscript font by name, the standard set and the writer's own, for the font commands. */
const fontsStore = useFontsStore()
const editorFonts = computed<{ id: EditorFont; name: string }[]>(() => [
  ...FONT_GROUPS.flatMap((g) =>
    g.fonts.map((f) => ({ id: f as EditorFont, name: editorFontLabel(f, fontsStore.nameOf) })),
  ),
  ...fontsStore.own.map((o) => ({ id: `own:${o.id}` as EditorFont, name: o.name })),
])

const commands = computed<Item[]>(() => {
  const k = (id: string) => shortcuts.show(id, platform.mac)
  const list: Item[] = []
  if (inProject.value && workspace.current) {
    // A Carnet has one lens: nothing to go to (docs/specs/2026-12-06-carnet.md).
    const lenses: string[] =
      workspace.current.type === 'carnet'
        ? []
        : [
            'board',
            'write',
            workspace.current.type === 'non-fiction' || workspace.current.type === 'memoir'
              ? 'research'
              : 'world',
            'publish',
          ]
    lenses.forEach((l, i) =>
      list.push({
        id: `go-${l}`,
        group: 'commands',
        label: t('palette.go', { lens: t(`lens.${l}`) }),
        keys: k(`lens-${i + 1}`),
        run: () => router.push(lensRoute(l)),
      }),
    )
    list.push(
      {
        id: 'new-scene',
        group: 'commands',
        label: t('palette.newScene'),
        keys: k('new-scene'),
        run: () => void inLens(['write', 'board'], 'new-scene'),
      },
      {
        id: 'split-scene',
        group: 'commands',
        label: t('palette.splitScene'),
        run: () => void inLens(['write'], 'split-scene'),
      },
      {
        id: 'merge-scene',
        group: 'commands',
        label: t('palette.mergeScene'),
        run: () => void inLens(['write'], 'merge-scene'),
      },
      {
        id: 'trash-scene',
        group: 'commands',
        label: t('palette.trashScene'),
        run: () => void inLens(['write'], 'trash-scene'),
      },
      {
        id: 'snapshot',
        group: 'commands',
        label: t('palette.snapshot'),
        keys: k('snapshot'),
        run: () => void inLens(['write'], 'snapshot'),
      },
      {
        id: 'book-page',
        group: 'commands',
        label: t('palette.bookPage'),
        keys: k('book-page'),
        run: () => void inLens(['write'], 'book-page'),
      },
      {
        id: 'notes',
        group: 'commands',
        label: t('palette.notes'),
        run: () => void inWrite(() => (ui.notesOpen = !ui.notesOpen)),
      },
      {
        id: 'prose',
        group: 'commands',
        label: t('palette.prose'),
        run: () => void inWrite(() => ui.toggleSection('prose')),
      },
      ...(adapt.can
        ? [
            {
              id: 'adapt-book',
              group: 'commands' as const,
              label: t('palette.adaptBook'),
              run: () => {
                adapt.asking = { kind: 'book', title: workspace.vault?.project.title ?? '' }
              },
            },
          ]
        : []),
      // No pane beside the text on a phone.
      ...(phone.value
        ? []
        : [
            {
              id: 'open-beside',
              group: 'commands' as const,
              label: t('beside.openBeside'),
              keys: k('beside'),
              run: () => void inLens(['write'], 'open-beside'),
            },
          ]),
      // No tabs on a phone.
      ...(phone.value
        ? []
        : [
            {
              id: 'new-tab',
              group: 'commands' as const,
              label: t('tabs.new'),
              keys: k('tab-new'),
              run: () => ui.run('new-tab'),
            },
            {
              id: 'open-tab',
              group: 'commands' as const,
              label: t('tabs.openNew'),
              keys: k('tab-find'),
              run: () => ui.run('open-tab'),
            },
            {
              id: 'close-tab',
              group: 'commands' as const,
              label: t('tabs.closeTab'),
              keys: k('tab-close'),
              run: () => ui.run('close-tab'),
            },
            {
              id: 'reopen-tab',
              group: 'commands' as const,
              label: t('tabs.reopen'),
              keys: k('tab-reopen'),
              run: () => ui.run('reopen-tab'),
            },
          ]),
      {
        id: 'continuous-book',
        group: 'commands',
        label: t('continuous.wholeBook'),
        run: () => void showAs('book'),
      },
      {
        id: 'one-scene',
        group: 'commands',
        label: t('continuous.thisSceneAlone'),
        run: () => void showAs('scene'),
      },
      {
        id: 'replace',
        group: 'commands',
        label: t('palette.replace'),
        keys: k('replace'),
        run: () => (ui.replaceOpen = true),
      },
      {
        id: 'inbox',
        group: 'commands',
        label: t('palette.inbox'),
        run: () => inbox.openWith(),
      },
      {
        id: 'inbox-page',
        group: 'commands',
        label: t('palette.inboxPage'),
        run: () => void router.push({ name: 'inbox', query: { from: route.fullPath } }),
      },
      {
        id: 'history',
        group: 'commands',
        label: t('palette.history'),
        keys: k('history'),
        run: () => ui.openHistory(),
      },
      {
        id: 'read-aloud',
        group: 'commands',
        label: t('palette.readAloud'),
        keys: k('read-aloud'),
        run: () => void inLens(['write'], 'read-aloud'),
      },
      {
        id: 'dictate',
        group: 'commands',
        label: t('palette.dictate'),
        keys: k('dictate'),
        run: () => void inLens(['write'], 'dictate'),
      },
      {
        id: 'show-markers',
        group: 'commands',
        label: t('palette.showMarkers'),
        run: () => void inLens(['write'], 'markers'),
      },
      {
        id: 'show-stash',
        group: 'commands',
        label: t('palette.showStash'),
        keys: k('stash'),
        run: () => void inLens(['write'], 'stash'),
      },
      {
        id: 'read-scene',
        group: 'commands',
        label: t('palette.readScene'),
        run: () => void inLens(['write'], 'read-scene'),
      },
      {
        id: 'read-chapter',
        group: 'commands',
        label: t('palette.readChapter'),
        run: () => void inLens(['write'], 'read-chapter'),
      },
      {
        id: 'read-book',
        group: 'commands',
        label: t('read.readBook'),
        run: () => void inLens(['write'], 'read-book'),
      },
      {
        id: 'clean-images',
        group: 'commands',
        label: t('cleanImages.title'),
        run: () => void inLens(['write'], 'clean-images'),
      },
      {
        id: 'focus',
        group: 'commands',
        label: t('palette.focus'),
        keys: k('focus'),
        run: () => ui.setFocus(!ui.focus),
      },
      {
        id: 'authorship',
        group: 'commands',
        label: t('palette.authorship'),
        keys: k('authorship'),
        run: () => void inWrite(() => ui.toggleSection('authorship')),
      },
      // With AI off there is no chat to show or hide.
      ...(ai.disabled
        ? []
        : [
            {
              id: 'shiro',
              group: 'commands' as const,
              label: t('palette.shiro'),
              keys: k('shiro'),
              run: () => ui.toggleShiro(),
            },
            {
              id: 'manuscript-report',
              group: 'commands' as const,
              label: t('palette.manuscriptReport'),
              run: () => (report.starting = {}),
            },
            ...(report.runs.length
              ? [
                  {
                    id: 'manuscript-report-open',
                    group: 'commands' as const,
                    label: t('palette.manuscriptReportOpen'),
                    run: () => (report.viewing = report.runs[0]!.id),
                  },
                ]
              : []),
          ]),
      ...(inspector.runs.length
        ? [
            {
              id: 'inspect',
              group: 'commands' as const,
              label: t('palette.inspect'),
              run: () => inspector.show(),
            },
          ]
        : []),
      sprint.here
        ? {
            id: 'sprint',
            group: 'commands',
            label: t('palette.sprintEnd'),
            run: () => void sprint.stop(),
          }
        : {
            id: 'sprint',
            group: 'commands',
            label: t('palette.sprint'),
            // The setup at the foot of Write: presets first, the last plan selected.
            run: () => void inLens(['write'], 'sprint-setup'),
          },
      { id: 'home', group: 'commands', label: t('palette.home'), run: () => router.push('/') },
      { id: 'help', group: 'commands', label: t('help.open'), run: () => openHelp() },
      // The text card's looks, by name: the card itself (in the account menu), the size, each font and spacing.
      {
        id: 'display',
        group: 'commands',
        label: t('palette.display'),
        keys: k('display'),
        run: () => {
          ui.setFocus(false)
          ui.openText('page')
        },
      },
      ...(workspace.vault?.project.language === 'hi'
        ? [
            {
              id: 'site-copy',
              group: 'commands' as const,
              label: t('hindi.copy.command'),
              run: () => void inLens(['write'], 'site-copy'),
            },
            {
              id: 'hindi-keys',
              group: 'commands' as const,
              label: t(ui.editor.hindiKeys === 'off' ? 'hindi.turnOn' : 'hindi.turnOff'),
              keys: k('hindi-keys'),
              run: () => void hindiTyping.toggle(),
            },
          ]
        : []),
      ...(workspace.vault?.project.language === 'ja'
        ? [
            {
              id: 'site-copy',
              group: 'commands' as const,
              label: t('japanese.site.command'),
              run: () => void inLens(['write'], 'site-copy'),
            },
            {
              id: 'vertical',
              group: 'commands' as const,
              label: t(ui.editor.vertical ? 'japanese.toHorizontal' : 'japanese.toVertical'),
              keys: k('vertical'),
              run: () => ui.setEditor({ vertical: !ui.editor.vertical }),
            },
          ]
        : []),
      {
        id: 'text-bigger',
        group: 'commands',
        label: t('settings.shortcuts.zoomIn'),
        keys: k('zoom-in'),
        run: () => ui.setEditor({ size: Math.min(MANUSCRIPT_SIZES.max, ui.editor.size + 2) }),
      },
      {
        id: 'text-smaller',
        group: 'commands',
        label: t('settings.shortcuts.zoomOut'),
        keys: k('zoom-out'),
        run: () => ui.setEditor({ size: Math.max(MANUSCRIPT_SIZES.min, ui.editor.size - 2) }),
      },
      ...(['tight', 'normal', 'loose'] as const)
        .filter((v) => v !== ui.editor.leading)
        .map((v) => ({
          id: `leading-${v}`,
          group: 'commands' as const,
          label: t('palette.leading', { value: t(`settings.editor.leadingValues.${v}`) }),
          run: () => ui.setEditor({ leading: v }),
        })),
      ...(['narrow', 'normal', 'wide'] as const)
        .filter((v) => v !== ui.editor.width)
        .map((v) => ({
          id: `width-${v}`,
          group: 'commands' as const,
          label: t('palette.width', { value: t(`settings.editor.widthValues.${v}`) }),
          run: () => ui.setEditor({ width: v }),
        })),
      ...editorFonts.value
        .filter((f) => f.id !== ui.editor.font)
        .map((f) => ({
          id: `font-${f.id}`,
          group: 'commands' as const,
          label: t('palette.fontPick', { name: f.name }),
          run: () => ui.setEditor({ font: f.id }),
        })),
      ...editorFonts.value
        .filter((f) => f.id !== ui.editor.reviseFont)
        .map((f) => ({
          id: `revise-font-${f.id}`,
          group: 'commands' as const,
          label: t('palette.reviseFontPick', { name: f.name }),
          run: () => ui.setEditor({ reviseFont: f.id }),
        })),
    )
    for (const b of here.value) {
      const title = b.title || t('write.untitled')
      list.push({
        id: `bookmark-${b.kind}`,
        group: 'commands',
        label: bookmarks.has(b)
          ? t('bookmarks.removeItem', { title })
          : t('bookmarks.addItem', { title }),
        run: () => void bookmarks.toggle(b),
      })
    }
    // Commands and export formats from the plugins on in this project.
    for (const a of plugins.contributions) {
      const title = inLang(a, 'title', locale.value) || a.title
      list.push({
        id: `plugin-${a.plugin.id}-${a.kind}-${a.id}`,
        group: 'commands',
        label: a.kind === 'exporter' ? t('palette.pluginExport', { title }) : title,
        detail: a.plugin.name,
        run: () => void a.run(),
      })
    }
    // Shiro's actions and the plugins' on Cmd+K: Write first, then each action.
    if (!ai.toolsOff) {
      list.push({
        id: 'write',
        group: 'commands',
        label: t('palette.write'),
        keys: k('write-bar'),
        run: () => void runAction('com.meetshiro.core/continue'),
      })
      const loc = langOf(locale.value)
      for (const a of actions.on('command'))
        list.push({
          id: `action-${a.key}`,
          group: 'commands',
          label: t(`palette.action.${a.kind}`, { title: actionTitle(a, loc) }),
          ...(a.builtin ? {} : { detail: a.plugin }),
          run: () => void runAction(a.key),
        })
    }
    // Plugin panels: a side tab, a view, a sheet or a dialog (plugins spec section 7.3).
    for (const x of plugins.panels) {
      const title = inLang(x.panel, 'title', locale.value) || x.panel.title
      list.push({
        id: `plugin-${x.key}-panel`,
        group: 'commands',
        label: t('palette.pluginPanel', { title }),
        detail: x.plugin.name,
        run: () => plugins.openPanel(x.key),
      })
    }
    // Importers from plugins: pick a file, and its scenes and entries wait as a proposal.
    for (const x of plugins.importers) {
      const title = inLang(x, 'title', locale.value) || x.title
      list.push({
        id: `plugin-${x.plugin.id}-importer-${x.id}`,
        group: 'commands',
        label: t('palette.pluginImport', { title }),
        detail: x.plugin.name,
        run: () => plugins.importWith(x),
      })
    }
  }
  // Home's commands work everywhere: inside a book they go Home first, where their dialogs live.
  // There Cmd+N is New scene, so New project shows no shortcut.
  const atHome = !inProject.value
  list.push({
    id: 'new-project',
    group: 'commands',
    label: t('palette.newProject'),
    ...(atHome ? { keys: k('new-project') } : {}),
    run: () =>
      atHome
        ? ui.run('new-project')
        : void router.push({ name: 'home', query: { do: 'new-project' } }),
  })
  if (backend.startSeries)
    list.push({
      id: 'new-series',
      group: 'commands',
      label: t('palette.newSeries'),
      run: () =>
        atHome
          ? ui.run('new-series')
          : void router.push({ name: 'home', query: { do: 'new-series' } }),
    })
  // Search across projects (docs/search/projects.md 4.1): every book, and what is left in them.
  const library = (tab: 'search' | 'unfinished') => () =>
    atHome
      ? ui.openLibrary(tab)
      : void router.push({ name: 'home', query: { do: `library-${tab}` } })
  list.push(
    {
      id: 'library-search',
      group: 'commands',
      label: t('library.command'),
      run: library('search'),
    },
    {
      id: 'library-unfinished',
      group: 'commands',
      label: t('library.unfinishedCommand'),
      run: library('unfinished'),
    },
  )
  // Settings › Pen names, with a new one named in place.
  list.push({
    id: 'new-pen-name',
    group: 'commands',
    label: t('palette.newPenName'),
    run: () =>
      router.push({ name: 'settings', params: { section: 'penNames' }, query: { new: '1' } }),
  })
  list.push({
    id: 'import',
    group: 'commands',
    label: t('palette.import'),
    run: () =>
      atHome ? ui.run('import') : void router.push({ name: 'home', query: { do: 'import' } }),
  })
  if (backend.openWindow)
    list.push({
      id: 'new-window',
      group: 'commands',
      label: t('beside.newWindow'),
      run: () => void backend.openWindow?.('/'),
    })
  // Shiro Courses (docs/courses.md): every course, and each one the writer holds to continue.
  // The iPhone app lists only those that open there, so there may be none to go to.
  if (courses.signedIn && (!courses.appStore || courses.list.length)) {
    list.push({
      id: 'courses',
      group: 'commands',
      label: t('courses.palette'),
      run: () => router.push({ name: 'courses' }),
    })
    for (const l of courses.held)
      list.push({
        id: `course-${l.course.id}`,
        group: 'commands',
        label: t('courses.paletteContinue', { title: courses.edition(l.course).title }),
        run: () =>
          router.push({
            name: 'course',
            params: { courseId: l.course.id },
            query: { lesson: courses.next(l)?.lesson.id },
          }),
      })
  }
  // Extras opens over the page, so it works from anywhere, with a way in to each shelf.
  list.push({
    id: 'extras',
    group: 'commands',
    label: t('extras.open'),
    run: () => void openExtras(),
  })
  for (const tab of ['templates', 'structures', 'styles', 'retreats'] as const)
    list.push({
      id: `extras-${tab}`,
      group: 'commands',
      label: t(`extras.find.${tab}`),
      run: () => void openExtras(tab),
    })
  list.push({
    id: 'progress',
    group: 'commands',
    label: t('palette.progress'),
    run: () => router.push({ name: 'settings', params: { section: 'progress' } }),
  })
  // The account's two pages: credits and storage, then the plan and its payments.
  if (account.account)
    for (const section of ['usage', 'plan'] as const)
      list.push({
        id: section,
        group: 'commands',
        label: t(`palette.${section}`),
        run: () => router.push({ name: 'settings', params: { section } }),
      })
  list.push({
    id: 'settings',
    group: 'commands',
    label: t('palette.settings'),
    keys: k('settings'),
    run: () => router.push({ name: 'settings' }),
  })
  // The theme from anywhere: a flip between Paper and Ink with its keys, and each choice by name.
  list.push({
    id: 'theme-flip',
    group: 'commands',
    label: t('palette.themeFlip'),
    keys: k('theme-flip'),
    run: () => flipTheme(ui),
  })
  for (const th of ['paper', 'ink', 'system'] as const)
    if (ui.theme !== th)
      list.push({
        id: `theme-${th}`,
        group: 'commands',
        label: t(`palette.theme${th[0]!.toUpperCase()}${th.slice(1)}`),
        run: () => (ui.theme = th),
      })
  // Grouped by kind, each kind keeping its own order. Home has only the app's few.
  return list
    .map((c) => ({ ...c, category: inProject.value ? categoryOf(c.id) : ('app' as const) }))
    .sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category))
})

// ---------------------------------------------------------------- by meaning

/** Passages for the query, found a moment after the writer stops typing. */
const passages = ref<{ q: string; hits: PassageHit[]; byMeaning: boolean } | null>(null)
let meaningTimer: ReturnType<typeof setTimeout> | undefined
watch([query, () => meaning.counts.ready], () => {
  clearTimeout(meaningTimer)
  const text = query.value.trim()
  const v = workspace.vault
  // Short queries that find text need no search by meaning, nor a call to the search model.
  const short = text.split(/\s+/).length < 3 && !!v && searchVault(v, text, 1).length > 0
  if (!inProject.value || !text || short) {
    passages.value = null
    return
  }
  meaningTimer = setTimeout(async () => {
    const r = await meaning.search(text).catch(() => null)
    if (r && query.value.trim() === text) passages.value = { q: text, ...r }
  }, 250)
})

function whereOf(id: string): string {
  const v = workspace.vault
  const parent = v?.parentOf(id)
  return parent && v && parent.id !== v.manuscript.id && parent.id !== v.notes.id
    ? parent.title
    : ''
}

function openPassage(p: Passage) {
  if (p.kind === 'entry') {
    const lens = workspace.world?.root === 'Research' ? 'research' : 'world'
    return router.push(lensRoute(lens, { entry: p.source }))
  }
  // The scene opens with the passage's first words selected.
  const first = (p.text.split('\n')[0] ?? '')
    .replace(/[*_#>`~[\]]/g, '')
    .split(/\s+/)
    .slice(0, 8)
    .join(' ')
  return router.push(lensRoute('write', { scene: p.source, q: first }))
}

/** The cost of reading the rest of the book with Cloud or a key, as the writer reads it. */
function costText(): string {
  const { usd } = meaning.estimate()
  if (meaning.route === 'local') return t('palette.free')
  if (usd < 0.01) return t('palette.underCent')
  return new Intl.NumberFormat(locale.value, { style: 'currency', currency: 'USD' }).format(usd)
}

/** A few words of `text` around `at`, for a match found in an entry's notes. */
function around(text: string, at: number, length: number) {
  const from = Math.max(0, at - 40)
  const pre = (from ? '…' : '') + text.slice(from, at)
  return {
    pre: pre.replace(/\s+/g, ' '),
    mark: text.slice(at, at + length),
    post: text.slice(at + length, at + length + 80).replace(/\s+/g, ' '),
  }
}

/** World or Research entries whose name or alias matches first, then those whose notes do. */
function entryItems(q: string): Item[] {
  void workspace.worldVersion
  const w = workspace.world
  if (!w) return []
  const lens = w.root === 'Research' ? 'research' : 'world'
  const named: Item[] = []
  const noted: Item[] = []
  // A Carnet's mind maps, whiteboards and diagrams are pages too (docs/specs/2026-12-06-carnet.md).
  for (const e of w.list(undefined, w.carnet ? { pages: true } : {})) {
    const item = {
      id: `entry-${e.id}`,
      group: 'entries' as const,
      label: e.name,
      detail: e.kind === 'custom' ? e.folder : t(`world.kinds.${e.kind}`),
      entry: true,
      target: { kind: 'entry' as const, id: e.id },
      run: () => void router.push(lensRoute(lens, { entry: e.id })),
    }
    if ([e.name, ...e.aliases].some((x) => x.toLowerCase().includes(q))) {
      named.push(item)
      continue
    }
    const at = e.body.toLowerCase().indexOf(q)
    if (at >= 0) noted.push({ ...item, found: around(e.body, at, q.length) })
  }
  return [...named, ...noted].slice(0, 20)
}

/** Shiro's conversations in this project: their titles, then what was said in them. */
function conversationItems(q: string): Item[] {
  return shiro
    .search(q)
    .slice(0, 10)
    .map<Item>((c) => ({
      id: `conversation-${c.id}`,
      group: 'conversations',
      conversation: true,
      label: c.title || t('shiro.newTitle'),
      ...(c.snippet && c.snippet !== c.title ? { snippet: c.snippet } : {}),
      run: () => {
        shiro.open(c.id)
        ui.shiroOpen = true
      },
    }))
}

/** Results by meaning, when the query reads like a description or text search found nothing. */
function meaningItems(textHits: number): Item[] {
  const text = query.value.trim()
  if (text.split(/\s+/).length < 3 && textHits) return []
  const out: Item[] = []
  const found = passages.value
  if (found?.q === text)
    for (const { passage: p } of found.hits)
      out.push({
        id: `m-${p.kind}-${p.source}-${p.from}`,
        group: 'meaning',
        label: p.title || t('write.untitled'),
        detail:
          p.kind === 'doc'
            ? [whereOf(p.source), t('palette.paragraphs', { from: p.from, to: p.to })]
                .filter(Boolean)
                .join(' · ')
            : undefined,
        snippet: preview(p, 120),
        target: { kind: p.kind === 'entry' ? ('entry' as const) : ('doc' as const), id: p.source },
        run: () => void openPassage(p),
      })
  // With Cloud or a key, the book is read once the writer asks (docs/search, section 4.4).
  const r = meaning.route
  if (r && r !== 'local' && !meaning.allowed()) {
    const model = ai.searchChoices.find((c) => c.space === meaning.space?.id)?.name ?? ''
    out.push({
      id: 'meaning-read',
      group: 'meaning',
      label: t('palette.readBook', { model }),
      detail: t('palette.readBookCost', { cost: costText() }),
      run: () => void meaning.refresh(true),
    })
  }
  return out
}

// ---------------------------------------------------------------- recents, scopes, rows

const recent = useRecentStore()
const tabs = useDeskTabs()
const wide = useMediaQuery('(min-width: 1000px)')
// On a phone the palette is a page of its own that finds things (picked 2026-12-29, Search B): before
// the writer types, what they opened last and their stars; then people, scenes with the sentence
// found and the Inbox. Commands wait behind › (or >), so a search never starts with New pen name.
const phone = useMediaQuery(PHONE)
const mod = computed(() => (platform.mac ? '⌘' : 'Ctrl'))
const thirdLens = computed(() => (workspace.world?.root === 'Research' ? 'research' : 'world'))

// What the writer opens is remembered for the rows shown before they type.
watch(
  () => {
    const f = shiro.focus
    return f.view === 'write' && f.scene
      ? `doc:${f.scene}`
      : f.view === 'world' && f.entry
        ? `entry:${f.entry}`
        : ''
  },
  (key) => {
    const p = workspace.currentId
    if (!p || !key) return
    const [kind, ...rest] = key.split(':')
    recent.visit(p, kind as 'doc' | 'entry', rest.join(':'))
  },
  { immediate: true },
)

type Scope = 'commands' | 'world' | 'scenes' | 'comments' | 'shiro'
/** A sign typed first narrows the list to one kind; it then shows as a chip in the field. */
const SIGNS: Record<string, Scope> = {
  '>': 'commands',
  '›': 'commands',
  '@': 'world',
  '#': 'scenes',
  '!': 'comments',
  '?': 'shiro',
}
const SCOPE_GROUPS: Record<Scope, Item['group'][]> = {
  commands: ['commands'],
  world: ['entries'],
  scenes: ['results', 'markers', 'replace'],
  comments: ['comments'],
  shiro: ['conversations', 'ask'],
}
const scope = ref<Scope | null>(null)
const signs = computed(() =>
  Object.entries(SIGNS).filter(([, s]) => inProject.value || s === 'commands'),
)
function scopeName(s: Scope) {
  return s === 'commands'
    ? t('palette.commands')
    : s === 'world'
      ? t(`lens.${thirdLens.value}`)
      : s === 'scenes'
        ? t('palette.scenes')
        : s === 'comments'
          ? t('comments.title')
          : 'Shiro'
}
watch(query, (v) => {
  if (scope.value || actionsFor.value) return
  const s = SIGNS[v.charAt(0)]
  if (s && (inProject.value || s === 'commands')) {
    scope.value = s
    query.value = v.slice(1).trimStart()
  }
})
function clearScope() {
  scope.value = null
  input.value?.focus()
}

/** The commands shown before the writer types, until they have run some of their own. */
const TOP_COMMANDS = ['new-scene', 'snapshot', 'shiro', 'go-board', 'go-write']

/** On a phone a scene, a book or a star is its serif title alone; a person is their initial. */
const PLAIN_ON_PHONE: Item['group'][] = ['recent', 'bookmarks', 'results', 'projects', 'best']
/** A row's icon: a lucide icon, or Shiro's ensō on what runs the AI. */
type PaletteIcon = LucideIcon | typeof AiMark
const COMMAND_ICONS: Record<string, PaletteIcon> = {
  'go-board': LayoutGrid,
  'go-write': PenLine,
  'go-world': Globe,
  'go-research': Library,
  'go-publish': BookOpen,
  'new-scene': FilePlus2,
  'split-scene': Scissors,
  'merge-scene': Merge,
  'trash-scene': Trash2,
  snapshot: History,
  notes: StickyNote,
  prose: ScanText,
  'open-beside': Columns2,
  'new-tab': Plus,
  'open-tab': PanelTop,
  'close-tab': X,
  'reopen-tab': RotateCcw,
  'continuous-book': BookText,
  'one-scene': FileText,
  replace: Replace,
  history: History,
  'read-aloud': Volume2,
  'read-scene': Volume2,
  'read-chapter': Volume2,
  'read-book': Volume2,
  dictate: Mic,
  'show-markers': Highlighter,
  'show-stash': Archive,
  'clean-images': ImageOff,
  focus: Focus,
  authorship: Fingerprint,
  shiro: AiMark,
  'manuscript-report': AiMark,
  'manuscript-report-open': AiMark,
  write: AiMark,
  inspect: ScanText,
  sprint: Timer,
  home: House,
  help: LifeBuoy,
  'new-project': FolderPlus,
  import: Import,
  'new-window': AppWindow,
  progress: TrendingUp,
  settings: Settings,
  theme: SunMoon,
}

function iconOf(it: Item): PaletteIcon {
  if (it.starred) return Star
  if (it.icon) return it.icon
  if (it.entry) return BookUser
  if (it.conversation) return MessageSquare
  if (it.hit) return it.hit.kind === 'note' ? StickyNote : FileText
  if (it.group === 'meaning') return Pilcrow
  if (it.group === 'projects') return BookText
  const own = COMMAND_ICONS[it.id]
  if (own) return own
  if (it.id.startsWith('bookmark-')) return Star
  if (it.id.startsWith('plugin-')) return Puzzle
  if (it.id.startsWith('action-')) return AiMark
  return CommandIcon
}

/** A shortcut as shown ("⌘ ⇧ K", "Ctrl Shift K"), cut into its keys for the preview's keycaps. */
const capsOf = (keys: string): string[] => keys.split(' ').filter(Boolean)

/** Where a scene or note sits: its parts and chapters, outermost first. */
function pathOf(id: string): string {
  const v = workspace.vault
  if (!v) return ''
  const out: string[] = []
  for (
    let p = v.parentOf(id);
    p && p.id !== v.manuscript.id && p.id !== v.notes.id;
    p = v.parentOf(p.id)
  )
    out.unshift(p.title)
  return out.join(' › ')
}

function ago(at: number): string {
  const s = (Date.now() - at) / 1000
  const f = new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto', style: 'short' })
  if (s < 60) return t('palette.justNow')
  if (s < 3600) return f.format(-Math.round(s / 60), 'minute')
  if (s < 86400) return f.format(-Math.round(s / 3600), 'hour')
  return f.format(-Math.round(s / 86400), 'day')
}

function docRow(id: string, group: Item['group']): Item | null {
  const n = workspace.vault?.node(id)
  if (!n || n.kind === 'folder') return null
  return {
    id: `${group}-doc-${id}`,
    group,
    label: n.title || t('write.untitled'),
    detail: pathOf(id),
    target: { kind: 'doc', id },
    icon: n.kind === 'note' ? StickyNote : FileText,
    run: () => void router.push(lensRoute('write', { scene: id })),
  }
}

function entryRow(id: string, group: Item['group']): Item | null {
  const e = workspace.world?.list(undefined, { pages: true }).find((x) => x.id === id)
  if (!e) return null
  return {
    id: `${group}-entry-${id}`,
    group,
    label: e.name,
    detail: e.kind === 'custom' ? e.folder : t(`world.kinds.${e.kind}`),
    entry: true,
    target: { kind: 'entry', id },
    run: () => void router.push(lensRoute(thirdLens.value, { entry: id })),
  }
}

/**
 * What Recent lists: the scenes, notes and entries opened on this device, and those written in,
 * made or changed anywhere (this device, another one, a co-author, an agent), each at its latest
 * time, the newest first.
 */
function recentItems(p: string | null): RecentItem[] {
  const latest = new Map<string, RecentItem>()
  const add = (kind: RecentItem['kind'], id: string, at: number | null | undefined) => {
    // Times before 1973 are counters (memory file systems), not dates.
    if (!at || at < 1e11) return
    const key = `${kind}:${id}`
    const had = latest.get(key)
    if (!had || had.at < at) latest.set(key, { kind, id, at })
  }
  for (const r of p ? recent.of(p) : []) add(r.kind, r.id, r.at)
  const v = workspace.vault
  if (v) for (const n of v.documents()) add('doc', n.id, v.editedAt(n.id))
  for (const e of workspace.world?.list(undefined, { pages: true }) ?? [])
    add('entry', e.id, e.edited)
  return [...latest.values()].sort((a, b) => b.at - a.at)
}

/** Before the writer types: what was open last, the stars, the commands run most. */
function restItems(marks: Item[], cmds: Item[]): Item[] {
  void workspace.version
  void workspace.worldVersion
  const p = workspace.currentId
  const skip = new Set([
    ...here.value.map((b) => `${b.kind}:${b.id}`),
    ...bookmarks.list.map((b) => `${b.kind}:${b.id}`),
  ])
  const recents = recentItems(p)
    .filter((r) => !skip.has(`${r.kind}:${r.id}`))
    .map((r) => {
      const row = r.kind === 'doc' ? docRow(r.id, 'recent') : entryRow(r.id, 'recent')
      return row && { ...row, when: ago(r.at) }
    })
    .filter((x): x is Item & { when: string } => !!x)
    .slice(0, 5)
  const top = recent
    .top(
      cmds.map((c) => c.id),
      TOP_COMMANDS,
      5,
    )
    .map((id) => cmds.find((c) => c.id === id))
    .filter((x): x is Item => !!x)
  const all: Item = {
    id: 'all-commands',
    group: 'commands',
    label: t('palette.allCommands', { n: cmds.length }),
    icon: CommandIcon,
    keys: '>',
    stay: true,
    run: () => {
      scope.value = 'commands'
      input.value?.focus()
    },
  }
  return phone.value ? [...recents, ...marks] : [...recents, ...marks, ...top, all]
}

/** The Inbox's items whose words hold the search, for the phone's results. */
function inboxItems(q: string): Item[] {
  return [...inbox.unsorted, ...inbox.items]
    .filter((i) => `${i.title} ${i.body}`.toLowerCase().includes(q))
    .slice(0, 10)
    .map<Item>((i) => ({
      // A found item, not a command: no MCP tool stands for it (packages/ai/src/mcp/parity.ts).
      id: ['inbox', i.path].join('-'),
      group: 'inbox',
      label: i.title || plainMarkdown(i.body).slice(0, 60),
      detail: ago(new Date(i.at).getTime()),
      icon: i.kind === 'voice' ? Mic : i.kind === 'photo' ? ImageIcon : StickyNote,
      run: () => {
        inbox.open = true
      },
    }))
}

/** Case and accents aside, for the best match. */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * The row whose name is what was typed, or starts with it, leads the list: a scene, note, entry,
 * star or project first, a command after them.
 */
function promoteBest(list: Item[], q: string): Item[] {
  if (!q || list.length < 2) return list
  const f = fold(q)
  let best: Item | null = null
  let score = 9
  for (const it of list) {
    const named =
      it.group === 'bookmarks' ||
      it.group === 'entries' ||
      it.group === 'projects' ||
      (it.group === 'results' && it.hit?.match === 'title')
    const cmd = it.group === 'commands' && !it.stay
    if (!named && !cmd) continue
    const l = fold(it.label)
    const s = (l === f ? 0 : l.startsWith(f) ? 1 : 9) + (cmd ? 2 : 0)
    if (s < score) {
      score = s
      best = it
    }
  }
  if (!best || score >= 9 || list[0] === best) return list
  return [{ ...best, group: 'best' }, ...list.filter((x) => x !== best)]
}

/** A new conversation with Shiro: the question asked, with what search found attached. */
async function askShiro(text: string, found: Item[]) {
  shiro.startNew()
  for (const it of found.slice(0, 3)) {
    if (it.target?.kind !== 'doc') continue
    const kind = workspace.vault?.node(it.target.id)?.kind === 'note' ? 'note' : 'scene'
    shiro.pin({ kind, id: it.target.id, label: it.label })
  }
  ui.shiroOpen = true
  await nextTick()
  void shiro.send(text)
}

/** A new conversation about one scene, note or entry, waiting for the writer's question. */
function askAbout(target: NonNullable<Item['target']>, label: string) {
  shiro.startNew()
  const kind =
    target.kind === 'entry'
      ? 'entry'
      : workspace.vault?.node(target.id)?.kind === 'note'
        ? 'note'
        : 'scene'
  shiro.pin({ kind, id: target.id, label })
  ui.shiroOpen = true
}

// ---------------------------------------------------------------- actions on a result

const actionsFor = ref<Item | null>(null)
let before = { query: '', active: 0 }
function showActions(item: Item) {
  before = { query: query.value, active: active.value }
  actionsFor.value = item
  query.value = ''
}
async function hideActions() {
  actionsFor.value = null
  query.value = before.query
  await nextTick()
  active.value = before.active
}
const keyOf = (target: NonNullable<Item['target']>) =>
  tabKey(target.kind === 'doc' ? { kind: 'doc', id: target.id } : { kind: 'entry', id: target.id })

function actionItems(item: Item, q: string): Item[] {
  const target = item.target
  if (!target) return []
  const key = keyOf(target)
  const mark = { kind: target.kind, id: target.id } as Bookmark
  const list: Item[] = [
    {
      id: 'act-open',
      group: 'actions',
      label: t('palette.act.open'),
      icon: CornerDownLeft,
      run: item.run,
    },
    ...(phone.value
      ? []
      : [
          {
            id: 'act-tab',
            group: 'actions' as const,
            label: t('palette.act.newTab'),
            icon: PanelTop,
            run: () => void tabs.open(key, { newTab: true }),
          },
        ]),
    ...(phone.value
      ? []
      : [
          {
            id: 'act-beside',
            group: 'actions' as const,
            label: t('palette.act.beside'),
            icon: Columns2,
            keys: `${mod.value} ↵`,
            run: () => tabs.openBeside(key),
          },
        ]),
    {
      id: 'act-star',
      group: 'actions',
      label: bookmarks.has(mark) ? t('palette.act.unstar') : t('palette.act.star'),
      icon: Star,
      run: () => void bookmarks.toggle(mark),
    },
  ]
  // The words typed before → was pressed, replaced in this scene or note alone.
  if (target.kind === 'doc')
    list.push({
      id: 'act-replace',
      group: 'actions',
      label: t('palette.act.replace'),
      icon: Replace,
      run: () => ui.openReplace({ query: before.query.trim(), scope: { doc: target.id } }),
    })
  if (!ai.disabled)
    list.push({
      id: 'act-ask',
      group: 'actions',
      label: t('palette.act.ask'),
      icon: AiMark,
      run: () => askAbout(target, item.label),
    })
  return list.filter((a) => !q || a.label.toLowerCase().includes(q))
}

// ---------------------------------------------------------------- the list

/**
 * Where a hit opens Write: a match in the text at the very words its row shows, lit there; one in
 * the title or synopsis at the scene.
 */
function foundAt(h: SearchHit, typed: string): Record<string, string> {
  const text = typed.trim()
  if (h.match !== 'text' || !text) return { scene: h.id }
  const body = workspace.vault?.bodyOf(h.id) ?? ''
  const nth = h.offset === undefined ? 0 : occurrenceIn(body, text, h.offset)
  return { scene: h.id, find: text, ...(nth ? { fi: String(nth) } : {}) }
}

/** Everything found in the open project for `q` (empty inside a scope: all of that kind). */
// ---------------------------------------------------------------- help

/** A help page on meetshiro.com, or the help's contents, in the browser. */
function openHelp(page?: HelpPage) {
  const url = helpUrl(locale.value, page)
  if (backend.openExternal) void backend.openExternal(url)
  else window.open(url, '_blank', 'noopener')
}

/** The help pages that answer what was typed (docs/onboarding). */
function helpItems(q: string): Item[] {
  return matchHelp(q, (p) => ({
    title: t(`help.pages.${p.key}.title`),
    words: t(`help.pages.${p.key}.words`),
  })).map((p) => ({
    id: `help-${p.key}`,
    group: 'help',
    label: t(`help.pages.${p.key}.title`),
    icon: LifeBuoy,
    run: () => openHelp(p),
  }))
}

function projectResults(q: string, marks: Item[], cmds: Item[]): Item[] {
  const v = workspace.vault!
  void workspace.version
  const hits: Item[] = q
    ? searchVault(v, query.value, 30).map<Item>((h) => ({
        id: `hit-${h.id}`,
        group: 'results',
        label: h.title || t('write.untitled'),
        detail: pathOf(h.id) || h.where,
        hit: h,
        target: { kind: 'doc', id: h.id },
        run: () => router.push(lensRoute('write', foundAt(h, query.value))),
      }))
    : v
        .documents()
        .slice(0, 50)
        .map((n) => docRow(n.id, 'results'))
        .filter((x): x is Item => !!x)
  // A bookmark already listed is not found again by its title.
  const listed = new Set(marks.map((m) => m.id))
  const found = hits.filter(
    (h) => !(h.hit?.match === 'title' && listed.has(`bookmark-doc-${h.hit.id}`)),
  )
  // Comment threads: their text (its Markdown read as plain words), their replies and the passage
  // they quote. What someone the writer blocked said is not found.
  const shortLine = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)
  const said = writers.seen
    .filter((c) =>
      [c.text, c.quote, ...(c.replies ?? []).map((r) => r.text)].some((x) =>
        x.toLowerCase().includes(q),
      ),
    )
    .slice(0, 20)
    .map<Item>((c) => ({
      id: `comment-${c.id}`,
      group: 'comments',
      label: shortLine(plainMarkdown(c.text), 80),
      detail: t('palette.commentBy', {
        name: c.author,
        title: v.node(c.doc)?.title || t('write.untitled'),
      }),
      icon: MessageSquareText,
      ...(c.quote ? { quote: c.quote } : {}),
      run: () => {
        comments.active = c.id
        comments.open = true
        void router.push(lensRoute('write', { scene: c.doc }))
      },
    }))
  // TK placeholders and highlights whose words match, or every TK for "tk".
  const flagged = bookMarkers(v, { kinds: ['tk', 'highlight'] })
    .flatMap((sc) =>
      sc.markers
        .filter((m) => (q === 'tk' ? m.kind === 'tk' : m.text.toLowerCase().includes(q)))
        .map<Item>((m) => ({
          id: `marker-${sc.id}-${m.at}`,
          group: 'markers',
          label: m.text,
          detail: [
            sc.title || t('write.untitled'),
            m.kind === 'tk' ? 'TK' : t(`markers.colors.${m.color ?? 'yellow'}`),
          ].join(' · '),
          icon: Highlighter,
          target: { kind: 'doc', id: sc.id },
          run: () =>
            router.push(lensRoute('write', { scene: sc.id, q: m.text, mk: String(m.nth) })),
        })),
    )
    .slice(0, 20)
  const entries = entryItems(q)
  // With AI off the chat is gone, so its conversations are not offered either.
  const talked = ai.disabled
    ? []
    : q
      ? conversationItems(q)
      : shiro.list
          .filter((c) => c.kind !== 'comment' && c.kind !== 'setup')
          .slice(0, 20)
          .map<Item>((c) => ({
            id: `conversation-${c.id}`,
            group: 'conversations',
            conversation: true,
            label: c.title || t('shiro.newTitle'),
            run: () => {
              shiro.open(c.id)
              ui.shiroOpen = true
            },
          }))
  const ask: Item[] =
    q && !ai.disabled
      ? [
          {
            id: 'ask',
            group: 'ask',
            label: t('palette.ask', { q: query.value.trim() }),
            icon: AiMark,
            run: () => void askShiro(query.value.trim(), found),
          },
        ]
      : []
  // The words are in the text: change them everywhere they are, in the project's find and
  // replace. Notes among the results widen it from the manuscript to everything.
  const inText = hits.filter((h) => h.hit?.match === 'text')
  const replace: Item[] = inText.length
    ? [
        {
          id: 'replace-found',
          group: 'replace',
          label: t('palette.replaceFound', { q: query.value.trim() }),
          icon: Replace,
          keys: shortcuts.show('replace', platform.mac),
          run: () =>
            ui.openReplace({
              query: query.value.trim(),
              scope: inText.some((h) => h.hit?.kind === 'note') ? 'all' : 'manuscript',
            }),
        },
      ]
    : []
  return [
    ...marks,
    ...found,
    ...entries,
    ...flagged,
    ...said,
    ...talked,
    ...(q ? meaningItems(hits.length + entries.length + said.length) : []),
    ...(phone.value ? inboxItems(q) : cmds),
    ...helpItems(q),
    ...replace,
    ...ask,
  ]
}

const items = computed<Item[]>(() => listed.value.filter(offered))
const listed = computed<Item[]>(() => {
  const q = query.value.trim().toLowerCase()
  if (actionsFor.value) return actionItems(actionsFor.value, q)
  const s = scope.value
  const f = fold(q)
  const cmds = commands.value.filter(
    (c) =>
      !q ||
      fold(c.label).includes(f) ||
      (s === 'commands' && !!c.category && fold(t(`palette.category.${c.category}`)).startsWith(f)),
  )
  if (s === 'commands') return cmds
  const marks = inProject.value
    ? bookmarks.items
        .filter((b) => !q || b.title.toLowerCase().includes(q))
        .map<Item>((b) => ({
          id: `bookmark-${b.kind}-${b.id}`,
          group: 'bookmarks',
          label: b.title || t('write.untitled'),
          detail: kindOf(b),
          starred: true,
          ...(b.kind === 'doc' || b.kind === 'entry' ? { target: { kind: b.kind, id: b.id } } : {}),
          run: () => openBookmark(b),
        }))
    : []
  if (!q && !s)
    return inProject.value
      ? restItems(marks, cmds)
      : phone.value
        ? workspace.projects.slice(0, 12).map<Item>((p) => ({
            id: `p-${p.id}`,
            group: 'projects',
            label: p.title,
            detail: p.series?.name,
            run: () => router.push({ name: 'lens', params: { projectId: p.id, lens: 'write' } }),
          }))
        : cmds
  if (inProject.value && workspace.vault) {
    const all = projectResults(q, marks, cmds)
    return s ? all.filter((i) => SCOPE_GROUPS[s].includes(i.group)) : promoteBest(all, q)
  }
  const projects = workspace.projects
    .filter((p) => p.title.toLowerCase().includes(q))
    .map<Item>((p) => ({
      id: `p-${p.id}`,
      group: 'projects',
      label: p.title,
      detail: p.series?.name,
      run: () => router.push({ name: 'lens', params: { projectId: p.id, lens: 'write' } }),
    }))
  // Every book, from the words typed: titles here, the rest in the library's search.
  const everywhere: Item[] = [
    {
      id: 'library-find',
      group: 'replace',
      label: t('library.everywhere', { q: query.value.trim() }),
      icon: Search,
      run: () => ui.openLibrary('search', query.value.trim()),
    },
  ]
  const offeredCmds = phone.value ? [] : cmds
  return [...promoteBest([...projects, ...offeredCmds, ...helpItems(q)], q), ...everywhere]
})

/** Every command is listed, alone: each kind of command gets its own heading. */
const byCategory = computed(() => !actionsFor.value && scope.value === 'commands')
const groups = computed(() => {
  const out: {
    key: string
    name: Item['group']
    label: string
    items: { item: Item; index: number }[]
  }[] = []
  items.value.forEach((item, index) => {
    const cat = byCategory.value && item.group === 'commands' ? item.category : undefined
    const key = cat ? `commands-${cat}` : item.group
    let g = out.find((x) => x.key === key)
    if (!g)
      out.push(
        (g = {
          key,
          name: item.group,
          label: cat ? t(`palette.category.${cat}`) : groupName(item.group),
          items: [],
        }),
      )
    g.items.push({ item, index })
  })
  return out
})
const activeItem = computed<Item | undefined>(() => items.value[active.value])

const placeholder = computed(() => {
  if (actionsFor.value) return t('palette.placeholderActions')
  if (scope.value)
    return t(`palette.placeholderScope.${scope.value}`, { lens: t(`lens.${thirdLens.value}`) })
  if (phone.value && inProject.value) return t('palette.phonePlaceholder')
  return inProject.value ? t('palette.placeholder') : t('palette.placeholderHome')
})

// ---------------------------------------------------------------- preview

const showPreview = computed(() => wide.value && inProject.value)

/** A text as it reads: no tag, sign of emphasis or link address from its Markdown. */
function plain(md: string) {
  return textAsRead(md).replace(/\s+/g, ' ').trim()
}
/** The text around the first match, or the opening lines when nothing in it matches. */
function excerpt(body: string, q: string) {
  const text = plain(body)
  const at = q ? fold(text).indexOf(fold(q)) : -1
  if (at < 0)
    return { pre: text.length > 360 ? `${text.slice(0, 360)}…` : text, mark: '', post: '' }
  const from = Math.max(0, at - 120)
  const end = at + q.length + 240
  return {
    pre: (from ? '…' : '') + text.slice(from, at),
    mark: text.slice(at, at + q.length),
    post: text.slice(at + q.length, end) + (end < text.length ? '…' : ''),
  }
}

/** An entry without notes is told by its description fields. */
function describe(data: Record<string, unknown>): string {
  return ['description', 'summary', 'role', 'appearance']
    .map((k) => data[k])
    .filter((x): x is string => typeof x === 'string' && !!x.trim())
    .join(' ')
}

interface Look {
  title: string
  path?: string
  meta: string[]
  caps?: string[]
  synopsis?: string
  quote?: string
  excerpt?: { pre: string; mark: string; post: string }
  text?: string
}

const look = computed<Look | null>(() => {
  const it = actionsFor.value ?? activeItem.value
  if (!it || !showPreview.value) return null
  const q = (actionsFor.value ? before.query : query.value).trim()
  const v = workspace.vault
  void workspace.version
  void workspace.worldVersion
  if (it.target?.kind === 'doc' && v) {
    const node = v.node(it.target.id)
    if (node) {
      const info = sceneInfo(node)
      return {
        title: node.title || t('write.untitled'),
        path: pathOf(node.id),
        meta: [
          node.kind === 'note' ? t('bookmarks.note') : t('bookmarks.scene'),
          t('palette.words', { n: n(node.words, 'count') }, node.words),
          info.status ?? '',
          info.pov ? t('palette.pov', { name: info.pov }) : '',
        ].filter(Boolean),
        synopsis: info.synopsis,
        excerpt:
          it.group === 'meaning' && it.snippet
            ? { pre: it.snippet, mark: '', post: '' }
            : excerpt(v.bodyOf(node.id), it.group === 'markers' ? it.label : q),
      }
    }
  }
  if (it.target?.kind === 'entry') {
    const e = workspace.world?.list(undefined, { pages: true }).find((x) => x.id === it.target!.id)
    if (e)
      return {
        title: e.name,
        path: e.shelf.split('/').join(' › '),
        meta: [
          e.kind === 'custom' ? e.folder : t(`world.kinds.${e.kind}`),
          e.aliases.length ? t('palette.aliases', { names: e.aliases.join(', ') }) : '',
        ].filter(Boolean),
        excerpt:
          it.group === 'meaning' && it.snippet
            ? { pre: it.snippet, mark: '', post: '' }
            : excerpt(e.body || describe(e.data), q),
      }
  }
  if (it.group === 'comments')
    return {
      title: it.detail ?? '',
      meta: [],
      ...(it.quote ? { quote: it.quote } : {}),
      text: it.label,
    }
  if (it.conversation)
    return { title: it.label, meta: ['Shiro'], ...(it.snippet ? { text: it.snippet } : {}) }
  if (it.group === 'ask') return { title: it.label, meta: ['Shiro'], text: t('palette.askHint') }
  if (it.group === 'replace')
    return { title: it.label, meta: [t('replace.title')], text: t('palette.replaceHint') }
  if (it.group === 'projects') return { title: it.label, meta: it.detail ? [it.detail] : [] }
  if (it.group === 'help') return { title: it.label, meta: [t('help.group')], text: t('help.site') }
  return {
    title: it.label,
    meta: it.detail
      ? [it.detail]
      : [t('palette.command'), ...(it.category ? [t(`palette.category.${it.category}`)] : [])],
    ...(it.keys && it.id !== 'all-commands' ? { caps: capsOf(it.keys) } : {}),
    ...(it.id === 'all-commands' ? { text: t('palette.allCommandsHint') } : {}),
  }
})

// ---------------------------------------------------------------- keys

watch([query, scope], () => (active.value = 0))
watch(
  () => ui.paletteOpen,
  async (o) => {
    if (!o) return
    query.value = ui.paletteSeed
    ui.paletteSeed = ''
    scope.value = null
    actionsFor.value = null
    active.value = 0
    if (!workspace.loaded) void workspace.refresh()
    await nextTick()
    input.value?.focus()
    const end = query.value.length
    if (end) input.value?.setSelectionRange(end, end)
  },
)

function choose(i: number, beside = false) {
  const item = items.value[i]
  // Offered when the list was drawn, refused now: the book began to be made or kept meanwhile.
  if (!item || !offered(item)) return
  if (item.stay) return item.run()
  if (beside && item.target && !phone.value) {
    close()
    tabs.openBeside(keyOf(item.target))
    return
  }
  if (commands.value.some((c) => c.id === item.id)) recent.used(item.id)
  close()
  item.run()
}
function onKey(e: KeyboardEvent) {
  const max = items.value.length
  const el = e.target as HTMLInputElement
  const empty = !el.value
  const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length
  if (e.key === 'ArrowDown') active.value = (active.value + 1) % Math.max(1, max)
  else if (e.key === 'ArrowUp') active.value = (active.value - 1 + max) % Math.max(1, max)
  else if (e.key === 'Enter') choose(active.value, platform.mac ? e.metaKey : e.ctrlKey)
  else if (e.key === 'ArrowRight' && atEnd && !actionsFor.value && activeItem.value?.target)
    showActions(activeItem.value)
  else if ((e.key === 'ArrowLeft' || e.key === 'Backspace') && actionsFor.value && empty)
    void hideActions()
  else if (e.key === 'Backspace' && scope.value && empty) scope.value = null
  else return
  e.preventDefault()
  void nextTick(() =>
    document.getElementById(`pal-${active.value}`)?.scrollIntoView({ block: 'nearest' }),
  )
}
/** Escape steps back out of a result's actions before it closes the palette. */
function onEscape(e: KeyboardEvent) {
  if (!actionsFor.value) return
  e.preventDefault()
  void hideActions()
}
const parts = (h: SearchHit) => ({
  pre: h.snippet.slice(0, h.at),
  mark: h.snippet.slice(h.at, h.at + h.length),
  post: h.snippet.slice(h.at + h.length),
})
const groupName = (g: Item['group']): string =>
  g === 'best'
    ? t('palette.best')
    : g === 'recent'
      ? t('palette.recent')
      : g === 'bookmarks'
        ? t('bookmarks.title')
        : g === 'results'
          ? t('palette.scenes')
          : g === 'entries'
            ? t('world.index')
            : g === 'comments'
              ? t('comments.title')
              : g === 'conversations'
                ? t('shiro.conversations')
                : g === 'markers'
                  ? t('palette.markers')
                  : g === 'meaning'
                    ? passages.value?.byMeaning
                      ? t('palette.meaning')
                      : t('palette.passages')
                    : g === 'projects'
                      ? t('palette.projects')
                      : g === 'inbox'
                        ? t('inbox.title')
                        : g === 'help'
                          ? t('help.group')
                          : g === 'actions'
                            ? (actionsFor.value?.label ?? '')
                            : g === 'ask' || g === 'replace'
                              ? ''
                              : t('palette.commands')
</script>

<template>
  <DialogRoot v-model:open="ui.paletteOpen">
    <DialogPortal>
      <DialogOverlay class="shiro-overlay palette-veil" />
      <DialogContent
        class="palette"
        :class="{ wide: showPreview, phone }"
        :aria-describedby="undefined"
        @escape-key-down="onEscape"
      >
        <DialogTitle class="sr-only">{{ t('palette.label') }}</DialogTitle>
        <div class="field">
          <button
            v-if="phone"
            type="button"
            class="back"
            :aria-label="t('palette.close')"
            data-testid="palette-back"
            @click="close"
          >
            <ChevronLeft :size="22" :stroke-width="1.8" aria-hidden="true" />
          </button>
          <Search v-else :size="16" :stroke-width="1.8" aria-hidden="true" />
          <span v-if="actionsFor" class="chip" data-testid="palette-chip">{{
            actionsFor.label
          }}</span>
          <span v-else-if="scope" class="chip" data-testid="palette-chip"
            >{{ scopeName(scope)
            }}<button
              type="button"
              class="chip-x"
              :aria-label="t('palette.clearScope')"
              @click="clearScope"
            >
              <X :size="14" :stroke-width="1.8" aria-hidden="true" /></button
          ></span>
          <input
            ref="input"
            v-model="query"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            :aria-activedescendant="items.length ? `pal-${active}` : undefined"
            :aria-label="t('palette.label')"
            :placeholder="placeholder"
            spellcheck="false"
            @keydown="onKey"
          />
        </div>
        <div class="body">
          <div id="palette-list" class="list" role="listbox" :aria-label="t('palette.results')">
            <div
              v-for="g in groups"
              :key="g.key"
              role="group"
              :class="{ best: g.name === 'best' }"
              :aria-label="g.label || undefined"
              :data-testid="g.key.startsWith('commands-') ? `palette-${g.key}` : undefined"
            >
              <p v-if="g.label" class="group" aria-hidden="true">
                {{ g.label }}
              </p>
              <div
                v-for="{ item, index } in g.items"
                :id="`pal-${index}`"
                :key="item.id"
                role="option"
                class="row"
                :class="{ on: index === active, ask: item.group === 'ask' }"
                :aria-selected="index === active"
                @mousemove="active = index"
                @click="choose(index)"
              >
                <span v-if="phone && item.entry" class="face" aria-hidden="true">{{
                  item.label.trim().charAt(0).toUpperCase()
                }}</span>
                <component
                  :is="iconOf(item)"
                  v-else-if="!phone || !PLAIN_ON_PHONE.includes(item.group)"
                  :size="16"
                  :stroke-width="1.8"
                  :fill="item.starred ? 'currentColor' : 'none'"
                  class="icon"
                  :class="{ star: item.starred }"
                  aria-hidden="true"
                />
                <span class="main">
                  <span class="label"
                    >{{ item.label
                    }}<span v-if="item.detail" class="detail">{{ item.detail }}</span></span
                  >
                  <span v-if="item.hit && item.hit.match !== 'title'" class="snippet"
                    >{{ parts(item.hit).pre }}<mark>{{ parts(item.hit).mark }}</mark
                    >{{ parts(item.hit).post }}</span
                  >
                  <span v-else-if="item.found" class="snippet"
                    >{{ item.found.pre }}<mark>{{ item.found.mark }}</mark
                    >{{ item.found.post }}</span
                  >
                  <span v-else-if="item.snippet" class="snippet">{{ item.snippet }}</span>
                </span>
                <span v-if="item.hit && item.hit.count > 1" class="mono-count">{{
                  t('palette.matches', { n: n(item.hit.count, 'count') }, item.hit.count)
                }}</span>
                <span v-if="item.when" class="mono-count">{{ item.when }}</span>
                <kbd v-if="item.keys" class="keys-hint">{{ item.keys }}</kbd>
              </div>
            </div>
            <p
              v-if="phone && !query.trim() && !scope && !actionsFor"
              class="phone-signs"
              data-testid="palette-phone-commands"
            >
              {{ t('palette.phoneCommands') }}
            </p>
            <p v-if="!items.length && (query.trim() || scope)" class="none" role="status">
              {{ t('palette.empty', { q: `“${query}”` }) }}
            </p>
            <p v-if="inProject && meaning.progress" class="none" role="status">
              {{
                t('palette.reading', {
                  done: meaning.progress.done,
                  total: meaning.progress.total,
                })
              }}
            </p>
            <p v-else-if="inProject && query.trim() && meaning.failed" class="none" role="status">
              {{ t('palette.searchFailed', { error: meaning.failed }) }}
            </p>
          </div>
          <aside
            v-if="showPreview"
            class="look"
            data-testid="palette-preview"
            :aria-label="t('palette.preview')"
          >
            <template v-if="look">
              <p v-if="look.path" class="look-path">{{ look.path }}</p>
              <h2 class="look-title">{{ look.title }}</h2>
              <p v-if="look.meta.length" class="look-meta">{{ look.meta.join(' · ') }}</p>
              <p v-if="look.caps" class="caps big">
                <kbd v-for="(c, i) in look.caps" :key="i">{{ c }}</kbd>
              </p>
              <MarkdownText
                v-if="look.synopsis"
                class="look-synopsis"
                :text="look.synopsis"
                compact
                inert
              />
              <blockquote v-if="look.quote" class="look-quote">{{ look.quote }}</blockquote>
              <p v-if="look.excerpt && (look.excerpt.pre || look.excerpt.mark)" class="look-text">
                {{ look.excerpt.pre }}<mark v-if="look.excerpt.mark">{{ look.excerpt.mark }}</mark
                >{{ look.excerpt.post }}
              </p>
              <p v-else-if="look.text" class="look-note">{{ look.text }}</p>
            </template>
          </aside>
        </div>
        <footer class="hints" aria-hidden="true">
          <template v-if="actionsFor">
            <span><kbd>↵</kbd>{{ t('palette.hint.choose') }}</span>
            <span><kbd>←</kbd>{{ t('palette.hint.back') }}</span>
          </template>
          <template v-else-if="!query.trim() && !scope">
            <span v-for="[sign, s] in signs" :key="sign"
              ><kbd>{{ sign }}</kbd
              >{{ scopeName(s) }}</span
            >
          </template>
          <template v-else-if="activeItem">
            <span
              ><kbd>↵</kbd
              >{{
                activeItem.group === 'commands' || activeItem.stay
                  ? t('palette.hint.run')
                  : t('palette.hint.open')
              }}</span
            >
            <template v-if="activeItem.target">
              <span
                ><kbd>{{ mod }}</kbd
                ><kbd>↵</kbd>{{ t('palette.act.beside') }}</span
              >
              <span><kbd>→</kbd>{{ t('palette.hint.actions') }}</span>
            </template>
          </template>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
/*
 * The palette is in the page from the start, so a dialog made later (Name this version) comes
 * after it and would paint over it at the same height: opened from under such a dialog, the
 * palette was there, focused and unseen. It is whatever was asked for last, so it sits above
 * every dialog, under the menus and tooltips.
 */
.shiro-overlay.palette-veil {
  z-index: 45;
}
.palette {
  position: fixed;
  z-index: 46;
  top: calc(12 * var(--vh));
  left: 50%;
  transform: translateX(-50%);
  width: min(640px, calc(100 * var(--vw) - 32px));
  max-height: calc(70 * var(--vh));
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-lg);
  background: var(--sheet);
  color: var(--ink);
  box-shadow: var(--shadow-float);
  overflow: hidden;
}
/* With the preview the palette is wider and keeps room for it while few results are listed. */
.palette.wide {
  width: min(880px, calc(100 * var(--vw) - 32px));
  min-height: min(400px, 70 * var(--vh));
}
/* flex: none keeps the field 52px tall: as a flex child of the capped dialog it otherwise
   shrinks with the long list and the input ends up pressed against the top edge. */
.field {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  height: 52px;
  color: var(--ink-faint);
}
.field input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--ink);
  font: var(--type-ui-body);
}
.field input::placeholder {
  color: var(--ink-faint);
}
.chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 40%;
  height: 24px;
  padding: 0 4px 0 10px;
  border-radius: var(--radius-pill);
  background: var(--nav-selected);
  color: var(--ink);
  font: var(--type-ui-caption);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.chip:not(:has(.chip-x)) {
  padding-right: 10px;
}
.chip-x {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--ink-muted);
  cursor: pointer;
}
.chip-x:hover {
  background: var(--hover);
  color: var(--ink);
}
.body {
  flex: 1;
  min-height: 0;
  display: flex;
}
.list {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 0 6px 6px;
}
.group {
  margin: 12px 10px 4px;
  font: var(--type-overline);
  color: var(--ink-faint);
}
.list > :first-child > .group {
  margin-top: 2px;
}
.best {
  margin: 2px 0 4px;
  padding: 0 0 4px;
  border-radius: var(--radius-md);
  background: var(--panel);
}
.best > .group {
  margin: 0 10px 2px;
  padding-top: 6px;
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 34px;
  padding: 6px 10px;
  border-radius: var(--radius-md);
  cursor: pointer;
}
.row.on {
  background: var(--hover);
}
.icon {
  flex: none;
  color: var(--ink-faint);
}
.icon.star,
.row.ask .icon {
  color: var(--vermilion);
}
.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.label {
  font: var(--type-ui-body);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.detail {
  margin-left: 8px;
  color: var(--ink-faint);
  font: var(--type-ui-body);
}
.snippet {
  font: var(--type-ui-body);
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
mark {
  background: var(--vermilion-soft);
  color: var(--ink);
  border-radius: 2px;
}
.mono-count {
  flex: none;
  font: var(--type-ui-caption);
  color: var(--ink-faint);
}
.caps {
  flex: none;
  display: inline-flex;
  gap: 3px;
}
.caps kbd,
.hints kbd {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: var(--radius-sm);
  background: var(--panel);
  box-shadow: inset 0 0 0 1px var(--edge);
  color: var(--ink-muted);
  font: var(--type-ui-caption);
}
.none {
  margin: 16px 10px;
  color: var(--ink-faint);
}
/* The preview: the lit result's place, details and text, beside the list. */
.look {
  flex: none;
  width: 44%;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0 8px 8px 0;
  padding: 16px 18px;
  border-radius: var(--radius-md);
  background: var(--panel);
}
.look > * {
  margin: 0;
}
.look-path,
.look-meta {
  font: var(--type-ui-meta);
  color: var(--ink-faint);
}
.look-title {
  font: var(--type-card-title);
  color: var(--ink);
}
.caps.big kbd {
  min-width: 26px;
  height: 26px;
  font: var(--type-ui-body);
}
.look-synopsis {
  font: var(--type-synopsis);
  color: var(--ink-muted);
}
.look-quote {
  padding-left: 10px;
  box-shadow: inset 2px 0 0 var(--vermilion-soft);
  font: var(--type-synopsis);
  color: var(--ink-muted);
}
.look-text {
  font: normal 400 15px/24px var(--font-serif);
  color: var(--ink);
}
.look-note {
  font: var(--type-ui-body);
  color: var(--ink-muted);
}
.hints {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  padding: 8px 16px;
  background: var(--panel);
  color: var(--ink-faint);
  font: var(--type-ui-caption);
}
.hints span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.hints kbd {
  min-width: 18px;
  height: 18px;
  background: var(--sheet);
}
.hints kbd + kbd {
  margin-left: -3px;
}
@media (max-width: 699px) {
  .hints {
    display: none;
  }
}
/* Phone (Search B): a page of its own on the paper, the words typed large in the book's serif on a
   rule, results as serif titles with the sentence found under them, people by their initial. */
.palette.phone {
  inset: 0;
  top: 0;
  left: 0;
  transform: none;
  width: auto;
  max-height: none;
  height: calc(var(--viewport-height, calc(100 * var(--dvh))));
  padding-top: env(safe-area-inset-top, 0px);
  border-radius: 0;
  background: var(--paper);
  box-shadow: none;
}
.palette.phone .field {
  gap: var(--space-2);
  margin: var(--space-2) var(--space-5) var(--space-3) var(--space-3);
  padding: 0 0 var(--space-2);
  border-bottom: 1.5px solid var(--ink);
}
.palette.phone .field input {
  font: 400 28px/1.2 var(--font-serif);
}
.palette.phone .field input::placeholder {
  font-size: 20px;
}
.back {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin: 0 -6px 0 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink-muted);
}
.palette.phone .list {
  padding: 0 var(--space-3) calc(var(--space-6) + env(safe-area-inset-bottom, 0px));
}
.palette.phone .group {
  margin-top: var(--space-4);
  text-transform: none;
  letter-spacing: 0;
  font: var(--type-ui-meta);
  font-weight: 600;
  color: var(--ink-faint);
}
.palette.phone .row {
  min-height: 48px;
  align-items: flex-start;
  padding-block: 10px;
  border-bottom: 1px solid var(--line);
}
.palette.phone .row.on {
  background: transparent;
}
.palette.phone .row:active {
  background: var(--hover);
}
.palette.phone .label {
  font: 400 19px/1.3 var(--font-serif);
}
.palette.phone .detail {
  font: var(--type-ui-meta);
}
.palette.phone .snippet {
  -webkit-line-clamp: 2;
  font: italic 400 15px/1.45 var(--font-editor, var(--font-serif));
  color: var(--ink-muted);
  white-space: normal;
}
.palette.phone .keys-hint,
.palette.phone .mono-count {
  display: none;
}
.palette.phone .row .icon {
  margin-top: 3px;
}
.face {
  flex: none;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--sheet-sunken);
  font: 500 16px/1 var(--font-serif);
  color: var(--ink);
}
.phone-signs {
  margin: var(--space-5) var(--space-3) 0;
  font: var(--type-ui-meta);
  color: var(--ink-faint);
}
</style>
