/**
 * While a new page is on its way (New page, a template, Today's note), the
 * page that is open must not take input: a title or text typed meanwhile would
 * land on it, not on the page that is about to open. `holdOpenPage` freezes
 * the page view and marks the New page button busy; the caller releases it
 * when the new page showed or the host failed.
 */
let holds = 0;
let focusedBefore: Element | null = null;
let buttonText: string | null = null;

function pageView(): HTMLElement | null {
  return document.getElementById('page');
}

function newPageButton(): HTMLElement | null {
  return document.getElementById('new-page');
}

export function holdOpenPage(): () => void {
  const view = pageView();
  holds += 1;
  if (holds === 1) {
    if (view?.contains(document.activeElement)) {
      focusedBefore = document.activeElement;
    }
    if (view) {
      view.inert = true;
      view.setAttribute('aria-busy', 'true');
    }
    const button = newPageButton();
    if (button) {
      button.setAttribute('aria-busy', 'true');
      buttonText = button.textContent;
      button.textContent = 'Creating page…';
    }
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    if (holds > 0) return;
    const page = pageView();
    if (page) {
      page.inert = false;
      page.removeAttribute('aria-busy');
    }
    const button = newPageButton();
    if (button) {
      button.removeAttribute('aria-busy');
      if (buttonText !== null) button.textContent = buttonText;
    }
    buttonText = null;
    // The page is still open (the host failed): give back the focus it lost.
    const before = focusedBefore;
    focusedBefore = null;
    if (
      before instanceof HTMLElement &&
      before.isConnected &&
      !before.hidden &&
      document.activeElement === document.body
    ) {
      before.focus();
    }
  };
}
