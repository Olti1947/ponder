// Pip, Ponder's owl: `owl()` and `STATES` from design/owl.py, shapes and colours unchanged.
// test/unit/pip.test.ts compares every state with the design. Animations: pip.css.

import type { PipState } from './pipState';
import './pip.css';

const ORANGE = '#d9822b';
const WING = '#b86a1c';
const BELLY = '#fbead6';
const BEAK = '#f3b63f';
const INK = '#1b1d22';
const BLUSH = '#f29a8a';
const FONT = 'Inter,sans-serif';

/** Where each eye looks: the pupils and their highlights, for the left eye (the right is 44 further). */
const LOOK = {
  open: { x: 81, y: 90, hx: 84, hy: 86 },
  side: { x: 70, y: 92, hx: 72, hy: 88 },
  up: { x: 84, y: 79, hx: 86, hy: 76 },
};

function Eyes({ look }: { look: keyof typeof LOOK }) {
  const { x, y, hx, hy } = LOOK[look];
  // Only the default pose names its pupils in the design.
  const pupil = look === 'open' ? 'pupil' : undefined;
  return (
    <g className="eyes">
      <circle cx="78" cy="88" r="17" fill="#fff" />
      <circle cx="122" cy="88" r="17" fill="#fff" />
      <circle className={pupil} cx={x} cy={y} r="8.5" fill={INK} />
      <circle className={pupil} cx={x + 44} cy={y} r="8.5" fill={INK} />
      <circle cx={hx} cy={hy} r="2.6" fill="#fff" />
      <circle cx={hx + 44} cy={hy} r="2.6" fill="#fff" />
    </g>
  );
}

const HappyEyes = () => (
  <g className="eyes" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round">
    <path d="M66 92 Q78 76 90 92" />
    <path d="M110 92 Q122 76 134 92" />
  </g>
);

const ClosedEyes = () => (
  <g className="eyes" fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round">
    <path d="M67 88 Q78 97 89 88" />
    <path d="M111 88 Q122 97 133 88" />
  </g>
);

const QuestionBubble = () => (
  <g className="qbubble">
    <circle cx="172" cy="34" r="24" fill="#fff" stroke={ORANGE} strokeWidth="3" />
    <circle cx="150" cy="56" r="5" fill="#fff" stroke={ORANGE} strokeWidth="2.5" />
    <text x="172" y="44" fontFamily={FONT} fontWeight="800" fontSize="30" textAnchor="middle" fill={ORANGE}>
      ?
    </text>
  </g>
);

const Dots = () => (
  <g className="dots" fill={INK} opacity=".55">
    <circle cx="150" cy="30" r="5" />
    <circle cx="166" cy="22" r="6" />
    <circle cx="184" cy="12" r="7" />
  </g>
);

const Sparks = () => (
  <g className="spark" fill={BEAK}>
    <path d="M20 30 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4z" />
    <path d="M178 20 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" />
    <path d="M186 92 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5z" />
  </g>
);

const Zzz = () => (
  <g className="zzz" fontFamily={FONT} fontWeight="800" fill="#5d6370">
    <text x="150" y="44" fontSize="18">
      z
    </text>
    <text x="164" y="28" fontSize="24">
      z
    </text>
    <text x="182" y="12" fontSize="30">
      Z
    </text>
  </g>
);

const Bulb = () => (
  <g className="bulb">
    <circle cx="174" cy="40" r="16" fill="#ffe28a" stroke={BEAK} strokeWidth="3" />
    <rect x="166" y="56" width="16" height="9" rx="2" fill="#9aa0ad" />
    <g stroke={BEAK} strokeWidth="3" strokeLinecap="round">
      <line x1="174" y1="6" x2="174" y2="14" />
      <line x1="146" y1="20" x2="152" y2="26" />
      <line x1="202" y1="20" x2="196" y2="26" />
    </g>
  </g>
);

const LEFT = { down: 'M38 118 Q22 150 46 172 Q52 146 50 120 Z', up: 'M44 122 Q10 104 14 74 Q36 92 54 118 Z' };
const RIGHT = {
  down: 'M162 118 Q178 150 154 172 Q148 146 150 120 Z',
  up: 'M156 122 Q190 104 186 74 Q164 92 146 118 Z',
  raised: 'M156 120 Q188 100 184 70 Q166 90 146 116 Z',
};

interface Pose {
  eyes: React.ReactNode;
  left?: keyof typeof LEFT;
  right?: keyof typeof RIGHT;
  tilt?: number;
  extra?: React.ReactNode;
}

const POSES: Readonly<Record<PipState, Pose>> = {
  portrait: { eyes: <Eyes look="open" /> },
  idle: { eyes: <Eyes look="side" /> },
  think: { eyes: <Eyes look="up" />, extra: <Dots /> },
  ask: { eyes: <Eyes look="open" />, right: 'raised', tilt: -8, extra: <QuestionBubble /> },
  hint: { eyes: <Eyes look="open" />, extra: <Bulb /> },
  yay: { eyes: <HappyEyes />, left: 'up', right: 'up', extra: <Sparks /> },
  snooze: { eyes: <ClosedEyes />, extra: <Zzz /> },
};

interface Props {
  /** In px; the height follows (200 × 220). */
  width: number;
  /** `portrait`, the default, is Pip just sitting there, as in the page headers. */
  state?: PipState;
  /** Plays the state's animation once, when Pip appears; without it Pip holds the pose. */
  move?: boolean;
  /** Blinks now and then. Only for the one Pip that is "live". */
  blinks?: boolean;
  /** Which hint it is: the bulb is brighter at 2 and 3. */
  hint?: number;
}

/** Decorative: what Pip shows is always said in words too, so screen readers skip it. */
export function Pip({ width, state = 'portrait', move = false, blinks = false, hint = 1 }: Props) {
  const { eyes, left = 'down', right = 'down', tilt = 0, extra } = POSES[state];
  const canBlink = blinks && state !== 'yay' && state !== 'snooze';
  const classes = ['pip', state, move && 'move', canBlink && 'blinks', hint > 1 && `bright-${Math.min(hint, 3)}`];
  return (
    <svg className={classes.filter(Boolean).join(' ')} viewBox="0 0 200 220" width={width} height={width * 1.1} aria-hidden="true">
      <ellipse cx="100" cy="208" rx="52" ry="7" fill="#000" opacity=".08" className="shadow" />
      <g className="owlbody" transform={`rotate(${tilt} 100 140)`}>
        <path className="wingL" d={LEFT[left]} fill={WING} />
        <path className="wingR" d={RIGHT[right]} fill={WING} />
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
        {eyes}
        <ellipse cx="62" cy="108" rx="8" ry="4.5" fill={BLUSH} opacity=".7" />
        <ellipse cx="138" cy="108" rx="8" ry="4.5" fill={BLUSH} opacity=".7" />
        <path d="M92 104 L108 104 L100 117 Z" fill={BEAK} />
        <g fill={BEAK}>
          <ellipse cx="84" cy="200" rx="9" ry="5" />
          <ellipse cx="116" cy="200" rx="9" ry="5" />
        </g>
      </g>
      {extra}
    </svg>
  );
}
