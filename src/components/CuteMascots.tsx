interface ReadingMascotProps {
  mood?: 'happy' | 'away' | 'shh' | 'celebrate';
  size?: number;
}

const BASE = import.meta.env.BASE_URL;

const MOOD_IMAGE_MAP: Record<NonNullable<ReadingMascotProps['mood']>, string> = {
  happy: `${BASE}images/capy-reading.jpg`,
  away: `${BASE}images/capy-away.jpg`,
  shh: `${BASE}images/capy-shh.jpg`,
  celebrate: `${BASE}images/capy-celebrate.jpg`,
};

const MOOD_ALT_MAP: Record<NonNullable<ReadingMascotProps['mood']>, string> = {
  happy: '책 읽는 책피바라 캐릭터',
  away: '자리 비운 친구를 찾는 책피바라 캐릭터',
  shh: '조용히 해달라는 책피바라 캐릭터',
  celebrate: '선물과 포인트를 축하하는 책피바라 캐릭터',
};

export function ReadingMascot({ mood = 'happy', size = 84 }: ReadingMascotProps) {
  return (
    <div
      className="capy-avatar-wrap cute-mascot-float"
      style={{
        width: size,
        height: size,
        borderRadius: Math.max(14, Math.round(size * 0.28)),
      }}
    >
      <img
        src={MOOD_IMAGE_MAP[mood]}
        alt={MOOD_ALT_MAP[mood]}
        className="capy-avatar-img"
      />
    </div>
  );
}
