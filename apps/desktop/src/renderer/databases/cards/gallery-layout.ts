import type { DatabaseRow } from '@ariadne/contracts';
import { el } from '../../dom.ts';
import { galleryGrid } from './grid.ts';
import { cardElement, cardKey, cardStamp, type CardRef } from './card.ts';
import { ONE_LANE } from './card-groups.ts';
import type { CardLayout, CardsModel, LayoutHooks } from './layout.ts';

const refOf = (row: DatabaseRow): CardRef => ({
  row: row.id,
  group: '',
  lane: ONE_LANE,
});

export function createGalleryLayout(hooks: LayoutHooks): CardLayout {
  const element = el('ul', { className: 'db-gallery' });
  let model: CardsModel | undefined;
  const list = galleryGrid<DatabaseRow>(element, {
    size: () => model?.settings.cardSize ?? 'medium',
    key: (row) => cardKey(refOf(row)),
    render: (row) =>
      model ? cardElement(row, refOf(row), model.look, hooks.card) : el('li'),
    stamp: (row) => (model ? cardStamp(row, model.look) : ''),
  });
  return {
    element,
    get across() {
      return list.across;
    },
    draw(next) {
      model = next;
      element.dataset.size = next.settings.cardSize;
      element.dataset.cover = next.settings.cover;
      list.setItems(next.rows);
    },
    reveal(key) {
      const item = list.reveal(key);
      return (
        item
          ?.querySelector(`[data-focus-key="${CSS.escape(key)}"]`)
          ?.querySelector<HTMLElement>('.db-card-open') ?? undefined
      );
    },
    dispose: () => list.dispose(),
  };
}
