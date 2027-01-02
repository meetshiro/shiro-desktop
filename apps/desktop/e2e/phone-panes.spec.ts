import { expect, test, type Browser } from '@playwright/test'

// A phone has room for one text: nothing offers to open a pane beside it there, in the app or in a
// browser, and no tabs (2027-01-02). A tablet keeps both.
async function open(browser: Browser, width: number, height: number) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  await page.addInitScript(() => {
    localStorage.setItem(
      'shiro.ui',
      JSON.stringify({ locale: 'en', theme: 'paper', editor: { view: 'scene', viewChosen: true } }),
    )
  })
  return { context, page }
}

test('a phone offers no pane beside the text', async ({ browser }) => {
  const { context, page } = await open(browser, 393, 852)
  await page.goto('/#/p/sample/write?scene=SAMPLE0101')
  await expect(page.getByRole('textbox', { name: 'Scene title' })).toHaveValue('Salt Flats')
  await page.getByRole('button', { name: 'Scene options' }).click()
  await page.getByRole('menuitem', { name: 'Dictate' }).scrollIntoViewIfNeeded()
  await page.getByTestId('scene-trash').scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('phone-scene-menu.png') })
  await expect(page.getByRole('menuitem', { name: 'Open beside…' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Keep this scene beside' })).toHaveCount(0)
  await expect(page.getByText('Pane', { exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // A Notebook entry: no Pin beside the text in Write.
  await page.goto('/#/p/sample/world?entry=SAMPLEW001')
  await page.waitForTimeout(600)
  await expect(page.getByRole('button', { name: 'Pin beside the text in Write' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Pin beside the text in Write' })).toHaveCount(0)

  // No tabs either: Open in new tab is not offered, and no tab row shows.
  await page.goto('/#/p/sample/board')
  await page.getByRole('button', { name: 'Options for The Ferry' }).click()
  await expect(page.getByRole('menuitem', { name: 'Open', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Open in new tab' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Open', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Scene title' })).toHaveValue('The Ferry')
  await expect(page.getByTestId('desk-tabs')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('phone-no-tabs.png') })
  await context.close()
})

test('a tablet keeps the pane beside the text', async ({ browser }) => {
  const { context, page } = await open(browser, 1024, 1366)
  await page.goto('/#/p/sample/write?scene=SAMPLE0101')
  await expect(page.getByRole('textbox', { name: 'Scene title' })).toHaveValue('Salt Flats')
  await page.getByRole('button', { name: 'Scene options' }).click()
  await expect(page.getByRole('menuitem', { name: 'Open beside…' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Keep this scene beside' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/#/p/sample/board')
  await page.getByRole('button', { name: 'Options for The Ferry' }).click()
  await expect(page.getByRole('menuitem', { name: 'Open in new tab' })).toBeVisible()
  await context.close()
})
