import { importCsv } from '../../databases/import-csv.ts';
import { icon } from '../../icons.ts';
import { createMenuButton } from '../../menu-button.ts';
import { $, type Shell } from '../../shell.ts';
import { templateChoices } from '../../template-menu.ts';
import { withLocalTitle } from '../local-title.ts';
import type { TreePageActions } from './page-actions.ts';

/**
 * Making pages from the sidebar: New page, its templates menu, and the
 * commands that do the same from Ctrl+K.
 */
export function createNewPageControls(
  shell: Shell,
  actions: Pick<TreePageActions, 'createPage' | 'createFromTemplate'>,
) {
  const newPageButton = $<HTMLButtonElement>('#new-page');
  const templateButton = $<HTMLButtonElement>('#new-from-template');
  templateButton.replaceChildren(icon('chevronDown'));
  newPageButton.addEventListener('click', () =>
    shell.run(actions.createPage(null)),
  );
  shell.commands.add({
    id: 'page.new',
    title: 'New page',
    keywords: ['create', 'add', 'document'],
    enabled: () => shell.connected,
    run: () => shell.run(actions.createPage(null)),
  });
  const templateMenu = createMenuButton({
    button: templateButton,
    menu: $('#template-menu'),
    choices: () =>
      templateChoices(shell.pages.map((page) => withLocalTitle(shell, page))),
    choose: (choice) =>
      shell.run(
        choice.importCsv
          ? importCsv(shell)
          : actions.createFromTemplate(choice),
      ),
  });
  shell.commands.add({
    id: 'database.importCsv',
    title: 'Import CSV as a database',
    keywords: ['csv', 'spreadsheet', 'import', 'table', 'database'],
    enabled: () => shell.connected,
    run: () => shell.run(importCsv(shell)),
  });
  return {
    setConnected(connected: boolean) {
      newPageButton.disabled = !connected;
      templateButton.disabled = !connected;
      if (!connected) templateMenu.close();
    },
  };
}
