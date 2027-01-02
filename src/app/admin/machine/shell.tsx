// The drawing and moving parts share a 400 x 500 canvas. Keep the glass,
// crank pivot and chute aligned with Creature's live layer.
export function Shell() {
  return (
    <svg
      className="sqShell"
      viewBox="0 0 400 500"
      aria-hidden="true"
      fill="none"
      stroke="#100e15"
      strokeWidth="4"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <defs>
        {[
          ['blue', '#8edaff', '#368aff', '#1956be'],
          ['gold', '#fff386', '#ffdf00', '#dda108'],
          ['pink', '#ffafdf', '#ff5494', '#c02572'],
          ['slime', '#d5ff72', '#66ed68', '#14ae69'],
          ['glass', '#0e244d', '#264986', '#72bffd'],
        ].map(([id, light, mid, shade]) => (
          <linearGradient id={'cab-' + id} key={id} x2="0" y2="1">
            <stop stopColor={light} />
            <stop offset=".18" stopColor={mid} />
            <stop offset=".76" stopColor={mid} />
            <stop offset=".95" stopColor={shade} />
            <stop offset="1" stopColor={mid} />
          </linearGradient>
        ))}
      </defs>
      <ellipse
        cx="200"
        cy="469"
        rx="174"
        ry="16"
        fill="#30234b"
        opacity=".34"
        stroke="none"
      />
      {[false, true].map((right) => (
        <g
          key={String(right)}
          transform={right ? 'translate(400 0) scale(-1 1)' : undefined}
        >
          <path
            d="M88 114 Q53 80 13 72 Q31 109 47 126 Q29 124 20 127 Q61 164 89 151Z"
            fill="url(#cab-blue)"
          />
          <path d="M79 133Q61 108 35 91M66 120L57 109" strokeWidth="3" />
          <path d="M65 144a8 11 0 1 1-8-6" strokeWidth="9" />
          <path d="M65 144a8 11 0 1 1-8-6" stroke="#ffd335" strokeWidth="4" />
          <path d="M110 85Q65 57 93 10 Q105 44 149 52Z" fill="url(#cab-gold)" />
          <path
            d="M87 27Q95 51 126 67L115 78Q94 68 85 47Z"
            fill="url(#cab-pink)"
            strokeWidth="3"
          />
          <path
            d="M22 78Q45 82 67 96M95 22Q107 40 125 46"
            stroke="#fff"
            strokeWidth="3"
          />
          <path
            d="M25 83l9 10m-6-10 4 5M45 133l-15-4 12 1m51-110-1 9m-2-6-2 9m2 26 4 6"
            strokeWidth="1.6"
          />
          <path
            d="M86 125Q59 111 31 90L52 122Q75 130 86 125Z"
            stroke="none"
            fill="#175cbd"
          />
          <path d="M85 432v31q0 12 14 12h29q14 0 14-13v-30" fill="#113668" />
        </g>
      ))}
      <path
        d="M95 243L65 431Q58 459 85 460H315Q342 459 335 431L305 243Z"
        fill="url(#cab-blue)"
      />
      <path d="M102 264L75 431H325L298 264Z" fill="#58a6ff" stroke="none" />
      <path d="M96 285H302L300 300H99Z" fill="#1555b8" stroke="none" />
      <path
        d="M65 190V135C65 77 115 37 200 37S335 77 335 135V190Z"
        fill="url(#cab-blue)"
      />
      <path
        d="M114 75Q138 52 177 50M187 49h6"
        stroke="#f8eaff"
        strokeWidth="7"
      />
      <path
        d="M68 113Q98 104 132 110M268 110Q302 104 332 113"
        strokeWidth="3"
      />
      <path
        d="M78 121Q102 107 200 110T322 121C349 146 348 244 318 270Q305 285 200 285T82 270C52 244 51 146 78 121Z"
        fill="url(#cab-gold)"
      />
      <rect
        x="77"
        y="116"
        width="246"
        height="158"
        rx="56"
        fill="url(#cab-glass)"
      />
      <path
        d="M66 256Q58 269 68 280Q84 291 200 291T332 280Q342 269 334 256Q312 268 200 268T66 256Z"
        fill="url(#cab-blue)"
      />
      <path
        d="M63 256Q88 266 127 265Q146 262 156 269Q172 281 186 266Q203 257 218 268Q235 280 244 266Q258 254 270 262Q304 267 337 253Q343 255 338 264Q331 272 318 273Q309 275 310 293Q310 308 301 308Q292 308 294 289Q295 277 282 280L247 282Q233 282 235 298Q235 305 229 305Q222 305 223 292Q223 282 215 282H116Q103 282 106 301Q107 313 98 313Q89 313 91 296Q94 278 84 276Q62 273 63 256Z"
        fill="url(#cab-slime)"
        strokeWidth="3"
      />
      <path
        d="M97 300v5M300 294v5M113 271h18"
        stroke="#eeffce"
        strokeWidth="3"
      />
      <g strokeWidth="1.6">
        <path d="M73 120l8-10m-5 10 11-12m229 6 7 4m-4-10 7 8M98 76l12-8m-9 4 3-4m190 1 10 10m-7-11 12 12M185 41l-6 6m5 0 5-4" />
        <path d="M77 413l-4 15m5-6-1 8m248-7 4 7m-3-13 4 10M109 301l2 7m1-7 1 4m192 11-3 5m1-7-4 5" />
        <path
          d="M120 270q14-2 25 2m31 2 5-2m76-8 8 1m47 2 17-5M97 286l1 5"
          stroke="#fff"
          strokeWidth="3"
        />
        <path
          d="M74 178Q75 140 96 128M265 60q25 8 40 25M88 375l-6 33M312 379l4 20"
          stroke="#fff"
          strokeWidth="4"
        />
        <path
          d="M281 76Q302 86 308 98M81 402l-1 5M325 183v18"
          stroke="#b6e7ff"
          strokeWidth="3"
        />
      </g>
      <circle cx="205" cy="325" r="49" fill="#f19a30" />
      <circle cx="205" cy="321" r="46" fill="url(#cab-gold)" />
      <circle cx="205" cy="321" r="36" fill="#ffac31" strokeWidth="3" />
      <path d="M167 315q5-22 27-30" stroke="#fff4bd" strokeWidth="5" />
      <path d="M217 354q15-6 19-18m-58 10 4 4m39 0 5-4" strokeWidth="2" />
      <path d="M181 304q8-10 22-11m6 0h2" stroke="#fff" strokeWidth="4" />
      <path d="M182 321h46" strokeWidth="12" />
      <g transform="rotate(-11 118 344)">
        <rect
          x="84"
          y="326"
          width="67"
          height="36"
          rx="7"
          fill="#fff9ec"
          strokeWidth="3"
        />
        <text
          x="117"
          y="352"
          fontSize="24"
          stroke="none"
          fill="#19152a"
          textAnchor="middle"
        >
          UGLY
        </text>
      </g>
      <g transform="rotate(10 282 340)">
        <path
          d="M282 306L297 306L287 330H305L269 364L276 341H261Z"
          fill="url(#cab-gold)"
          stroke="#fff"
          strokeWidth="10"
        />
        <path
          d="M282 306L297 306L287 330H305L269 364L276 341H261Z"
          fill="url(#cab-gold)"
          strokeWidth="3"
        />
      </g>
      <rect
        x="130"
        y="370"
        width="140"
        height="78"
        rx="22"
        fill="url(#cab-gold)"
      />
      <rect x="140" y="378" width="120" height="59" rx="15" fill="#241934" />
      <path d="M150 429h100" stroke="#635582" strokeWidth="6" />
      {[97, 303].map((x) => (
        <g key={x}>
          <circle cx={x} cy="393" r="10" fill="#fff8df" strokeWidth="3" />
          <path d={'M' + (x - 4) + ' 397l8-8'} strokeWidth="3" />
        </g>
      ))}
      <rect
        x="54"
        y="434"
        width="292"
        height="26"
        rx="10"
        fill="url(#cab-gold)"
      />
      {Array.from({ length: 13 }, (_, i) => (
        <path
          key={i}
          d={'M' + (69 + i * 21) + ' 436h10l-8 22h-10Z'}
          stroke="none"
          fill="#21192d"
        />
      ))}
      <path
        d="M68 440q55-3 129-1m7 0h11m63 0 52 1"
        stroke="#fffadf"
        opacity=".74"
        strokeWidth="3"
      />
      <path d="M145 376l6-1h47m9 0h6" stroke="white" strokeWidth="3" />
      <path d="M59 448l2 6m1-3 3 5m270-18 6 4m-4 0 3 3" strokeWidth="1.4" />
      <path d="M143 53Q159 66 168 52M235 53Q244 64 259 52" strokeWidth="3" />
      {[
        [99, 90],
        [108, 95],
        [277, 74],
        [290, 86],
        [300, 94],
        [286, 95],
        [115, 82],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="3" fill="#1549ad" stroke="none" />
      ))}
      <g className="sqSpark" fill="#fff" strokeWidth="3">
        <path d="M49 32Q52 49 65 50Q52 53 49 68Q46 53 33 50Q46 48 49 32Z" />
        <path d="M350 174Q354 197 374 198Q354 201 350 222Q347 201 328 198Q347 196 350 174Z" />
      </g>
      <path d="M353 42l11-15M361 52l20-4M39 182l-17-9M35 193l-19 3" />
    </svg>
  );
}

// Stretch the fabric, keeping the lettering and portraits at their natural size.
export function Ribbon() {
  return (
    <svg
      className="sqRibbon"
      aria-hidden="true"
      viewBox="0 0 400 84"
      preserveAspectRatio="none"
      stroke="#0b0b14"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d="M4 4Q9 1 23 6C90 1 150 8 224 5Q330 1 381 6Q402-1 396 10L391 20Q397 44 391 66L397 79Q395 83 379 77Q319 83 260 78C198 76 128 83 91 78Q50 82 20 77Q-2 85 4 76L9 65Q3 45 9 19Z"
        fill="#408fff"
      />
      <path
        d="M6 9L19 19L12 17Q6 48 16 64L8 76L22 70Q105 77 138 72T250 71Q309 76 378 69L392 77L381 61Q394 43 386 18L394 7L389 22Q394 51 389 67L394 77L379 75Q334 81 252 76T91 76Q53 80 20 75L7 79L11 65Q5 45 11 19Z"
        fill="#1859c0"
        stroke="none"
      />
      <path
        d="M8 8L21 12L14 12L28 23M13 67L24 58M11 75L25 67M24 74L32 70M74 7l3 6m0-6 3 3M185 76l2-5m1 5 3-4M386 9l-15 10 10-3m7 10-5-4m11 55-18-13m15 6-5-11m-3-3-1-3m-71-45-6 4"
        fill="none"
        strokeWidth="1.5"
      />
      <path
        d="M28 12Q40 8 62 10M86 11Q111 9 160 12M168 12h4M278 10l18-1M350 11l20 2M19 20l5 4M15 31v6M378 22l-2 4"
        stroke="#bde6ff"
        strokeWidth="4"
        fill="none"
      />
    </svg>
  );
}
