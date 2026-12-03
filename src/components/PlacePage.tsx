import type { CSSProperties, ReactNode } from 'react';
import { t, type Lang } from '../i18n';
import { featureName, fullAddress, parkingText, petsText, placeName } from '../labels';
import type { PublicSource, Species } from '../lib/schema';
import { OUT_OF_SEASON, RING_COLORS, type FeatureState, type PlaceStatus } from '../lib/status';
import { hoursText, periodText, rowText, usualWindowText } from '../listText';
import StageTag from './StageTag';
import StatusLine from './StatusLine';
import { DEBUG } from '../debugDate';
import { HEADER_ASPECT } from '../lib/photos';
import { seasonLabel } from '../lib/dates';
import { socialPlatform } from '../lib/social';
import { featurePhoto } from '../pins';
import { PhotoStrip } from './PhotoStrip';
import { BackIcon, CloseIcon } from './Icons';

interface Props {
  ps: PlaceStatus;
  species: Species[];
  sources: PublicSource[];
  today: string;
  lang: Lang;
  /** Phones: ← in the name row (一覧に戻る), when there's a list to go back to. */
  onBack?: () => void;
  /** ←'s spoken label (phones: 一覧に戻る or アイコン説明に戻る). */
  backLabel?: string;
  /** Phones: × in the name row (閉じる: back to the map). */
  onClose?: () => void;
}

/** English when R has translated it, else the Japanese (CLAUDE.md, "Bilingual fields"). */
const pick = (lang: Lang, ja?: string, en?: string) => (lang === 'en' && en) || ja;

const isOff = (s: FeatureState) =>
  s.type === 'illumination' ? s.state === 'off' : s.level === OUT_OF_SEASON;

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/**
 * Every link on the page goes to another site and opens in a new tab. No ↗ or icon (CLAUDE.md,
 * "Place page": every link here leaves, so a mark would tell nothing apart); screen readers hear
 * that it opens a new tab instead.
 */
function ExternalLink({
  url,
  label,
  lang,
  className,
}: {
  url: string;
  label: string;
  lang: Lang;
  className?: string;
}) {
  return (
    <a className={className} href={url} target="_blank" rel="noreferrer">
      {label}
      <span className="visually-hidden">{t('opensNewTab', lang)}</span>
    </a>
  );
}

/**
 * Links on one row: official pages by `label` (else their site's name), then social media
 * accounts by their platform's (CLAUDE.md, "Social media").
 */
function Links({
  urls = [],
  social = [],
  label,
  lang,
}: {
  urls?: string[];
  social?: string[];
  label?: string;
  lang: Lang;
}) {
  const links = [
    ...urls.map((u) => ({ url: u, label: label ?? host(u) })),
    ...social.map((u) => ({ url: u, label: socialPlatform(u) ?? host(u) })),
  ];
  if (!links.length) return null;
  return (
    <span className="page-links">
      {links.map((l) => (
        <ExternalLink key={l.url} url={l.url} label={l.label} lang={lang} />
      ))}
    </span>
  );
}

/** A feature's links on one row: 最新情報 (a planting's source), then 紹介ページ (a planting's
 *  official_url; an illumination's active edition's, else the illumination's). A source that is
 *  also the official URL is shown once, as 紹介ページ. Then an illumination's social media, by
 *  platform. */
function FeatureLinks({
  sourceUrl,
  officialUrl,
  social = [],
  lang,
}: {
  sourceUrl?: string;
  officialUrl?: string;
  social?: string[];
  lang: Lang;
}) {
  const links = [
    ...(sourceUrl && sourceUrl !== officialUrl
      ? [{ url: sourceUrl, label: t('latestInfo', lang) }]
      : []),
    ...(officialUrl ? [{ url: officialUrl, label: t('aboutPage', lang) }] : []),
    ...social.map((u) => ({ url: u, label: socialPlatform(u) ?? host(u) })),
  ];
  if (!links.length) return null;
  return (
    <span className="page-links">
      {links.map((l) => (
        <ExternalLink key={l.url} url={l.url} label={l.label} lang={lang} />
      ))}
    </span>
  );
}

const EVENT_TAG = {
  on: 'eventOn',
  upcoming: 'eventUpcoming',
  cancelled: 'eventCancelled',
} as const;

/**
 * A row's text, then a link: 詳細 to the page with the full terms (CLAUDE.md, "Detail links"),
 * or `label` (地図 on the address row). The link alone when there's no text; null when neither,
 * so `Info` drops the row. A function, not a component: an element is never empty, so `Info`
 * would keep a blank row.
 */
function withDetails(
  text: string | undefined,
  url: string | undefined,
  lang: Lang,
  label = t('details', lang),
): ReactNode {
  if (!text && !url) return null;
  return (
    <>
      {text}
      {/* A plain space, not a margin: dropped where the link wraps to a new line, so it starts
          flush with the text above. */}
      {text && url ? ' ' : null}
      {url && <ExternalLink className="detail-link" url={url} label={label} lang={lang} />}
    </>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function Feature({ s, ps, species, sources, today, lang }: Props & { s: FeatureState }) {
  const status = rowText(s, today, lang);
  const planting = s.type === 'planting' ? ps.place.plantings.find((p) => p.id === s.id) : null;
  const il = s.type === 'illumination' ? ps.place.illuminations.find((x) => x.id === s.id) : null;
  // The usual window as an extra line, when the status line is about something else.
  const usual =
    s.type === 'planting' && s.window && s.basis !== 'usual-window' && s.basis !== 'off-season'
      ? usualWindowText(s.window, lang)
      : '';
  const edition =
    s.type === 'illumination' ? il?.editions.find((e) => e.from && e.from === s.from) : undefined;
  // 最新情報 goes with the status line it backs: a planting's report or forecast row.
  // Illuminations have no 最新情報, only 紹介ページ (below).
  const source =
    s.type === 'planting' && s.report?.source_id
      ? sources.find((x) => x.id === s.report!.source_id)
      : undefined;
  // An illumination's 紹介ページ: the active edition's official_url (this season's cancelled
  // edition, or the announced one shown; never last season's borrowed dates, which match no
  // edition here), else the illumination's own. Never its source.
  const activeEdition =
    s.type === 'illumination' && s.cancelled
      ? il?.editions.find((e) => e.cancelled && e.season === seasonLabel(today))
      : edition?.dates_announced
        ? edition
        : undefined;
  const aboutUrl = il ? (activeEdition?.official_url ?? il.official_url) : planting?.official_url;
  const fee = pick(lang, edition?.fee_ja, edition?.fee_en);
  const hasFee = Boolean(fee || edition?.fee_url);
  // An announced illumination shows its dates and hours as rows, the same from the lead-up to the
  // last night; a placeholder or cancelled season keeps its one-line status.
  const dated =
    s.type === 'illumination' && s.state !== 'off' && s.confirmed && s.from && s.to
      ? { from: s.from, to: s.to, hours: s.hours }
      : null;
  return (
    <li className="page-feature">
      <img
        alt=""
        src={featurePhoto(s, ps)}
        className={`feature-photo${isOff(s) ? ' photo-grey' : ''}`}
      />
      <span className="feature-body">
        <span className="list-feature">
          <strong>{featureName(s, ps, species, lang)}</strong>
          {/* No tag under シーズン外: the heading already says it. */}
          {!isOff(s) && <StageTag s={s} lang={lang} />}
        </span>
        {dated ? (
          <dl className="page-info">
            <Info label={t('period', lang)}>{periodText(dated.from, dated.to, lang)}</Info>
            <Info label={t('lightingHours', lang)}>
              {hoursText(dated.hours, dated.from, dated.to, lang)}
            </Info>
            <Info label={t('fees', lang)}>{withDetails(fee, edition?.fee_url, lang)}</Info>
          </dl>
        ) : (
          <>
            <StatusLine status={status} />
            {usual && <span className="list-status">{usual}</span>}
            {hasFee && (
              <span className="list-status">
                {t('fees', lang)}: {withDetails(fee, edition?.fee_url, lang)}
              </span>
            )}
          </>
        )}
        {/* An official URL that is also the source is shown once, as 紹介ページ. */}
        <FeatureLinks
          sourceUrl={source?.url}
          officialUrl={aboutUrl}
          social={il?.social_urls}
          lang={lang}
        />
      </span>
    </li>
  );
}

/** The place page (CLAUDE.md, "Place page"): status first, practical info, シーズン外 last. */
export default function PlacePage(props: Props) {
  const { ps, lang, onBack, onClose } = props;
  const p = ps.place;
  const current = ps.features.filter((s) => !isOff(s));
  const off = ps.features.filter(isOff);
  return (
    <aside className="place-page" aria-label={placeName(ps, lang)}>
      {/* data-peek: a phone's sheet at peek height shows only this header (name, 本日休園). */}
      <header className="page-head" data-peek="">
        <div className="page-title">
          {onBack && (
            <button
              type="button"
              className="icon-btn"
              aria-label={props.backLabel ?? t('back', lang)}
              onClick={onBack}
            >
              <BackIcon />
            </button>
          )}
          <h2>
            {placeName(ps, lang)}
            {ps.closed && <span className="pill-closed">{t('closedToday', lang)}</span>}
          </h2>
          {onClose && (
            <button
              type="button"
              className="icon-btn close"
              aria-label={t('close', lang)}
              onClick={onClose}
            >
              <CloseIcon />
            </button>
          )}
        </div>
        {/* English mode: the Japanese name, to match signs or type into a navigation app. */}
        {lang === 'en' && p.name_en && <p className="page-sub">{p.name_ja}</p>}
      </header>

      {/* Photo strip: only photos taken at this place, never a species close-up. Below the
          name, so the name alone fills a phone's peek. Keyed by place so a new place starts at
          its first photo. Debug builds show where it will go. */}
      {p.photos?.length ? (
        <PhotoStrip key={p.id} photos={p.photos} lang={lang} />
      ) : (
        DEBUG && (
          <figure className="page-photo">
            <div className="photo-placeholder" style={{ aspectRatio: HEADER_ASPECT }}>
              {t('photoPlaceholder', lang)}
            </div>
          </figure>
        )
      )}

      {/* Everything not シーズン外 (まもなく included), under the same name as the default
          filter. The page's main section, so its heading stands out from the others. */}
      {current.length > 0 && (
        <section>
          <h3 className="main-heading">{t('filterInSeason', lang)}</h3>
          <ul className="page-features">
            {current.map((s) => (
              <Feature key={s.id} s={s} {...props} />
            ))}
          </ul>
        </section>
      )}

      {/* イベント: 開催中, 開催予定, 中止 (CLAUDE.md, "イベント / Events section"). A cancelled
          festival shows only its name, tag, year line and links: fees and the rest describe an
          event that isn't happening. */}
      {ps.events.length > 0 && (
        <section>
          <h3>{t('events', lang)}</h3>
          <ul className="page-features">
            {ps.events.map((e) => {
              const { festival: f, status, from, to, year, url } = e;
              return (
                <li key={f.id} className="page-feature no-photo">
                  <span className={`list-fest${status === 'on' ? ' on' : ''}`}>
                    <strong>{pick(lang, f.name_ja, f.name_en)}</strong>
                    <span
                      className={`stage-tag ${status === 'upcoming' ? 'muted' : `event-${status}`}`}
                      // 開催予定 looks like 開花前: the empty ring's grey, as StageTag's muted pill
                      style={
                        status === 'upcoming'
                          ? ({ '--stage': RING_COLORS.track } as CSSProperties)
                          : undefined
                      }
                    >
                      {t(EVENT_TAG[status], lang)}
                    </span>
                  </span>
                  {status === 'cancelled' ? (
                    <span className="list-status">
                      {t('cancelledYear', lang).replace('{y}', String(year))}
                    </span>
                  ) : (
                    <>
                      <dl className="page-info">
                        <Info label={t('period', lang)}>
                          {from && to ? periodText(from, to, lang) : null}
                        </Info>
                        <Info label={t('eventHours', lang)}>
                          {pick(lang, e.hours_ja, e.hours_en)}
                        </Info>
                        <Info label={t('fees', lang)}>
                          {withDetails(pick(lang, e.fee_ja, e.fee_en), e.fee_url, lang)}
                        </Info>
                        <Info label={t('parking', lang)}>
                          {withDetails(pick(lang, e.parking_ja, e.parking_en), e.parking_url, lang)}
                        </Info>
                        <Info label={t('nightEvents', lang)}>
                          {pick(lang, e.night_events_ja, e.night_events_en)}
                        </Info>
                      </dl>
                    </>
                  )}
                  <Links
                    urls={url ? [url] : []}
                    social={f.social_urls}
                    label={t('eventInfo', lang)}
                    lang={lang}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section>
        <h3>{t('visitorInfo', lang)}</h3>
        <dl className="page-info">
          <Info label={t('hours', lang)}>
            {withDetails(pick(lang, p.hours_ja, p.hours_en), p.hours_url, lang)}
          </Info>
          <Info label={t('closedDays', lang)}>
            {withDetails(pick(lang, p.closed_ja, p.closed_en), p.closures?.source_url, lang)}
          </Info>
          <Info label={t('fees', lang)}>
            {withDetails(pick(lang, p.fee_ja, p.fee_en), p.fee_url, lang)}
          </Info>
          {/* Getting there: the address with its 地図 link, then parking. name_kana stays in
              places.json for search, but isn't shown. */}
          <Info label={t('address', lang)}>
            {withDetails(fullAddress(p), p.maps_url, lang, t('mapLink', lang))}
          </Info>
          <Info label={t('parking', lang)}>
            {withDetails(parkingText(p, lang), p.parking_url, lang)}
          </Info>
          <Info label={t('pets', lang)}>
            {p.pets ? withDetails(petsText(p, lang), p.pets_url, lang) : null}
          </Info>
        </dl>
        {/* The place's links on one line, like a festival's 開催情報 row: 公式サイト, then its
            social media by platform. */}
        {(p.official_url || p.social_urls?.length) && (
          <div className="info-links">
            <Links
              urls={p.official_url ? [p.official_url] : []}
              social={p.social_urls}
              label={t('officialSite', lang)}
              lang={lang}
            />
          </div>
        )}
      </section>

      {off.length > 0 && (
        <section>
          <h3>{t('outOfSeason', lang)}</h3>
          <ul className="page-features">
            {off.map((s) => (
              <Feature key={s.id} s={s} {...props} />
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
