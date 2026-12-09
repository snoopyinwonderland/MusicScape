// What the squirrel says on the city walk (docs/GAME_DESIGN.md §14.1): short, a little absurd,
// and now and then a true word about the music. Picked by what is happening, never twice in a row.

export type LineKind = "start" | "idle" | "walking" | "blocked" | "wall" | "dizzy" | "found" | "collected" | "end";

export const LINES: Record<LineKind, string[]> = {
  start: [
    "산에서는 능선이 노래했는데, 여기서는 지붕이 노래한대!",
    "도시는 처음이야. 지붕마다 음이 하나씩 숨어 있대.",
  ],
  idle: [
    "도토리 자판기는 어디 있지?",
    "지붕 높이 재는 중… 계단식 선율 감지!",
    "윤곽선 다듬는 중… 삐뚤빼뚤 펴는 중…",
    "산에선 바람이 반주했는데, 여기선 버스가 반주하네.",
    "저 옥상에 도토리 숨겨 둔 다람쥐가 있을까?",
    "건물 높이를 계단으로 세는 중. 하나, 둘, 셋, 도!",
    "비둘기한테 길을 물어볼까… 아냐, 걔네는 박자를 몰라.",
    "꼬리 털 정리 중. 도시에서는 단정해야지.",
    "높은 빌딩은 높은 음, 낮은 빌딩은 낮은 음. 쉽지?",
    "가로수는 계산에 없대. 나무야, 미안해.",
    "평평한 지붕은 같은 음 반복. 도시는 반복을 좋아해.",
    "엘리베이터 음악 말고 진짜 노래를 찾자!",
    "간판은 노래를 안 해. 대신 반짝여.",
    "여기 지도 속이라 신호등이 안 바뀌어. 편하다!",
  ],
  walking: [
    "총총총…",
    "보도블록으로 박자 맞추는 중.",
    "횡단보도는 흰 건반일까, 검은 건반일까?",
    "발바닥이 차가워. 산길이 그립다.",
    "걸을 때마다 지붕선이 바뀌어. 노래도 바뀌겠지?",
  ],
  blocked: [
    "앗, 건물이야! 벽은 통과 못 해.",
    "여긴 길이 아니야. 지도 밖으로는 못 나가.",
    "쿵! 다람쥐는 벽을 못 타… 아니, 타는데 오늘은 안 탈래.",
  ],
  wall: [
    "벽이 너무 가까워. 벽은 노래를 안 해… 아마도.",
    "콘크리트 독주회. 한 음만 계속 나와.",
    "앞이 꽉 막혔어. 고개를 돌려 볼까?",
  ],
  dizzy: [
    "빙글빙글… 어지러워.",
    "나침반이 고장 났나? 북쪽이 어디더라.",
  ],
  found: [
    "들린다! 이 지붕선이야!",
    "찾았다! 지붕이 노래하고 있어.",
  ],
  collected: [
    "뮤직박스에 쏙!",
    "한 소절 담았다. 도토리보다 소중해.",
  ],
  end: [
    "도착! 지붕들이 부른 노래를 다 모았을까?",
  ],
};

/** Landmark lines: a word about the place when the walker passes it. */
export const LANDMARK_LINES: Record<string, string> = {
  "광화문 앞": "광화문 뒤로 북악산이 보여. 산이랑 지붕이 같이 노래하네.",
  "세종대왕상": "세종대왕님 때 정간보라는 악보가 만들어졌대!",
  "이순신 장군상": "장군님 앞에서는 행진곡이 들릴 것 같아.",
  "청계광장": "개울물 소리도 반주가 될까?",
  "서울광장": "잔디 좋다. 도토리는 없지만.",
};

/** A line of `kind`, not the one said last. `random` is 0..1 (Math.random by default). */
export function pickLine(kind: LineKind, last: string, random: () => number = Math.random): string {
  const pool = LINES[kind].filter((l) => l !== last);
  const from = pool.length ? pool : LINES[kind];
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}
