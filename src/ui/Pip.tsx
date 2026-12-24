// Pip, Ponder's owl, in the headers of the side panel, progress tab and settings page: `owl()` from design/owl.py in its default pose (eyes open, wings down), shapes
// and colours unchanged. test/unit/pip.test.ts compares it with the design. The other states and
// the animations come with #15.

const ORANGE = '#d9822b';
const WING = '#b86a1c';
const BELLY = '#fbead6';
const BEAK = '#f3b63f';
const INK = '#1b1d22';
const BLUSH = '#f29a8a';

/** Decorative: screen readers skip it. `width` in px; the height follows (200 × 220). */
export function Pip({ width }: { width: number }) {
  return (
    <svg className="pip" viewBox="0 0 200 220" width={width} height={width * 1.1} aria-hidden="true">
      <ellipse cx="100" cy="208" rx="52" ry="7" fill="#000" opacity=".08" className="shadow" />
      <g className="owlbody" transform="rotate(0 100 140)">
        <path className="wingL" d="M38 118 Q22 150 46 172 Q52 146 50 120 Z" fill={WING} />
        <path className="wingR" d="M162 118 Q178 150 154 172 Q148 146 150 120 Z" fill={WING} />
        <path d="M58 52 L48 22 L80 44 Z" fill={ORANGE} />
        <path d="M142 52 L152 22 L120 44 Z" fill={ORANGE} />
        <path d="M100 36 C150 36 168 80 166 128 C164 178 136 200 100 200 C64 200 36 178 34 128 C32 80 50 36 100 36 Z" fill={ORANGE} />
        <path d="M100 104 C132 104 146 132 144 158 C142 184 124 194 100 194 C76 194 58 184 56 158 C54 132 68 104 100 104 Z" fill={BELLY} />
        <g fill={ORANGE} opacity=".35">
          <path d="M86 140 q6 6 12 0" />
          <path d="M102 140 q6 6 12 0" />
          <path d="M94 156 q6 6 12 0" />
          <path d="M78 156 q6 6 12 0" />
          <path d="M110 156 q6 6 12 0" />
        </g>
        <ellipse cx="100" cy="88" rx="50" ry="34" fill="#f6e3cb" />
        <g className="eyes">
          <circle cx="78" cy="88" r="17" fill="#fff" />
          <circle cx="122" cy="88" r="17" fill="#fff" />
          <circle className="pupil" cx="81" cy="90" r="8.5" fill={INK} />
          <circle className="pupil" cx="125" cy="90" r="8.5" fill={INK} />
          <circle cx="84" cy="86" r="2.6" fill="#fff" />
          <circle cx="128" cy="86" r="2.6" fill="#fff" />
        </g>
        <ellipse cx="62" cy="108" rx="8" ry="4.5" fill={BLUSH} opacity=".7" />
        <ellipse cx="138" cy="108" rx="8" ry="4.5" fill={BLUSH} opacity=".7" />
        <path d="M92 104 L108 104 L100 117 Z" fill={BEAK} />
        <g fill={BEAK}>
          <ellipse cx="84" cy="200" rx="9" ry="5" />
          <ellipse cx="116" cy="200" rx="9" ry="5" />
        </g>
      </g>
    </svg>
  );
}
