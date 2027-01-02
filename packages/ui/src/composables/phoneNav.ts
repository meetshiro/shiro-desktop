import { useMediaQuery } from '@vueuse/core'
import { computed } from 'vue'
import { usePlatform } from '../platform'

// How a phone gets around a book (picked 2026-11-16). Everywhere: one line above the text (‹, where
// you are, Shiro) and a book page behind ‹ that leads to every lens. In the installed app, and in
// the web app added to the home screen, there is no browser bar at the foot of the screen, so a row
// of tabs sits there too, on every screen but the one you write in. In Safari, the browser's own bar
// already takes that room: no tabs.

/** Where the phone layout starts and ends: the same 699px as the shell's. */
export const PHONE = '(max-width: 699px)'

/**
 * A tablet held upright, or sharing its screen: a touch screen too narrow for two panes side by side
 * in a window. Settings and the like open there as they do on a phone, the whole screen, one page
 * at a time. A computer's window of that width keeps its own.
 */
export const ONE_PANE = `${PHONE}, (max-width: 1023px) and (hover: none) and (pointer: coarse)`

export function usePhoneNav() {
  const phone = useMediaQuery(PHONE)
  const standalone = useMediaQuery('(display-mode: standalone)')
  const platform = usePlatform()
  // iOS Safari's own word for a page opened from the home screen.
  const homeScreen =
    (globalThis.navigator as (Navigator & { standalone?: boolean }) | undefined)?.standalone ===
    true
  /** No browser bar at the foot of the screen: the installed app, or a home screen web app. */
  const bare = computed(() => platform.kind === 'desktop' || standalone.value || homeScreen)
  return { phone, bare, tabs: computed(() => phone.value && bare.value) }
}

/**
 * Whether something can open in a pane beside the text. Not on a phone: it has room for one text,
 * so Open beside, Keep this scene beside, Pin beside the text and the like are not offered there,
 * in the app or in a browser (2027-01-02). A tablet keeps them.
 */
export function useBesideAllowed() {
  const phone = useMediaQuery(PHONE)
  return computed(() => !phone.value)
}

/**
 * Whether tabs are offered. Not on a phone either: the tab row takes a line of the text, and ‹ and
 * the book page already lead everywhere (2027-01-02). A tablet keeps them.
 */
export const useTabsAllowed = useBesideAllowed
