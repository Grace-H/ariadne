import type { HostFeature } from '../host-feature.ts';
import type { Anchors } from './service.ts';

type AnchorMethod = 'anchors.list' | 'anchors.ensure' | 'anchors.labels';

/** Headings and blocks of pages that links can point at, for the app. */
export function anchorFeature(anchors: Anchors): HostFeature<AnchorMethod> {
  return {
    handlers: {
      'anchors.list': ({ id, kind, query, limit }) => ({
        anchors: anchors.list(id, kind, query, limit),
      }),
      'anchors.ensure': ({ id, kind, index, text }) =>
        anchors.ensure(id, { kind, index, text }),
      'anchors.labels': ({ id }) => ({ anchors: anchors.labels(id) }),
    },
  };
}
