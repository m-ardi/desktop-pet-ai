/**
 * Maskot SVG kucing chibi bawaan DesktopPet AI (v1.1).
 * Dirancang lebih ekspresif, proporsi chibi imut, shading lembut, kalung lonceng emas,
 * telinga & ekor hidup, serta ekspresi lengkap (idle, walk, sit, sleep, happy, dragged,
 * talking, thinking, surprised, reminder).
 */
let svgIdCounter = 0;

export function renderCatMascotMarkup(prefix?: string): string {
  const p = prefix ?? `cat-${++svgIdCounter}`;
  return `
    <svg
      class="cat-svg"
      viewBox="0 0 156 156"
      width="156"
      height="156"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="${p}-FurMain" x1="20%" y1="0%" x2="80%" y2="100%">
          <stop offset="0%" stop-color="#FFF2E2" />
          <stop offset="55%" stop-color="#FFD9B8" />
          <stop offset="100%" stop-color="#F4B788" />
        </linearGradient>
        <linearGradient id="${p}-FurWarm" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#F8C291" />
          <stop offset="100%" stop-color="#E59866" />
        </linearGradient>
        <linearGradient id="${p}-BellyCream" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#FFFCF8" />
          <stop offset="100%" stop-color="#FFF0DF" />
        </linearGradient>
        <linearGradient id="${p}-EarPink" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#FFB8C9" />
          <stop offset="100%" stop-color="#F28AA4" />
        </linearGradient>
        <linearGradient id="${p}-CollarRed" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#D94F45" />
          <stop offset="50%" stop-color="#EE6B5E" />
          <stop offset="100%" stop-color="#C94138" />
        </linearGradient>
        <radialGradient id="${p}-BellGold" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stop-color="#FFF3B0" />
          <stop offset="55%" stop-color="#F7C948" />
          <stop offset="100%" stop-color="#D4941E" />
        </radialGradient>
      </defs>

      <!-- Bayangan lembut di lantai -->
      <ellipse class="cat-shadow" cx="78" cy="147" rx="35" ry="5.5" fill="rgba(34, 24, 20, 0.20)" />

      <!-- Grup utama tubuh kucing -->
      <g class="cat-rig">
        <!-- Ekor berujung krem -->
        <g class="cat-tail-wrap">
          <path
            d="M 47 125 C 22 123, 15 99, 27 86 C 33 79, 43 84, 38 93 C 34 101, 38 113, 50 115"
            fill="none"
            stroke="#3E2A22"
            stroke-width="14.5"
            stroke-linecap="round"
          />
          <path
            d="M 47 125 C 22 123, 15 99, 27 86 C 33 79, 43 84, 38 93 C 34 101, 38 113, 50 115"
            fill="none"
            stroke="url(#${p}-FurWarm)"
            stroke-width="9.8"
            stroke-linecap="round"
          />
          <!-- Ujung ekor krem -->
          <circle cx="32" cy="87" r="4.8" fill="#FFF3E4" />
        </g>

        <!-- Kaki belakang -->
        <g class="cat-leg-back">
          <ellipse cx="60" cy="137" rx="9.5" ry="7.5" fill="#F2B484" stroke="#3E2A22" stroke-width="2.4" />
          <ellipse cx="97" cy="137" rx="9.5" ry="7.5" fill="#F2B484" stroke="#3E2A22" stroke-width="2.4" />
        </g>

        <!-- Badan chibi bulat lembut -->
        <path
          class="cat-torso"
          d="M 46 114 C 44 93, 57 85, 78 85 C 99 85, 112 93, 110 114 C 109 131, 98 140, 78 140 C 58 140, 47 131, 46 114 Z"
          fill="url(#${p}-FurMain)"
          stroke="#3E2A22"
          stroke-width="2.6"
        />

        <!-- Bercak punggung oranye hangat -->
        <path
          d="M 96 93 C 105 97, 108 106, 105 114 C 100 111, 96 105, 95 96 Z"
          fill="#E9A16B"
          opacity="0.55"
        />

        <!-- Perut krem fluffy -->
        <ellipse class="cat-belly" cx="79" cy="119" rx="19" ry="16" fill="url(#${p}-BellyCream)" />

        <!-- Kaki depan dengan tapak putih mungil -->
        <g class="cat-leg-front-a">
          <rect x="57" y="123" width="13.5" height="20.5" rx="6.8" fill="#FFE8CF" stroke="#3E2A22" stroke-width="2.4" />
          <ellipse cx="63.7" cy="139.5" rx="5.2" ry="3.2" fill="#FFFBF6" />
        </g>
        <g class="cat-leg-front-b">
          <rect x="86" y="123" width="13.5" height="20.5" rx="6.8" fill="#FFE8CF" stroke="#3E2A22" stroke-width="2.4" />
          <ellipse cx="92.7" cy="139.5" rx="5.2" ry="3.2" fill="#FFFBF6" />
        </g>

        <!-- Kalung merah & lonceng emas -->
        <g class="cat-collar-group">
          <path
            d="M 55 93 Q 78 101 101 93"
            fill="none"
            stroke="#3E2A22"
            stroke-width="8.5"
            stroke-linecap="round"
          />
          <path
            d="M 55 93 Q 78 101 101 93"
            fill="none"
            stroke="url(#${p}-CollarRed)"
            stroke-width="5.2"
            stroke-linecap="round"
          />
          <g class="cat-bell">
            <circle cx="78" cy="101.5" r="6" fill="url(#${p}-BellGold)" stroke="#3E2A22" stroke-width="2" />
            <line x1="74" y1="102.5" x2="82" y2="102.5" stroke="#8C5D0E" stroke-width="1.3" stroke-linecap="round" />
            <circle cx="78" cy="103" r="1.2" fill="#8C5D0E" />
            <circle cx="76" cy="99.3" r="1.2" fill="#FFFFFF" opacity="0.85" />
          </g>
        </g>

        <!-- Kepala chibi ekspresif -->
        <g class="cat-head-group">
          <!-- Telinga kiri -->
          <g class="cat-ear-left">
            <path d="M 45 58 C 40 43, 42 29, 47 26 C 53 24, 64 34, 70 43 Z" fill="url(#${p}-FurWarm)" stroke="#3E2A22" stroke-width="2.6" stroke-linejoin="round" />
            <path d="M 48 53 C 45 43, 46 34, 49 32 C 53 31, 60 38, 64 44 Z" fill="url(#${p}-EarPink)" />
          </g>
          <!-- Telinga kanan -->
          <g class="cat-ear-right">
            <path d="M 111 58 C 116 43, 114 29, 109 26 C 103 24, 92 34, 86 43 Z" fill="url(#${p}-FurWarm)" stroke="#3E2A22" stroke-width="2.6" stroke-linejoin="round" />
            <path d="M 108 53 C 111 43, 110 34, 107 32 C 103 31, 96 38, 92 44 Z" fill="url(#${p}-EarPink)" />
          </g>

          <!-- Bentuk kepala chibi (pipi tembem fluffy) -->
          <path
            d="M 41 68 C 41 48, 56 37, 78 37 C 100 37, 115 48, 115 68 C 116 83, 101 94, 78 94 C 55 94, 40 83, 41 68 Z"
            fill="url(#${p}-FurMain)"
            stroke="#3E2A22"
            stroke-width="2.6"
          />

          <!-- Bercak oranye manis di sisi kepala & garis dahi tabby -->
          <path d="M 94 40 C 106 43, 113 52, 112 61 C 104 59, 98 51, 94 40 Z" fill="#E89E68" opacity="0.52" />
          <path d="M 72 40 Q 72 45 73 48 M 78 38.5 Q 78 44 78 49 M 84 40 Q 84 45 83 48" stroke="#D98245" stroke-width="2.7" stroke-linecap="round" />

          <!-- Highlight lembut dahi -->
          <ellipse cx="64" cy="49" rx="10" ry="4" fill="#FFFFFF" opacity="0.38" transform="rotate(-14 64 49)" />

          <!-- Pipi merona hangat -->
          <ellipse class="cat-blush" cx="53" cy="75.5" rx="6.2" ry="3.5" fill="#FF8FA3" opacity="0.62" />
          <ellipse class="cat-blush" cx="103" cy="75.5" rx="6.2" ry="3.5" fill="#FF8FA3" opacity="0.62" />

          <!-- Mata normal (besar, glossy, double highlight) -->
          <g class="eyes-open">
            <g class="eye-pupil">
              <ellipse cx="62.5" cy="66.5" rx="5.8" ry="6.7" fill="#2A1C17" />
              <circle cx="64.5" cy="63.8" r="2.2" fill="#FFFFFF" />
              <circle cx="60.5" cy="69.2" r="1.1" fill="#FFFFFF" opacity="0.85" />
              <ellipse cx="93.5" cy="66.5" rx="5.8" ry="6.7" fill="#2A1C17" />
              <circle cx="95.5" cy="63.8" r="2.2" fill="#FFFFFF" />
              <circle cx="91.5" cy="69.2" r="1.1" fill="#FFFFFF" opacity="0.85" />
            </g>
          </g>

          <!-- Mata senang (^ ^) -->
          <g class="eyes-happy">
            <path d="M 55.5 68 Q 62.5 58.5 69.5 68" fill="none" stroke="#2A1C17" stroke-width="3.2" stroke-linecap="round" />
            <path d="M 86.5 68 Q 93.5 58.5 100.5 68" fill="none" stroke="#2A1C17" stroke-width="3.2" stroke-linecap="round" />
          </g>

          <!-- Mata tidur (u u) -->
          <g class="eyes-sleep">
            <path d="M 56 67.5 Q 62.5 73.5 69 67.5" fill="none" stroke="#2A1C17" stroke-width="2.7" stroke-linecap="round" />
            <path d="M 87 67.5 Q 93.5 73.5 100 67.5" fill="none" stroke="#2A1C17" stroke-width="2.7" stroke-linecap="round" />
          </g>

          <!-- Mata kaget/dragged (> <) -->
          <g class="eyes-dragged">
            <path d="M 57 62.5 L 67 66.8 L 57 71" fill="none" stroke="#2A1C17" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M 99 62.5 L 89 66.8 L 99 71" fill="none" stroke="#2A1C17" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" />
          </g>

          <!-- Mata surprised (bulat kaget) -->
          <g class="eyes-surprised">
            <circle cx="62.5" cy="66.5" r="6.8" fill="#FFFFFF" stroke="#2A1C17" stroke-width="2.4" />
            <circle cx="62.5" cy="66.5" r="2.7" fill="#2A1C17" />
            <circle cx="93.5" cy="66.5" r="6.8" fill="#FFFFFF" stroke="#2A1C17" stroke-width="2.4" />
            <circle cx="93.5" cy="66.5" r="2.7" fill="#2A1C17" />
          </g>

          <!-- Area moncong lembut -->
          <ellipse cx="78" cy="76" rx="10.5" ry="6.5" fill="#FFF9F2" opacity="0.82" />

          <!-- Hidung pink mungil -->
          <path d="M 75.2 71.8 Q 78 70.6 80.8 71.8 Q 78 75.5 75.2 71.8 Z" fill="#F07B92" />

          <!-- Mulut ":3" normal -->
          <path
            class="cat-mouth-closed"
            d="M 71.5 76.5 Q 74.8 80.5 78 76.2 Q 81.2 80.5 84.5 76.5"
            fill="none"
            stroke="#3E2A22"
            stroke-width="2.3"
            stroke-linecap="round"
          />

          <!-- Mulut terbuka untuk talking / happy -->
          <g class="cat-mouth-open">
            <path
              d="M 72.5 76.2 Q 78 85 83.5 76.2 Z"
              fill="#E76F82"
              stroke="#3E2A22"
              stroke-width="2"
              stroke-linejoin="round"
            />
            <ellipse cx="78" cy="80.2" rx="3" ry="1.6" fill="#FF9EB0" />
          </g>

          <!-- Kumis halus -->
          <path d="M 38 68 L 49 70 M 37 75 L 49 75" stroke="#3E2A22" stroke-width="1.9" stroke-linecap="round" opacity="0.58" />
          <path d="M 118 68 L 107 70 M 119 75 L 107 75" stroke="#3E2A22" stroke-width="1.9" stroke-linecap="round" opacity="0.58" />
        </g>
      </g>
    </svg>
  `;
}
