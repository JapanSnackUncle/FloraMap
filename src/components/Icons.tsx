// Icon-button glyphs drawn as SVG, not text: a text × or ← sits at a different height in each
// system font (Hiragino on iPhones, Yu Gothic on Windows), so the same CSS placed it differently.
// Size and colour come from the button (.icon-btn: font-size, color).

const svgProps = {
  width: '1em',
  height: '1em',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

/** × (閉じる). */
export function CloseIcon() {
  return (
    <svg {...svgProps}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/** ← (戻る). */
export function BackIcon() {
  return (
    <svg {...svgProps}>
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
}

/** ▾ (a chip that opens a menu). */
export function ChevronIcon() {
  return (
    <svg {...svgProps}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}
