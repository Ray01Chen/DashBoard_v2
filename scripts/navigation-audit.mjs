export async function navigateView(page, view) {
  // A viewport change applies CSS before the resize handler updates drawer
  // accessibility. Wait for the visible and accessible states to agree.
  await page.waitForFunction(() => {
    const overlay =
      document.body.classList.contains('fullscreen-board') ||
      matchMedia('(max-width:1100px)').matches;
    const open = document.body.classList.contains('navigation-open');
    return (
      document.querySelector('#sidebar').getAttribute('aria-hidden') ===
      String(overlay && !open)
    );
  });
  if ((await page.locator('#sidebar').getAttribute('aria-hidden')) === 'true')
    await page.locator('#toggle-navigation').click();
  const link = page.locator(`[data-view="${view}"]`);
  const group = await link.evaluate(
    (node) => node.closest('[data-nav-group]').dataset.navGroup,
  );
  if (!(await link.isVisible())) await page.locator(`[data-nav-trigger="${group}"]`).click();
  await link.click();
  // The click handler closes its flyout after the destination's async refresh.
  // Do not open the next menu while that previous handler is still completing.
  await page.waitForFunction(
    (view) =>
      document.body.dataset.page === view && !document.querySelector('#refresh-now').disabled,
    view,
  );
}
