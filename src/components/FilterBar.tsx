import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t, type Lang, type StringKey } from '../i18n';
import {
  DEFAULT_FILTERS,
  type FeatureFilter,
  type FilterMenus,
  type Filters,
  type StageFilter,
} from '../lib/status';
import { ChevronIcon, CloseIcon } from './Icons';

const STAGE_LABELS: Record<StageFilter, StringKey> = {
  'in-season': 'filterInSeason',
  peak: 'filterPeak',
  festivals: 'filterFestivals',
  all: 'filterAll',
};

/** Space between a chip and its menu, and kept free under the menu. */
const MENU_GAP_PX = 4;

interface Props {
  filters: Filters;
  setFilters: (f: Filters) => void;
  /** What each menu offers (filterMenus in status.ts). */
  menus: FilterMenus;
  /** A species' name in the current language. */
  speciesName: (id: string) => string;
  lang: Lang;
  /** While a place page is open: a back-to-list button replaces the chips. */
  openPlace?: { onBack: () => void } | null;
  /** After the chips, and after the back button while a page is open: the language button
      (desktop: at the row's right end). */
  extra?: ReactNode;
  /** Desktop: the app's name at the row's left end (phones have no title). */
  title?: ReactNode;
}

type Which = 'stage' | 'feature';

/**
 * The two filter chips (CLAUDE.md, "Filters"): stage and feature, each a single-choice menu. A
 * chip shows its value; away from its default it has a × of its own that resets that chip.
 */
export default function FilterBar(props: Props) {
  const { filters, setFilters, menus, speciesName, lang, openPlace, extra, title } = props;
  const [open, setOpen] = useState<Which | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const triggers = useRef<Record<Which, HTMLButtonElement | null>>({ stage: null, feature: null });
  // Place the menu under its chip, before it's painted. It's position: fixed, because the bar
  // scrolls sideways and would clip it; kept inside the window on the right.
  useLayoutEffect(() => {
    const chip = open && triggers.current[open]?.parentElement;
    const el = menu.current;
    if (!chip || !el) return;
    const r = chip.getBoundingClientRect();
    const left = Math.max(
      MENU_GAP_PX,
      Math.min(r.left, window.innerWidth - el.offsetWidth - MENU_GAP_PX),
    );
    const top = r.bottom + MENU_GAP_PX;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.setProperty('--menu-top', `${top}px`);
  }, [open]);

  // Closing: a tap outside the menu and its chip, Esc (before the legend card and the
  // selection: a capturing listener that stops the key there), scrolling the bar, resizing.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const chip = triggers.current[open]?.parentElement;
      if (menu.current?.contains(target) || chip?.contains(target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
      triggers.current[open]?.focus();
    };
    const scroller = bar.current;
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', close);
    scroller?.addEventListener('scroll', close);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', close);
      scroller?.removeEventListener('scroll', close);
    };
  }, [open]);

  if (openPlace) {
    // Same row height as the chips (no map jump); the button sits right above the side panel.
    return (
      <div className="filter-bar page-bar">
        {title}
        <button type="button" className="chip back" onClick={openPlace.onBack}>
          ← {t('back', lang)}
        </button>
        {extra}
      </div>
    );
  }

  const featureLabel = (id: FeatureFilter) =>
    id === 'all'
      ? t('filterAllTypes', lang)
      : id === 'illumination'
        ? t('filterIlluminations', lang)
        : speciesName(id);

  const choose = (f: Filters) => {
    setFilters(f);
    setOpen(null);
  };

  const chip = (which: Which) => {
    const value =
      which === 'stage' ? t(STAGE_LABELS[filters.stage], lang) : featureLabel(filters.feature);
    const active = filters[which] !== DEFAULT_FILTERS[which];
    const resetEnabled = which === 'stage' ? menus.stageResetEnabled : menus.featureResetEnabled;
    const name = t(which === 'stage' ? 'stageFilter' : 'featureFilter', lang);
    return (
      <div className="filter-chip" data-active={active || undefined}>
        <button
          type="button"
          className="filter-trigger"
          ref={(el) => {
            triggers.current[which] = el;
          }}
          aria-haspopup="listbox"
          aria-expanded={open === which}
          aria-label={`${name}: ${value}`}
          onClick={() => setOpen(open === which ? null : which)}
        >
          {value}
          <ChevronIcon />
        </button>
        {active && (
          <button
            type="button"
            className="filter-reset"
            aria-label={`${name}: ${t('clearFilter', lang)}`}
            disabled={!resetEnabled}
            onClick={() => choose({ ...filters, [which]: DEFAULT_FILTERS[which] })}
          >
            <CloseIcon />
          </button>
        )}
      </div>
    );
  };

  const options: { id: string; label: string; enabled: boolean }[] =
    open === 'stage'
      ? menus.stage.map((o) => ({
          id: o.id,
          label: t(STAGE_LABELS[o.id], lang),
          enabled: o.enabled,
        }))
      : open === 'feature'
        ? menus.feature.map((id) => ({ id, label: featureLabel(id), enabled: true }))
        : [];

  return (
    <div className={`filter-bar${open ? ' menu-open' : ''}`} ref={bar}>
      {title}
      <div className="chips" role="group" aria-label={t('filtersLabel', lang)}>
        {chip('stage')}
        {chip('feature')}
      </div>
      {extra}
      {open && (
        <ul
          ref={menu}
          className="filter-menu"
          role="listbox"
          aria-label={t(open === 'stage' ? 'stageFilter' : 'featureFilter', lang)}
        >
          {options.map((o) => {
            const selected = filters[open] === o.id;
            return (
              <li key={o.id} role="option" aria-selected={selected} aria-disabled={!o.enabled}>
                <button
                  type="button"
                  disabled={!o.enabled}
                  onClick={() => choose({ ...filters, [open]: o.id })}
                >
                  {o.label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
