import { t, type Lang } from '../i18n';
import { NEWS_URL, siteUrl } from '../config';

// The app's name, logo and the way into the news page (CLAUDE.md, "App name, logo and news
// entry").

const LOGO_SRC = siteUrl('/logo/logo-128.webp');

/** Desktop: logo and name at the bar's left end (not a link). */
export function AppName({ lang }: { lang: Lang }) {
  return (
    <h1 className="app-name">
      <img className="app-logo" src={LOGO_SRC} alt="" />
      <span className="app-name-text">{t('appTitle', lang)}</span>
    </h1>
  );
}

/** The red unread dot (no unread logic until posts exist: `unread` is false for now). */
function UnreadDot({ lang }: { lang: Lang }) {
  return (
    <span className="unread-dot">
      <span className="visually-hidden">{t('newsUnread', lang)}</span>
    </span>
  );
}

/** Desktop: the labelled お知らせ button, left of the language button. */
export function NewsLink({ lang, unread }: { lang: Lang; unread: boolean }) {
  return (
    <a className="chip news-link" href={NEWS_URL}>
      {t('news', lang)}
      {unread && <UnreadDot lang={lang} />}
    </a>
  );
}

/** Phones: the round logo button at the left of the chip row; it opens the news page. */
export function LogoButton({ lang, unread }: { lang: Lang; unread: boolean }) {
  return (
    <a className="logo-button" href={NEWS_URL} aria-label={t('news', lang)}>
      <img src={LOGO_SRC} alt="" />
      {unread && <UnreadDot lang={lang} />}
    </a>
  );
}
