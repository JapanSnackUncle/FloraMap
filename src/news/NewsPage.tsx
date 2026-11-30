import { useEffect } from 'react';
import { AppName } from '../components/Brand';
import { MAP_URL } from '../config';
import { t } from '../i18n';
import { useLang } from '../useLang';

// The news page (CLAUDE.md, "App name, logo and news entry"). A placeholder until the posts
// (data/announcements/) and the page's layout are designed.

export default function NewsPage() {
  const [lang, setLang] = useLang();
  // useLang sets the tab title to the app's name; this page's title leads with お知らせ.
  useEffect(() => {
    document.title = `${t('news', lang)}｜${t('appTitle', lang)}`;
  }, [lang]);
  return (
    <div className="news-page" lang={lang}>
      <header className="filter-bar news-bar">
        <AppName lang={lang} />
        <button
          type="button"
          className="chip lang-toggle"
          onClick={() => setLang(lang === 'ja' ? 'en' : 'ja')}
        >
          {t('switchLang', lang)}
        </button>
      </header>
      <main className="news-main">
        <a className="news-back" href={MAP_URL}>
          ← {t('backToMap', lang)}
        </a>
        <h2>{t('news', lang)}</h2>
        <p>{t('newsComingSoon', lang)}</p>
      </main>
    </div>
  );
}
