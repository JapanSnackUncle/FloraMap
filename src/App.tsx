import { useEffect, useMemo, useState } from 'react';
import { AppName, LogoButton, NewsLink } from './components/Brand';
import DebugBar from './components/DebugBar';
import DebugPanel from './components/DebugPanel';
import FilterBar from './components/FilterBar';
import { CloseIcon } from './components/Icons';
import LegendTab, { LegendDock } from './components/Legend';
import MapView, { type ViewBounds } from './components/MapView';
import PlaceList from './components/PlaceList';
import PlacePage from './components/PlacePage';
import Sheet, { type Snap } from './components/Sheet';
import { PHONE_PIN, PIN, SHEET_TOP_PX } from './config';
import { useData } from './data';
import { DEBUG, useAppDate } from './debugDate';
import { t } from './i18n';
import {
  DEFAULT_FILTERS,
  LOOSEST_FILTERS,
  filterMenus,
  passesFilters,
  pinForFilters,
  placeStatus,
  type Filters,
} from './lib/status';
import { legendRows } from './legend';
import { ILLUMINATION_SPECIES } from './lib/photos';
import { listCountText, listedPlaces } from './listText';
import { pinStyle } from './pins';
import { OPENED_WITH_PLACE, useSelectedPlace } from './selectedPlace';
import { useIsPhone } from './usePhone';
import { useLang } from './useLang';

/** The news page's unread dot: off until there are posts to compare (CLAUDE.md, "Unread dot"). */
const NEWS_UNREAD = false;

/** Sheet heights: a place page uses peek, half and full; the list skips half (it's for
 *  browsing); the legend rests at its own height (fit, up to half) instead of half. */
const ALL_SNAPS: readonly Snap[] = ['peek', 'half', 'full'];
const LIST_SNAPS: readonly Snap[] = ['peek', 'full'];
const LEGEND_SNAPS: readonly Snap[] = ['peek', 'fit', 'full'];

/** Phones: the sheet's two tabs on its count line (CLAUDE.md, "Legend"). */
type Tab = 'list' | 'legend';

export default function App() {
  const [lang, setLang] = useLang();
  const { data, error } = useData();
  const { date, isOverride, setDate } = useAppDate();
  // Debug only: the Why panel takes the list's place while it's open.
  const [panelOpen, setPanelOpen] = useState(false);
  const [bounds, setBounds] = useState<ViewBounds | null>(null);
  const [focus, setFocus] = useState<{ lng: number; lat: number; n: number } | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const { selected, open, close } = useSelectedPlace();
  const phone = useIsPhone();
  // The legend (CLAUDE.md, "Legend"). Desktop: a card over the map, open when the page loads.
  // Phones: the アイコン説明 tab in the sheet; `tab` is the last tab opened (underlined even at peek).
  const [cardOpen, setCardOpen] = useState(true);
  const [tab, setTab] = useState<Tab>('list');

  // Phones (CLAUDE.md, "Phone layout"): the sheet starts at peek, or at half for a place link.
  // Opening a place raises it to half and remembers the tab's height (`listSnap`). Closing: ×
  // and a map tap go to peek; ← goes back to that tab and height; Back and Esc too, unless the
  // page was lowered to peek: then peek. The tab stays as it was throughout.
  const [snap, setSnap] = useState<Snap>(OPENED_WITH_PLACE ? 'half' : 'peek');
  const [listSnap, setListSnap] = useState<Snap>('peek');
  const [prevSelected, setPrevSelected] = useState(selected);
  // Set by a header button just before it closes the page.
  const [closeTarget, setCloseTarget] = useState<Snap | null>(null);
  if (selected !== prevSelected) {
    setPrevSelected(selected);
    if (selected && !prevSelected) setListSnap(snap);
    setSnap(selected ? 'half' : (closeTarget ?? (snap === 'peek' ? 'peek' : listSnap)));
    setCloseTarget(null);
  }
  const closeTo = (to: Snap) => {
    if (!selected) return;
    setCloseTarget(to);
    close();
  };
  // The sheet's height at rest, so "centre" on the map means the part above it.
  const [sheetH, setSheetH] = useState(0);

  // Every place's status on `date`: the single source for pins, list and place page.
  const statuses = useMemo(
    () => (data ? data.places.map((p) => placeStatus(p, data.festivals, date)) : []),
    [data, date],
  );
  const selectedStatus = statuses.find((ps) => ps.place.id === selected) ?? null;

  // A shared link to a place the filters hide opens with both at their loosest (すべての時期,
  // すべての種類; CLAUDE.md). Checked
  // once, as soon as the statuses exist (state adjusted during render, React's pattern for this).
  const [linkChecked, setLinkChecked] = useState(false);
  if (!linkChecked && statuses.length) {
    setLinkChecked(true);
    const ps = statuses.find((x) => x.place.id === OPENED_WITH_PLACE);
    if (ps && !passesFilters(ps, filters)) setFilters(LOOSEST_FILTERS);
  }

  // What the map shows: places that pass the filters, each fronted by the filters' pin. The open
  // place always keeps its pin.
  const visible = useMemo(
    () =>
      statuses
        .filter((ps) => passesFilters(ps, filters) || ps.place.id === selected)
        .map((ps) => ({ ...ps, pin: pinForFilters(ps, filters) })),
    [statuses, filters, selected],
  );

  // The legend's rows: from the places passing the filters, with their pin (not only those
  // on screen). Its photos: each species' pin close-up, as on the map.
  const legendRowSet = useMemo(
    () =>
      legendRows(
        statuses
          .filter((ps) => passesFilters(ps, filters))
          .map((ps) => ({ pin: pinForFilters(ps, filters), festivals: ps.festivals })),
      ),
    [statuses, filters],
  );
  // The chips' menus: what each offers given the other, over all places.
  const menus = useMemo(() => filterMenus(statuses, filters), [statuses, filters]);
  const speciesName = (id: string) => {
    const sp = data?.species.find((x) => x.id === id);
    return (lang === 'en' ? sp?.name_en : sp?.name_ja) ?? sp?.name_ja ?? id;
  };
  const pinSrc = useMemo(() => {
    const out: Record<string, string> = {};
    for (const p of data?.places ?? []) {
      for (const pl of p.plantings) if (pl.pin_src) out[pl.species] ??= pl.pin_src;
      for (const il of p.illuminations) if (il.pin_src) out[ILLUMINATION_SPECIES] ??= il.pin_src;
    }
    return out;
  }, [data]);

  // No rows (nothing passes the filters): no アイコン説明 button or tab. A legend tab that loses its rows
  // while open gives way to the list at peek.
  const hasLegend = legendRowSet.size > 0;
  if (tab === 'legend' && !hasLegend && statuses.length) {
    setTab('list');
    if (!selected) setSnap('peek');
  }
  // Esc closes the desktop card first, then the place page.
  const cardShown = !phone && cardOpen && hasLegend;
  useEffect(() => {
    if (!selected && !cardShown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (cardShown) setCardOpen(false);
      else close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, close, cardShown]);

  // Phones: tapping a tab. The underlined tab above peek lowers the sheet to peek. Otherwise
  // 一覧 opens the list at full, and アイコン説明 the legend at its own height (full when the list was).
  const tapTab = (to: Tab) => {
    if (to === tab && snap !== 'peek') return setSnap('peek');
    setTab(to);
    setSnap(to === 'list' || snap === 'full' ? 'full' : 'fit');
  };

  // Debug panel only: fly to a place. Opening a place never moves the map.
  const flyTo = (id: string) => {
    const p = data?.places.find((x) => x.id === id);
    if (p) setFocus((f) => ({ lng: p.lng, lat: p.lat, n: (f?.n ?? 0) + 1 }));
  };

  const linkPlace = data?.places.find((p) => p.id === OPENED_WITH_PLACE);

  const debugOpen = DEBUG && panelOpen;
  // A height the content doesn't use shows as full (closing the debug panel at half, say).
  const sheetSnaps =
    selectedStatus || debugOpen ? ALL_SNAPS : tab === 'legend' ? LEGEND_SNAPS : LIST_SNAPS;
  const sheetSnap = sheetSnaps.includes(snap) ? snap : 'full';

  // Phones: closing buttons. A place page has × (閉じる: back to the map, the tab at peek) in its
  // name row, and ← when it was opened while the sheet was above peek: back to that tab and
  // height, its spoken label saying which (at peek the sheet shows no rows, so a page opened then
  // came from a pin or a link). The tab row has the same × whenever the sheet is above peek.
  const pageActions =
    phone && !debugOpen
      ? {
          onBack: listSnap !== 'peek' ? () => closeTo(listSnap) : undefined,
          backLabel: t(tab === 'legend' ? 'backToLegend' : 'back', lang),
          onClose: () => closeTo('peek'),
        }
      : {};
  const listCount = listCountText(listedPlaces(visible, bounds).length, lang);
  // data-peek: a phone's sheet at peek shows down to here (grab bar and this row).
  const tabRow = (
    <div className="list-count sheet-tabs" data-peek="" role="tablist">
      <button
        type="button"
        role="tab"
        className="sheet-tab"
        aria-selected={tab === 'list'}
        onClick={() => tapTab('list')}
      >
        {listCount}
      </button>
      {hasLegend && (
        <button
          type="button"
          role="tab"
          className="sheet-tab"
          aria-selected={tab === 'legend'}
          onClick={() => tapTab('legend')}
        >
          {t('legend', lang)}
        </button>
      )}
      {sheetSnap !== 'peek' && (
        <button
          type="button"
          className="icon-btn close"
          aria-label={t('close', lang)}
          onClick={() => setSnap('peek')}
        >
          <CloseIcon />
        </button>
      )}
    </div>
  );

  const panel =
    data &&
    (debugOpen ? (
      <DebugPanel statuses={statuses} species={data.species} lang={lang} onSelect={flyTo} />
    ) : selectedStatus ? (
      <PlacePage
        ps={selectedStatus}
        species={data.species}
        sources={data.sources}
        today={date}
        lang={lang}
        {...pageActions}
      />
    ) : phone && tab === 'legend' ? (
      <LegendTab rows={legendRowSet} pinSrc={pinSrc} lang={lang} head={tabRow} />
    ) : (
      <PlaceList
        places={visible}
        bounds={bounds}
        species={data.species}
        today={date}
        lang={lang}
        onSelect={open}
        head={phone ? tabRow : undefined}
      />
    ));

  const langToggle = (
    <button
      type="button"
      className="chip lang-toggle"
      onClick={() => setLang(lang === 'ja' ? 'en' : 'ja')}
      aria-label={phone ? t('switchLang', lang) : undefined}
    >
      {t(phone ? 'switchLangShort' : 'switchLang', lang)}
    </button>
  );

  return (
    <div
      className={`app${phone ? ' phone' : ''}`}
      lang={lang}
      style={pinStyle(phone ? PHONE_PIN : PIN)}
    >
      {/* No title bar: on desktop the filter row (with the app's name, お知らせ and the language
          button) is the only bar; phones have the logo button at the left of the chips. */}
      {DEBUG && (
        <DebugBar
          date={date}
          isOverride={isOverride}
          setDate={setDate}
          panelOpen={panelOpen}
          setPanelOpen={setPanelOpen}
          compact={phone}
        />
      )}
      {error && <p className="load-error">{t('loadError', lang)}</p>}
      {!phone && (
        <FilterBar
          filters={filters}
          setFilters={setFilters}
          menus={menus}
          speciesName={speciesName}
          lang={lang}
          openPlace={selectedStatus ? { onBack: close } : null}
          extra={
            <>
              <NewsLink lang={lang} unread={NEWS_UNREAD} />
              {langToggle}
            </>
          }
          title={<AppName lang={lang} />}
        />
      )}
      <div className="main">
        {/* Desktop: side panel on the left, like Google Maps. */}
        {!phone && panel}
        <div className="map-area">
          {/* Starts at once, loading tiles while places.json downloads; its pins appear when the
              data arrives. Only a shared place link waits for the data, to open centred on
              its place. */}
          {(data || !OPENED_WITH_PLACE) && (
            <MapView
              statuses={visible}
              lang={lang}
              focus={focus}
              onViewChange={setBounds}
              selectedId={selected}
              onPinClick={open}
              onEmptyClick={() => (selected ? closeTo('peek') : setSnap('peek'))}
              initialCenter={linkPlace ? { lng: linkPlace.lng, lat: linkPlace.lat } : null}
              insets={phone ? { top: SHEET_TOP_PX, bottom: sheetH } : null}
              phone={phone}
            />
          )}
          {/* Desktop: the アイコン説明 button with the legend card growing out of it (phones: a tab). */}
          {data && hasLegend && !phone && (
            <LegendDock
              rows={legendRowSet}
              pinSrc={pinSrc}
              lang={lang}
              open={cardOpen}
              onToggle={() => setCardOpen((o) => !o)}
            />
          )}
          {data && visible.length === 0 && (
            <p className="map-notice">
              {t('noMatches', lang)}{' '}
              <button
                type="button"
                className="chip"
                onClick={() => setFilters({ ...filters, stage: 'all' })}
              >
                {t('filterAll', lang)}
              </button>
            </p>
          )}
        </div>
        {/* Phones: chips float over the map (hidden while a place page is open) and the list or
            place page sits in a bottom sheet. */}
        {phone && !selectedStatus && (
          <FilterBar
            filters={filters}
            setFilters={setFilters}
            menus={menus}
            speciesName={speciesName}
            lang={lang}
            extra={langToggle}
            title={<LogoButton lang={lang} unread={NEWS_UNREAD} />}
          />
        )}
        {phone && panel && (
          <Sheet
            snap={sheetSnap}
            onSnap={setSnap}
            snaps={sheetSnaps}
            onRest={setSheetH}
            handleLabel={t('sheetHandle', lang)}
            contentKey={debugOpen ? 'debug' : (selected ?? tab)}
          >
            {panel}
          </Sheet>
        )}
      </div>
    </div>
  );
}
