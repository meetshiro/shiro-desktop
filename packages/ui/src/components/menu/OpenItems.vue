<script setup lang="ts">
import { useBesideAllowed, useTabsAllowed } from '../../composables/phoneNav'
import { AppWindow, ArrowRight, Columns2, ExternalLink } from 'lucide-vue-next'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { besideOf, tabKey, useDeskTabs, type TabTarget } from '../../composables/useDeskTabs'
import { useBackend } from '../../backend/types'
import { usePlatform } from '../../platform'
import { useWorkspaceStore } from '../../stores/workspace'
import MenuRow from './MenuRow.vue'

// The first rows of every menu of a thing that opens (docs/design, "Menus"): Open, Open in new tab
// (hinted with the click that does the same), and Open beside the text for what the pane beside the
// text can hold (a scene, a note, an entry). `open` replaces the plain Open where the place showing
// the thing opens it its own way (a card on the Board opens Write on the scene).
const props = defineProps<{
  target: TabTarget
  label?: string
  open?: () => unknown
  /** Leaves out Open beside, where it would put the thing beside itself. */
  noBeside?: boolean
}>()
const { t } = useI18n()
const desk = useDeskTabs()
const platform = usePlatform()

const key = computed(() => tabKey(props.target))
/** No pane beside the text on a phone. */
const paneOk = useBesideAllowed()
/** No tabs on a phone. */
const tabsOk = useTabsAllowed()
const beside = computed(() => paneOk.value && !props.noBeside && !!besideOf(key.value))
const hint = computed(() => t('itemMenu.clickHint', { key: platform.mac ? '⌘' : 'Ctrl' }))
/**
 * On iPad, a scene or an entry in a window of its own, beside this one (Split View, Stage Manager):
 * the same book at that place.
 */
const backend = useBackend()
const workspace = useWorkspaceStore()
const windowRoute = computed(() => {
  const book = workspace.currentId
  if (backend.native?.device !== 'tablet' || !backend.native.openWindow || !book) return null
  const x = props.target
  if (x.kind === 'doc') return `/p/${book}/write?scene=${encodeURIComponent(x.id)}`
  if (x.kind === 'entry') return `/p/${book}/world?entry=${encodeURIComponent(x.id)}`
  return null
})
function openHere() {
  if (props.open) void props.open()
  else void desk.open(key.value)
}
</script>

<template>
  <MenuRow
    :icon="ArrowRight"
    :label="label ?? t('itemMenu.open')"
    data-testid="menu-open"
    @select="openHere"
  />
  <MenuRow
    v-if="tabsOk"
    :icon="ExternalLink"
    :label="t('itemMenu.openInNewTab')"
    :hint="hint"
    data-testid="menu-new-tab"
    @select="desk.open(key, { newTab: true })"
  />
  <MenuRow
    v-if="windowRoute"
    :icon="AppWindow"
    :label="t('itemMenu.openInNewWindow')"
    data-testid="menu-new-window"
    @select="backend.native?.openWindow?.(windowRoute)"
  />
  <MenuRow
    v-if="beside"
    :icon="Columns2"
    :label="t('itemMenu.openBeside')"
    data-testid="menu-beside"
    @select="desk.openBeside(key)"
  />
</template>
