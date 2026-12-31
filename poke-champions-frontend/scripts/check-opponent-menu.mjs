// Run with a fresh Playwright page (hasTouch: true) against the local Vite server.
// The caller supplies the page so the same check works with a roster snapshot.
import assert from 'node:assert/strict'

export async function checkOpponentMenu(page, baseURL, locale, width) {
  await page.setViewportSize({ width, height: 840 })
  await page.goto(new URL('/' + locale + '/battle-advisor', baseURL).href)
  const input = page.locator('.quick-add input')
  const list = page.locator('.quick-list')
  const cards = page.locator('.opponent-side .team-grid')
  await input.tap()
  for (const name of ['whimsicott', 'garchomp']) {
    await input.fill(name)
    await list.getByRole('option').first().tap()
  }
  assert.equal(await cards.locator('.clear-btn').count(), 2)
  // Search also works when popularity data is missing.
  await input.fill('a')
  await list.getByRole('option').first().waitFor()
  const menu = await list.boundingBox()
  assert.ok(menu.y + menu.height <= (await cards.boundingBox()).y, 'Menu overlaps opponent cards')
  for (const control of [input, page.locator('.quick-add .finish'), list.getByRole('option').first()]) {
    const box = await control.boundingBox()
    assert.ok(box.width >= 44 && box.height >= 44, 'Small touch target')
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await page.locator('.result-panel h2').tap()
  assert.ok(await list.isHidden())
  assert.equal(await cards.locator('.clear-btn').count(), 2, 'Heading tap selected another opponent')
  await input.tap()
  await input.fill('incineroar')
  await input.press('Enter')
  assert.equal(await cards.locator('.clear-btn').count(), 3)
  await input.press('Escape')
  assert.ok(await list.isHidden())
  await input.fill('a')
  await list.waitFor()
  await input.press('Tab')
  assert.ok(await page.locator('.quick-add .finish').evaluate(el => document.activeElement === el))
  await page.keyboard.press('Tab')
  assert.ok(await list.isHidden())
  assert.equal(await cards.locator('.clear-btn').count(), 3)
}
