// The drawing and moving parts share a 400 x 500 canvas. Keep the glass,
// crank pivot and chute aligned with Creature's live layer.
export function Shell() {
  return (
    <svg
      className="sqShell"
      viewBox="0 0 400 500"
      aria-hidden="true"
      fill="none"
      stroke="#19152a"
      strokeWidth="4"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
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
            fill="#b693fc"
          />
          <path d="M79 133Q61 108 35 91M66 120L57 109" strokeWidth="3" />
          <path d="M65 144a8 11 0 1 1-8-6" strokeWidth="9" />
          <path d="M65 144a8 11 0 1 1-8-6" stroke="#ffd335" strokeWidth="4" />
          <path d="M110 85Q65 57 93 10 Q105 44 149 52Z" fill="#ffce31" />
          <path
            d="M87 27Q95 51 126 67L115 78Q94 68 85 47Z"
            fill="#f56e9b"
            strokeWidth="3"
          />
          <path d="M85 432v31q0 12 14 12h29q14 0 14-13v-30" fill="#4c396c" />
        </g>
      ))}
      <path
        d="M95 243L65 431Q58 459 85 460H315Q342 459 335 431L305 243Z"
        fill="#f97ea3"
      />
      <path d="M102 264L75 431H325L298 264Z" fill="#ffabc1" stroke="none" />
      <path d="M96 285H302L300 300H99Z" fill="#b65088" stroke="none" />
      <path
        d="M65 190V135C65 77 115 37 200 37S335 77 335 135V190Z"
        fill="#b693fc"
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
        fill="#8fdce9"
      />
      <rect x="77" y="116" width="246" height="158" rx="56" fill="#397097" />
      <path
        d="M66 256Q58 269 68 280Q84 291 200 291T332 280Q342 269 334 256Q312 268 200 268T66 256Z"
        fill="#a789f8"
      />
      <path
        d="M63 256Q88 266 127 265Q146 262 156 269Q172 281 186 266Q203 257 218 268Q235 280 244 266Q258 254 270 262Q304 267 337 253Q343 255 338 264Q331 272 318 273Q309 275 310 293Q310 308 301 308Q292 308 294 289Q295 277 282 280L247 282Q233 282 235 298Q235 305 229 305Q222 305 223 292Q223 282 215 282H116Q103 282 106 301Q107 313 98 313Q89 313 91 296Q94 278 84 276Q62 273 63 256Z"
        fill="#86ee83"
        strokeWidth="3"
      />
      <path
        d="M97 300v5M300 294v5M113 271h18"
        stroke="#eeffce"
        strokeWidth="3"
      />
      <circle cx="205" cy="325" r="49" fill="#f19a30" />
      <circle cx="205" cy="321" r="46" fill="#ffdb53" />
      <circle cx="205" cy="321" r="36" fill="#ffac31" strokeWidth="3" />
      <path d="M167 315q5-22 27-30" stroke="#fff4bd" strokeWidth="5" />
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
          fill="#ffe141"
          stroke="#fff"
          strokeWidth="10"
        />
        <path
          d="M282 306L297 306L287 330H305L269 364L276 341H261Z"
          fill="#ffe141"
          strokeWidth="3"
        />
      </g>
      <rect x="130" y="370" width="140" height="78" rx="22" fill="#a78af3" />
      <rect x="140" y="378" width="120" height="59" rx="15" fill="#241934" />
      <path d="M150 429h100" stroke="#635582" strokeWidth="6" />
      {[97, 303].map((x) => (
        <g key={x}>
          <circle cx={x} cy="393" r="10" fill="#fff8df" strokeWidth="3" />
          <path d={'M' + (x - 4) + ' 397l8-8'} strokeWidth="3" />
        </g>
      ))}
      <rect x="54" y="434" width="292" height="26" rx="10" fill="#ffda48" />
      {Array.from({ length: 13 }, (_, i) => (
        <path
          key={i}
          d={'M' + (69 + i * 21) + ' 436h10l-8 22h-10Z'}
          stroke="none"
          fill="#21192d"
        />
      ))}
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
        <circle key={x} cx={x} cy={y} r="3" fill="#7551bd" stroke="none" />
      ))}
      <g className="sqSpark" fill="#fff" strokeWidth="3">
        <path d="M49 32Q52 49 65 50Q52 53 49 68Q46 53 33 50Q46 48 49 32Z" />
        <path d="M350 174Q354 197 374 198Q354 201 350 222Q347 201 328 198Q347 196 350 174Z" />
      </g>
      <path d="M353 42l11-15M361 52l20-4M39 182l-17-9M35 193l-19 3" />
    </svg>
  );
}
