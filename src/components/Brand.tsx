import { t, type Lang } from '../i18n';
import { HOME_URL, NEWS_URL, siteUrl } from '../config';

// The app's name, logo and the way into the news page (CLAUDE.md, "Pages, app name, logo and
// news"). The logo links to the front page on every page.

const LOGO_SRC = siteUrl('/logo/logo-128.webp');

/** Logo and name at the bar's left end (desktop map, front and news pages), linking home. */
export function AppName({ lang }: { lang: Lang }) {
  return (
    <h1 className="app-name">
      <a href={HOME_URL}>
        <img className="app-logo" src={LOGO_SRC} alt="" />
        <span className="app-name-text">{t('appTitle', lang)}</span>
      </a>
    </h1>
  );
}

/** The bar of the front and news pages: logo and name, then the language button. */
export function SiteHeader({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <header className="filter-bar site-bar">
      <AppName lang={lang} />
      <button
        type="button"
        className="chip lang-toggle"
        onClick={() => setLang(lang === 'ja' ? 'en' : 'ja')}
      >
        {t('switchLang', lang)}
      </button>
    </header>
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

/** Phones (map): the round logo button at the left of the chip row; it opens the front page,
    which shows the news headlines, hence the unread dot. */
export function LogoButton({ lang, unread }: { lang: Lang; unread: boolean }) {
  return (
    <a className="logo-button" href={HOME_URL} aria-label={t('home', lang)}>
      <img src={LOGO_SRC} alt="" />
      {unread && <UnreadDot lang={lang} />}
    </a>
  );
}
