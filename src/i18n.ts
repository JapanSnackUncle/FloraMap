// UI strings. Japanese is the default; every key needs both languages.
export type Lang = 'ja' | 'en';

export const strings = {
  appTitle: { ja: '季節どき', en: 'Season Doki' },
  /** The news page (CLAUDE.md, "App name, logo and news entry"): its button and title. */
  news: { ja: 'お知らせ', en: 'News' },
  /** Screen readers: the unread dot on the news button. */
  newsUnread: { ja: '新着あり', en: 'new posts' },
  backToMap: { ja: '地図に戻る', en: 'Back to map' },
  /** The logo's spoken label: it links to the front page. */
  home: { ja: 'トップページ', en: 'Home' },
  /** Front page (placeholder wording: R rewrites it). Its tab title says what the site is. */
  frontTitle: {
    ja: '季節どき｜茨城の花・紅葉・イルミネーション 見頃マップ',
    en: 'Season Doki | Flowers, autumn leaves and illuminations in Ibaraki',
  },
  frontIntro: {
    ja: '茨城の花・紅葉・イルミネーションの“いま”がわかる地図です。',
    en: 'A map of what is blooming, turning and lit up in Ibaraki right now.',
  },
  openMap: { ja: '地図で見る', en: 'Open the map' },
  peakNow: { ja: 'いま見頃', en: 'At peak now' },
  comingSoon: { ja: '準備中', en: 'Coming soon' },
  allNews: { ja: 'お知らせ一覧', en: 'All news' },
  newsComingSoon: { ja: 'お知らせは準備中です。', en: 'News is coming soon.' },
  switchLang: { ja: 'English', en: '日本語' },
  /** Phones: the language button's text, short so the chip row fits 375 px (its spoken label
      stays switchLang). */
  switchLangShort: { ja: 'EN', en: '日本語' },
  filterInSeason: { ja: 'シーズン中', en: 'In season' },
  filterPeak: { ja: '見頃のみ', en: 'Peak only' },
  filterFestivals: { ja: '開催中のイベント', en: 'Events on' },
  filterIlluminations: { ja: 'イルミネーション', en: 'Illuminations' },
  filterAll: { ja: 'すべての時期', en: 'Any time' },
  /** The feature filter's default. */
  filterAllTypes: { ja: 'すべての種類', en: 'All types' },
  /** Screen readers: the two chips' names, and a chip's ×. */
  stageFilter: { ja: '時期', en: 'Stage' },
  featureFilter: { ja: '種類', en: 'Type' },
  clearFilter: { ja: '解除', en: 'Clear' },
  filtersLabel: { ja: '表示する場所', en: 'Places to show' },
  noMatches: { ja: '該当する場所はありません', en: 'No places match' },
  listLabel: { ja: '場所の一覧', en: 'Places' },
  // The places in the visible map area (CLAUDE.md, "List"); English has a singular.
  listCount: { ja: '一覧（{n}か所）', en: 'List ({n} places)' },
  listCountOne: { ja: '一覧（1か所）', en: 'List (1 place)' },
  listEmpty: {
    ja: 'この範囲に該当する場所はありません。地図を動かすか縮小してください。',
    en: 'No matching places here. Move or zoom out the map.',
  },
  closedToday: { ja: '本日休園', en: 'Closed today' },
  // The place page's イベント section (CLAUDE.md, "イベント / Events section").
  events: { ja: 'イベント', en: 'Events' },
  eventOn: { ja: '開催中', en: 'Ongoing' },
  eventUpcoming: { ja: '開催予定', en: 'Upcoming' },
  eventCancelled: { ja: '中止', en: 'Cancelled' },
  cancelledYear: { ja: '{y}年は中止', en: 'Cancelled in {y}' },
  back: { ja: '一覧に戻る', en: 'Back to list' },
  /** Phones: a place page's ← when it was opened from the アイコン説明 tab. */
  backToLegend: { ja: 'アイコン説明に戻る', en: 'Back to legend' },
  /** Phones: closes a place page, or lowers the full list, back to the map (list at peek). */
  close: { ja: '閉じる', en: 'Close' },
  /** Phones: the sheet's grab bar (screen readers; tapping it changes the sheet's height). */
  sheetHandle: { ja: 'パネルの高さを変える', en: 'Resize panel' },
  /** The place photo strip's ‹ › buttons (mouse; phones swipe). */
  photoPrev: { ja: '前の写真', en: 'Previous photo' },
  photoNext: { ja: '次の写真', en: 'Next photo' },
  /** Debug builds only: where a place's photo strip will go. */
  photoPlaceholder: { ja: '場所の写真（仮）', en: 'Place photo (placeholder)' },
  /** A feature's link to the page its shown status came from (its source). */
  latestInfo: { ja: '最新情報', en: 'Updates' },
  /** A feature's official_url: a general page about that planting or illumination. */
  aboutPage: { ja: '紹介ページ', en: 'About' },
  /** A festival's official link (its edition's, else its own): dates, fees, programme. */
  eventInfo: { ja: '開催情報', en: 'Event info' },
  /** An illumination's or festival edition's dates; an illumination's lighting hours. */
  period: { ja: '期間', en: 'Dates' },
  lightingHours: { ja: '点灯時間', en: 'Hours' },
  visitorInfo: { ja: '施設情報', en: 'Visitor info' },
  hours: { ja: '営業時間', en: 'Hours' },
  closedDays: { ja: '休業日', en: 'Closed' },
  fees: { ja: '料金', en: 'Fees' },
  parking: { ja: '駐車場', en: 'Parking' },
  /** CLAUDE.md, "Pets and disabled parking". */
  /** Added to the 駐車場 row from accessible_parking (labels.ts parkingText). */
  accessibleParkingYes: { ja: '障害者用あり', en: 'spaces for disabled visitors' },
  accessibleParkingNo: { ja: '障害者用なし', en: 'no spaces for disabled visitors' },
  pets: { ja: 'ペット', en: 'Pets' },
  petsAllowed: { ja: '可', en: 'Allowed' },
  petsNotAllowed: { ja: '不可', en: 'Not allowed' },
  /** Added to every 不可: facilities open to the public can't refuse assistance dogs (身体障害者補助犬法). */
  petsAssistanceDogs: { ja: '補助犬は可', en: 'assistance dogs welcome' },
  address: { ja: '住所', en: 'Address' },
  /** The address row's link to the place on Google Maps (maps_url). */
  mapLink: { ja: '地図', en: 'Map' },
  /** Read out after every link on the place page (they all open another site in a new tab). */
  opensNewTab: { ja: '（新しいタブで開く）', en: ' (opens in a new tab)' },
  /** A row's detail link (hours_url, fee_url, parking_url, pets_url, closures.source_url). */
  details: { ja: '詳細', en: 'Details' },
  officialSite: { ja: '公式サイト', en: 'Official site' },
  /** A festival's hours (CLAUDE.md, "イベント / Events section"). */
  eventHours: { ja: '開催時間', en: 'Hours' },
  nightEvents: { ja: '夜の催し', en: 'Evening events' },
  outOfSeason: { ja: 'シーズン外', en: 'Out of season' },
  /** The map legend (CLAUDE.md, "Legend"): its button, and its festival dot label. */
  legend: { ja: 'アイコン説明', en: 'Legend' },
  legendFestival: { ja: 'イベント開催中', en: 'Event On' },
  /** Hover text on a group pin: the best place's name and how many more. */
  groupMore: { ja: '{name} +{n}', en: '{name} +{n}' },
  loadError: {
    ja: 'データを読み込めませんでした。再読み込みしてください。',
    en: 'Could not load the data. Please reload.',
  },
} satisfies Record<string, Record<Lang, string>>;

export type StringKey = keyof typeof strings;

export function t(key: StringKey, lang: Lang): string {
  return strings[key][lang];
}

/**
 * The language the app starts in (CLAUDE.md, "Language"): the visitor's own choice from the
 * toggle if one is saved, else Japanese when the device's first language is Japanese
 * (`navigator.languages`, e.g. "ja-JP"), else English. No device language at all: Japanese.
 */
export function initialLang(saved: string | null, deviceLanguages: readonly string[]): Lang {
  if (saved === 'ja' || saved === 'en') return saved;
  const first = deviceLanguages[0];
  if (!first) return 'ja';
  return first.toLowerCase().split('-')[0] === 'ja' ? 'ja' : 'en';
}
