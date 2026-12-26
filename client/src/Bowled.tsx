import './bowled.css';

// The feed records wickets without a dismissal method. Use the impact as
// a celebration and leave the factual description to the live scorecard.
export function Bowled() {
  return (
    <div className="bowled" aria-hidden="true">
      <svg viewBox="0 0 320 144" focusable="false">
        <ellipse cx="63" cy="124" rx="54" ry="6" fill="#180925" opacity=".55" />
        <path d="M4 124h123" stroke="#ffd3a8" strokeWidth="2" />
        {[38, 60, 82].map((x) => (
          <g key={x} className={x === 60 ? 'middle-stump' : undefined}>
            <rect x={x - 5} y="35" width="10" height="88" rx="3" fill="#ffc575" />
            <path d={`M${x - 2} 38v82`} stroke="#fff9ca" strokeWidth="4" />
            <path d={`M${x - 5} 49h10m-10 5h10`} stroke="#db194c" strokeWidth="3" />
          </g>
        ))}
        {[49, 71].map((x) => (
          <g key={x} className={x === 49 ? 'bail left-bail' : 'bail right-bail'}>
            <path d={`M${x - 11} 34h22`} stroke="#fff1ae" strokeWidth="4" />
            <rect x={x - 7} y="30" width="14" height="8" rx="3" fill="#ffb53a" />
          </g>
        ))}
        <g className="impact" stroke="#ffde84" strokeLinecap="round">
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              transform={`rotate(${i * 30} 60 63)`}
              d="M60 36v-15"
              strokeWidth={i % 2 ? 2 : 4}
            />
          ))}
        </g>
        <g className="bowled-ball">
          <circle cx="60" cy="63" r="12" fill="#ee174c" stroke="#ffac90" strokeWidth="1.5" />
          <path
            d="M52 54q12 0 16 18"
            fill="none"
            stroke="white"
            strokeDasharray="3 1"
            strokeWidth="2"
          />
        </g>
        <text x="123" y="98" fill="white">
          WICKET<tspan fill="#ffd75b">!</tspan>
        </text>
      </svg>
    </div>
  );
}
