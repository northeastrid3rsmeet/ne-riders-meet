export function HeroRoad({ year, venue = "Agartala, Tripura", editionLabel }) {
  return (
    <div className="h-road" data-testid="hero-road">
      <div className="h-container h-road__copy">
        <p className="h-eyebrow">{editionLabel || "North East Riders Meet"}</p>
        <p className="h-road__title">
          NERM <span>{year}</span> <em>{venue.split(",").pop().trim() || "Tripura"}</em>
        </p>
      </div>

      <div className="h-road__scene" aria-hidden="true">
        <span className="h-road__sun" />
        <svg className="h-road__hills h-road__hills--far" viewBox="0 0 1440 140" preserveAspectRatio="none">
          <path d="M0 118 L120 72 L210 96 L330 40 L450 92 L560 62 L680 104 L800 48 L920 88 L1040 34 L1150 84 L1270 58 L1360 90 L1440 66 L1440 140 L0 140 Z" />
        </svg>
        <svg className="h-road__hills h-road__hills--near" viewBox="0 0 1440 110" preserveAspectRatio="none">
          <path d="M0 92 L160 58 L300 84 L430 46 L580 88 L720 60 L880 96 L1020 52 L1180 86 L1320 64 L1440 84 L1440 110 L0 110 Z" />
        </svg>

        <div className="h-road__road">
          <span className="h-road__dashes" />
        </div>

        <div className="h-road__bike">
          <span className="h-road__smoke">
            <i style={{ "--dx": "-34px", "--dy": "-22px", "--d": "0s" }} />
            <i style={{ "--dx": "-26px", "--dy": "-34px", "--d": "0.38s" }} />
            <i style={{ "--dx": "-46px", "--dy": "-30px", "--d": "0.76s" }} />
            <i style={{ "--dx": "-30px", "--dy": "-44px", "--d": "1.14s" }} />
            <i style={{ "--dx": "-52px", "--dy": "-18px", "--d": "1.52s" }} />
            <i style={{ "--dx": "-38px", "--dy": "-38px", "--d": "1.9s" }} />
          </span>

          <div className="h-road__bike-bob">
            <svg className="h-road__moto" viewBox="0 0 300 140" role="img" aria-label="A red classic Royal Enfield-style motorcycle riding with smoke trailing from its silencer">
              <defs>
                <radialGradient id="hLamp" cx="50%" cy="45%" r="60%">
                  <stop offset="0%" stopColor="#fff6e4" />
                  <stop offset="100%" stopColor="#f0c66b" />
                </radialGradient>
              </defs>

              <ellipse cx="148" cy="127" rx="122" ry="5" fill="rgba(90,13,16,0.2)" />

              <g className="h-wheel h-wheel--rear">
                <circle cx="66" cy="98" r="24" fill="none" stroke="#3b0a0c" strokeWidth="6" />
                <circle cx="66" cy="98" r="17" fill="none" stroke="#9a8a80" strokeWidth="1.3" />
                <g className="h-wheel__spin">
                  <line x1="66" y1="81" x2="66" y2="115" stroke="#9a8a80" strokeWidth="1.3" />
                  <line x1="49" y1="98" x2="83" y2="98" stroke="#9a8a80" strokeWidth="1.3" />
                  <line x1="54" y1="86" x2="78" y2="110" stroke="#9a8a80" strokeWidth="1.3" />
                  <line x1="78" y1="86" x2="54" y2="110" stroke="#9a8a80" strokeWidth="1.3" />
                </g>
                <circle cx="66" cy="98" r="4.5" fill="#3b0a0c" />
              </g>

              <g className="h-wheel h-wheel--front">
                <circle cx="228" cy="98" r="24" fill="none" stroke="#3b0a0c" strokeWidth="6" />
                <circle cx="228" cy="98" r="17" fill="none" stroke="#9a8a80" strokeWidth="1.3" />
                <g className="h-wheel__spin">
                  <line x1="228" y1="81" x2="228" y2="115" stroke="#9a8a80" strokeWidth="1.3" />
                  <line x1="211" y1="98" x2="245" y2="98" stroke="#9a8a80" strokeWidth="1.3" />
                  <line x1="216" y1="86" x2="240" y2="110" stroke="#9a8a80" strokeWidth="1.3" />
                  <line x1="240" y1="86" x2="216" y2="110" stroke="#9a8a80" strokeWidth="1.3" />
                </g>
                <circle cx="228" cy="98" r="4.5" fill="#3b0a0c" />
              </g>

              <path d="M44 86 A 30 30 0 0 1 94 78" fill="none" stroke="#3b0a0c" strokeWidth="3" strokeLinecap="round" />
              <path d="M200 83 A 31 31 0 0 1 257 86" fill="none" stroke="#3b0a0c" strokeWidth="3" strokeLinecap="round" />

              <line x1="92" y1="70" x2="67" y2="94" stroke="#9a8a80" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M66 94 L112 72 L150 66 L196 60 L206 50" fill="none" stroke="#3b0a0c" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
              <line x1="150" y1="72" x2="128" y2="104" stroke="#3b0a0c" strokeWidth="3" strokeLinecap="round" />

              <rect x="118" y="76" width="34" height="31" rx="4" fill="#3b0a0c" />
              <line x1="119" y1="83" x2="151" y2="83" stroke="#f0c66b" strokeWidth="1.4" />
              <line x1="119" y1="88" x2="151" y2="88" stroke="#f0c66b" strokeWidth="1.4" />
              <line x1="119" y1="93" x2="151" y2="93" stroke="#f0c66b" strokeWidth="1.4" />
              <circle cx="136" cy="106" r="11" fill="#5a0d10" stroke="#f0c66b" strokeWidth="1.4" />
              <circle cx="136" cy="106" r="3" fill="#f0c66b" />

              <path d="M150 58 C 166 48, 192 48, 205 56 C 214 62, 211 72, 198 77 L 152 78 Z" fill="#a10f15" />
              <path d="M153 67 C 170 62, 190 62, 205 66" fill="none" stroke="#f4e7d3" strokeWidth="1.4" strokeLinecap="round" />
              <circle cx="182" cy="68" r="4.2" fill="#f0c66b" />
              <circle cx="182" cy="68" r="1.8" fill="#a10f15" />

              <path d="M110 64 C 122 57, 140 56, 153 58 L 152 68 L 118 72 C 112 72, 108 69, 110 64 Z" fill="#d0141c" />

              <line x1="204" y1="48" x2="225" y2="95" stroke="#9a8a80" strokeWidth="3" strokeLinecap="round" />
              <line x1="210" y1="46" x2="231" y2="93" stroke="#9a8a7c" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M202 44 L 193 34 L 186 35" fill="none" stroke="#3b0a0c" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />

              <circle cx="214" cy="54" r="8.5" fill="url(#hLamp)" stroke="#3b0a0c" strokeWidth="2.4" />
              <circle cx="214" cy="54" r="4" fill="#fff6e4" opacity="0.9" />

              <path d="M152 90 C 172 104, 152 118, 118 115 L 74 108" fill="none" stroke="#3b0a0c" strokeWidth="4.2" strokeLinecap="round" />
              <path d="M78 101 L 30 101 C 24 101, 22 105, 26 108 L 78 114 Z" fill="#5a0d10" />
              <line x1="76" y1="104.5" x2="32" y2="104.5" stroke="#f0c66b" strokeWidth="1.5" strokeLinecap="round" />
              <circle cx="28" cy="106" r="3.2" fill="#0f0905" />

              <circle cx="102" cy="75" r="3.2" fill="#f0c66b" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
