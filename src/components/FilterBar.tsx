import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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

/** How much of its last row a menu too long for the space shows: ¾ keeps the label visible
    through the bottom fade (--menu-fade in styles.css), so it reads as "more below". */
const MENU_CUT_ROW = 0.75;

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
  /** At the row's left end: the app's name and logo (desktop), the logo button (phones). */
  title?: ReactNode;
}

type Which = 'stage' | 'feature';

/** Marks on the menu's frame whether its list has more above and below (styles.css draws the
    fades). */
function showFades(frame: HTMLElement, list: HTMLElement) {
  const below = list.scrollHeight - list.clientHeight - list.scrollTop;
  frame.toggleAttribute('data-more-above', list.scrollTop > 1);
  frame.toggleAttribute('data-more-below', below > 1);
}

/**
 * The two filter chips (CLAUDE.md, "Filters"): stage and feature, each a single-choice menu. A
 * chip shows its value; away from its default it has a × of its own that resets that chip.
 */
export default function FilterBar(props: Props) {
  const { filters, setFilters, menus, speciesName, lang, openPlace, extra, title } = props;
  const [open, setOpen] = useState<Which | null>(null);
  const bar = useRef<HTMLDivElement | null>(null);
  // The open menu is drawn into the bar's parent, not the bar: the bar scrolls sideways when the
  // chips don't fit, and iOS clips a fixed element inside a scroller to the scroller's box (the
  // menu showed as nothing). The parent also carries --sheet-peek on phones (set by Sheet).
  const [menuHost, setMenuHost] = useState<HTMLElement | null>(null);
  const barRef = useCallback((el: HTMLDivElement | null) => {
    bar.current = el;
    setMenuHost(el?.parentElement ?? null);
  }, []);
  // The menu is a frame (placed, rounded, holding the fades) around a scrolling list. The fades
  // are the frame's own children laid over the list: sticky ones inside the list didn't draw on
  // iOS.
  const menu = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const triggers = useRef<Record<Which, HTMLButtonElement | null>>({ stage: null, feature: null });
  // Place the menu under its chip, before it's painted. It's position: fixed, because the bar
  // scrolls sideways and would clip it; kept inside the window on the right.
  useLayoutEffect(() => {
    const chip = open && triggers.current[open]?.parentElement;
    const el = menu.current;
    const ul = list.current;
    if (!chip || !el || !ul) return;
    const r = chip.getBoundingClientRect();
    const left = Math.max(
      MENU_GAP_PX,
      Math.min(r.left, window.innerWidth - el.offsetWidth - MENU_GAP_PX),
    );
    const top = r.bottom + MENU_GAP_PX;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.setProperty('--menu-top', `${top}px`);
    // A menu too long for the space ends partway through a row (MENU_CUT_ROW), so it reads as
    // "more below" (CSS max-height gives the space; this only ever shortens it).
    ul.style.maxHeight = ''; // switching chips reuses the element: measure from the CSS limit
    if (ul.scrollHeight > ul.clientHeight) {
      const row = ul.querySelector('li')?.offsetHeight ?? 0;
      const padTop = parseFloat(getComputedStyle(ul).paddingTop);
      const rows = Math.floor((ul.clientHeight - padTop) / row - MENU_CUT_ROW);
      if (row > 0 && rows >= 1) ul.style.maxHeight = `${padTop + (rows + MENU_CUT_ROW) * row}px`;
    }
    showFades(el, ul);
  }, [open]);

  // The fades at the menu's top and bottom edges show while there's more to scroll that way.
  useEffect(() => {
    const el = menu.current;
    const ul = list.current;
    if (!open || !el || !ul) return;
    const onScroll = () => showFades(el, ul);
    ul.addEventListener('scroll', onScroll, { passive: true });
    return () => ul.removeEventListener('scroll', onScroll);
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
    <div className="filter-bar" ref={barRef}>
      {title}
      <div className="chips" role="group" aria-label={t('filtersLabel', lang)}>
        {chip('stage')}
        {chip('feature')}
      </div>
      {extra}
      {open &&
        menuHost &&
        createPortal(
          <div ref={menu} className="filter-menu">
            <ul
              ref={list}
              className="filter-menu-list"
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
            <div className="menu-fade top" aria-hidden="true" />
            <div className="menu-fade bottom" aria-hidden="true" />
          </div>,
          menuHost,
        )}
    </div>
  );
}
