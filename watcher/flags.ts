// Flags: anything in the digest that needs R but isn't a ready proposal (GLOSSARY.md, "flag").
// Each carries its kind, set where it's raised: what R does about it (CLAUDE.md, "Flag kinds").

/** The kinds, in the order the digest shows them. */
export const FLAG_KINDS = [
  'data-problem',
  'check-reading',
  'page-broken',
  'no-status',
  'watcher-fault',
] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

/** The digest's heading for each kind. */
export const FLAG_KIND_TITLES: Record<FlagKind, string> = {
  'data-problem': 'Data problem: fix data/',
  'check-reading': 'Check the reading: compare the page with the proposal',
  'page-broken': 'Page broken: find the new URL',
  'no-status': "No status: check by hand, enter an admin row or the edition's dates",
  'watcher-fault': 'Watcher fault',
};

export interface Flag {
  kind: FlagKind;
  source_id: string;
  text: string;
  /** The planting, festival or illumination it's about, when there is one (groups it by place). */
  subject?: string;
  /** The page it's about, when that isn't the source's own URL alone (a watcher fault's key). */
  page?: string;
  /** An ongoing flag: the first run day it's been true on. */
  since?: string;
}
