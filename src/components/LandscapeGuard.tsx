export function LandscapeGuard() {
  const width = 160;
  const height = 110;
  const cx = width / 2;
  const cy = height / 2;
  const tabletW = 72;
  const tabletH = 100;

  return (
    <div className="portrait-guard" role="alert">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${width} ${height}`}
        width={160}
        height={110}
        className="cute-mascot-float"
        aria-hidden="true"
        focusable="false"
      >
        <g id="tablet-portrait" opacity={0.35}>
          <rect
            x={cx - tabletW / 2}
            y={cy - tabletH / 2}
            width={tabletW}
            height={tabletH}
            rx={14}
            fill="none"
            stroke="#cbd5e1"
            strokeWidth={3}
            strokeDasharray="6 4"
          />
        </g>
        <g id="tablet-landscape">
          <rect
            x={cx - tabletH / 2}
            y={cy - tabletW / 2}
            width={tabletH}
            height={tabletW}
            rx={14}
            fill="#27b988"
            fillOpacity={0.28}
            stroke="#7ae2bd"
            strokeWidth={3.5}
          />
          <circle cx={cx - 12} cy={cy - 4} r={3.2} fill="#ffffff" />
          <circle cx={cx + 12} cy={cy - 4} r={3.2} fill="#ffffff" />
          <path
            d={`M ${cx - 5} ${cy + 5} Q ${cx} ${cy + 10} ${cx + 5} ${cy + 5}`}
            fill="none"
            stroke="#ffffff"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          <circle cx={cx - 20} cy={cy + 3} r={4} fill="#ff8ba7" opacity={0.8} />
          <circle cx={cx + 20} cy={cy + 3} r={4} fill="#ff8ba7" opacity={0.8} />
        </g>
      </svg>
      <h2 style={{ margin: 0, fontSize: '1.6rem' }}>태블릿을 가로로 돌려주세요!</h2>
      <p style={{ margin: 0, color: '#dbe4f0', maxWidth: 340, lineHeight: 1.55 }}>
        독서 친구와 함께 편하게 읽으려면 태블릿을 가로 방향으로 놓아 주세요.
      </p>
    </div>
  );
}
