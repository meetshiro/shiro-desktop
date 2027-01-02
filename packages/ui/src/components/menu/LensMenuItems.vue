<script setup lang="ts">
import { useTabsAllowed } from '../../composables/phoneNav'
import { ArrowRight, ExternalLink } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { usePlatform } from '../../platform'
import MenuRow from './MenuRow.vue'

// A lens's menu on the rail (Write, Board, World, Publish): open it here, or in a new tab as a Cmd
// or Ctrl click does.
defineProps<{ name: string }>()
const emit = defineEmits<{ open: [newTab: boolean] }>()
const { t } = useI18n()
const platform = usePlatform()
/** No tabs on a phone. */
const tabsOk = useTabsAllowed()
</script>

<template>
  <MenuRow
    :icon="ArrowRight"
    :label="t('itemMenu.openLens', { lens: name })"
    data-testid="menu-open"
    @select="emit('open', false)"
  />
  <MenuRow
    v-if="tabsOk"
    :icon="ExternalLink"
    :label="t('itemMenu.openInNewTab')"
    :hint="t('itemMenu.clickHint', { key: platform.mac ? '⌘' : 'Ctrl' })"
    data-testid="menu-new-tab"
    @select="emit('open', true)"
  />
</template>
