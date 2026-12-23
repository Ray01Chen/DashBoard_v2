// Select all / clear all for checkbox pickers. A bar inside a picker (a popover,
// <details> or [data-choice-scope]) changes only the options currently shown, so a
// search narrows what it affects. It fires the same change events as manual clicks.
const copy = {
  zh: ['全選', '清除勾選'],
  en: ['Select all', 'Clear selection'],
  th: ['เลือกทั้งหมด', 'ล้างที่เลือก'],
};

export function bulkChoiceMarkup(language, esc) {
  const [all, none] = copy[language] || copy.en;
  return `<div class="choice-bulk" data-choice-bulk-bar><button type="button" class="button ghost" data-choice-bulk="all">${esc(all)}</button><button type="button" class="button ghost" data-choice-bulk="none">${esc(none)}</button></div>`;
}

const shown = (input) =>
  !input.disabled &&
  !input.closest('[hidden]') &&
  (input.closest('label') || input).getClientRects().length > 0;

export function installBulkChoices(root = document) {
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-choice-bulk]');
    if (!button) return;
    const scope = button.closest('[data-choice-scope],[popover],details');
    if (!scope) return;
    const checked = button.dataset.choiceBulk === 'all';
    const changed = [...scope.querySelectorAll('input[type="checkbox"]')].filter(
      (input) => shown(input) && input.checked !== checked,
    );
    for (const input of changed) input.checked = checked;
    // Pickers that read the whole selection need a single event; others, one per box.
    const targets = scope.hasAttribute('data-choice-bulk-once') ? changed.slice(-1) : changed;
    for (const input of targets)
      if (input.isConnected) input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
