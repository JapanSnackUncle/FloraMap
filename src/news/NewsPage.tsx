import { useEffect } from 'react';
import { SiteHeader } from '../components/Brand';
import { MAP_URL } from '../config';
import { t } from '../i18n';
import { useLang } from '../useLang';

// The news page (CLAUDE.md, "News page"). A placeholder until the posts (data/announcements/)
// and the page's layout are designed.

export default function NewsPage() {
  const [lang, setLang] = useLang();
  // useLang sets the tab title to the app's name; this page's title leads with お知らせ.
  useEffect(() => {
    document.title = `${t('news', lang)}｜${t('appTitle', lang)}`;
  }, [lang]);
  return (
    <div className="site-page" lang={lang}>
      <SiteHeader lang={lang} setLang={setLang} />
      <main className="site-main">
        <a className="site-back" href={MAP_URL}>
          ← {t('backToMap', lang)}
        </a>
        <h2>{t('news', lang)}</h2>
        <p>{t('newsComingSoon', lang)}</p>
      </main>
    </div>
  );
}
