import { useEffect } from 'react';
import { SiteHeader } from '../components/Brand';
import { MAP_URL, NEWS_URL } from '../config';
import { t } from '../i18n';
import { useLang } from '../useLang';

// The front page (CLAUDE.md, "Front page"): a placeholder with its sections in order, to be
// filled in Phase 3 (いま見頃 needs real statuses from the pipeline).

export default function FrontPage() {
  const [lang, setLang] = useLang();
  // useLang sets the tab title to the app's name; the front page says what the site is.
  useEffect(() => {
    document.title = t('frontTitle', lang);
  }, [lang]);
  return (
    <div className="site-page" lang={lang}>
      <SiteHeader lang={lang} setLang={setLang} />
      <main className="site-main">
        <p className="front-intro">{t('frontIntro', lang)}</p>
        <a className="front-map-button" href={MAP_URL}>
          {t('openMap', lang)}
        </a>
        <section>
          <h2>{t('peakNow', lang)}</h2>
          <p className="placeholder">{t('comingSoon', lang)}</p>
        </section>
        <section>
          <h2>{t('news', lang)}</h2>
          <p className="placeholder">{t('comingSoon', lang)}</p>
          <a className="site-link" href={NEWS_URL}>
            {t('allNews', lang)} →
          </a>
        </section>
      </main>
    </div>
  );
}
