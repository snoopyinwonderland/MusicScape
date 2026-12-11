// What the squirrel says on the city walk (docs/GAME_DESIGN.md §14.1): short, a little absurd,
// and now and then a true word about the music. Picked by what is happening, never twice in a row.
import type { Lang } from "./i18n.ts";

export type LineKind = "start" | "idle" | "walking" | "blocked" | "wall" | "dizzy" | "found" | "collected" | "fork" | "end";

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
    "한 마디 담았다. 도토리보다 소중해.",
  ],
  fork: [
    "갈림길이야! 어느 쪽으로 갈까?",
    "길이 둘로 갈라졌어. 어느 쪽 지붕이 노래할까?",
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
  "숭례문 앞": "숭례문 지붕은 끝이 살짝 들려 있어. 노래도 끝에서 올라갈까?",
  "보신각": "새해 첫날 여기서 종을 서른세 번 친대. 박자 세다가 잠들겠다.",
  "탑골공원": "공원 안 옛 탑은 유리집 속에 있대. 탑도 추위를 타나 봐.",
  "광장시장": "빈대떡 냄새! 노래 찾다가 배고파지겠어.",
  "흥인지문 앞": "동쪽 큰 문에 도착! 남쪽 큰 문 숭례문도 가 봤어?",
  // London
  "트래펄가 광장": "사자 동상이 네 마리! 나도 저 위에 올라가 볼까?",
  "호스 가즈": "기마병 아저씨, 말도 박자 맞춰 걸어요?",
  "다우닝가 입구": "여기 고양이가 산대. 나랑 친구 해 줄까?",
  "빅벤": "종소리가 미, 도, 레, 솔! 시계탑도 노래하네.",
  "웨스트민스터 다리": "강 건너 대관람차가 빙글빙글. 나도 빙글빙글.",
  // Paris
  "롱푸앵": "여기서부터 개선문까지 쭉 직진이야. 꼬리 펴고!",
  "조르주 생크": "빵 냄새가 나. 도토리 크루아상은 없나?",
  "개선문": "문이 이렇게 큰데 들어갈 집이 없네.",
  // Shanghai
  "황푸 공원": "강바람 시원하다. 꼬리가 펄럭펄럭.",
  "난징둥루 끝": "사람이 정말 많아. 꼬리 밟히지 않게 조심!",
  "세관 시계탑": "강 건너 빌딩들이 키 재기 하는 것 같아.",
  "와이탄 남쪽": "저 뾰족한 탑, 꼭대기에서 보면 무슨 노래가 들릴까?",
  "보행가 입구": "여기부턴 차가 못 들어온대. 마음 놓고 두리번거려도 돼.",
  "푸젠중루": "간판이 너무 많아서 하늘이 조금밖에 안 보여. 그래도 지붕선은 들려!",
  // New York
  "그랜드 아미 플라자": "센트럴파크엔 다람쥐 친구들이 잔뜩 산대!",
  "세인트 패트릭 대성당": "뾰족한 지붕 두 개, 높은 음 두 개.",
  "록펠러 센터": "빌딩이 너무 높아서 고개가 아파.",
  // Tokyo
  "긴자 잇초메": "가게 간판이 반짝반짝. 눈이 바빠.",
  "긴자 욘초메 교차로": "시계탑이 있는 건물이다! 몇 시지?",
  "긴자 핫초메": "길이 넓어서 뛰어도 되겠다. 아니, 사람 조심!",
};

// The same lines in English and Simplified Chinese: as many per kind, in the same order.
export const LINES_EN: Record<LineKind, string[]> = {
  start: [
    "In the hills the ridges sang. Here, they say, the roofs do!",
    "My first time in the city. They say every roof hides a note.",
  ],
  idle: [
    "Where's the acorn vending machine?",
    "Measuring roof heights… staircase melody detected!",
    "Smoothing the outline… unkinking the kinks…",
    "In the hills the wind played along. Here it's the buses.",
    "Is there a chipmunk with acorns hidden on that rooftop?",
    "Counting buildings like stairs. One, two, three, do!",
    "Should I ask the pigeons the way… nah, they can't keep a beat.",
    "Grooming my tail. One must look neat in the city.",
    "Tall building, high note; low building, low note. Easy, right?",
    "Street trees aren't in the calculation. Sorry, trees.",
    "A flat roof repeats the same note. The city loves repeats.",
    "Not elevator music. Let's find a real song!",
    "Signs don't sing. They sparkle instead.",
    "We're inside the map, so the lights never change. Handy!",
  ],
  walking: [
    "Pitter-patter…",
    "Keeping time on the paving stones.",
    "Is a zebra crossing white keys or black keys?",
    "My paws are cold. I miss the mountain trails.",
    "The roofline changes with every step. The song must too.",
  ],
  blocked: [
    "Oops, a building! I can't walk through walls.",
    "That's not a street. I can't leave the map.",
    "Bonk! Chipmunks can't climb walls… well, we can, but not today.",
  ],
  wall: [
    "The wall is too close. Walls don't sing… probably.",
    "A concrete recital. Just one note, over and over.",
    "It's all blocked ahead. Shall I turn my head?",
  ],
  dizzy: [
    "Round and round… I'm dizzy.",
    "Is my compass broken? Which way was north?",
  ],
  found: [
    "I hear it! It's this roofline!",
    "Found it! The roofs are singing.",
  ],
  collected: [
    "Into the music box!",
    "One bar saved. Worth more than acorns.",
  ],
  fork: [
    "A fork! Which way shall we go?",
    "The road splits in two. Which side's roofs will sing?",
  ],
  end: [
    "We made it! Did we gather every song the roofs sang?",
  ],
};

export const LINES_ZH: Record<LineKind, string[]> = {
  start: [
    "在山里是山脊唱歌，听说在这里是屋顶唱歌！",
    "第一次来城市。听说每个屋顶都藏着一个音。",
  ],
  idle: [
    "橡果自动售货机在哪儿呢？",
    "正在测量屋顶高度…检测到阶梯式旋律！",
    "正在打磨轮廓线…把歪歪扭扭的地方捋直…",
    "在山里是风来伴奏，这里却是公交车在伴奏。",
    "那个屋顶上会不会有藏了橡果的花栗鼠？",
    "把楼的高度当台阶来数。一、二、三、哆！",
    "要不要问问鸽子怎么走…算了，它们不懂节拍。",
    "正在梳理尾巴毛。在城里要整整齐齐的。",
    "高楼是高音，矮楼是低音。简单吧？",
    "行道树不在计算里。树啊，对不起。",
    "平屋顶就是同一个音反复。城市喜欢反复。",
    "不要电梯音乐，我们去找真正的歌！",
    "招牌不会唱歌，只会闪闪发光。",
    "这里是在地图里，红绿灯不会变。真方便！",
  ],
  walking: [
    "噔噔噔…",
    "踩着人行道的砖块打拍子。",
    "斑马线是白键还是黑键呢？",
    "脚底好凉。好想念山路。",
    "每走一步屋顶线都在变。歌也会变吧？",
  ],
  blocked: [
    "哎呀，是建筑！墙可穿不过去。",
    "这里不是路。不能走出地图哦。",
    "咚！花栗鼠爬不了墙…不对，其实能爬，只是今天不想爬。",
  ],
  wall: [
    "墙太近了。墙不会唱歌…大概吧。",
    "混凝土独奏会。一直只有一个音。",
    "前面完全堵住了。转头看看吧？",
  ],
  dizzy: [
    "转啊转…好晕。",
    "指南针坏了吗？北边在哪儿来着？",
  ],
  found: [
    "听到了！就是这条屋顶线！",
    "找到了！屋顶在唱歌。",
  ],
  collected: [
    "收进八音盒啦！",
    "收好了一个小节。比橡果还珍贵。",
  ],
  fork: [
    "岔路口！往哪边走呢？",
    "路分成两条了。哪边的屋顶会唱歌呢？",
  ],
  end: [
    "到啦！屋顶们唱的歌都收集齐了吗？",
  ],
};

export const LINES_BY_LANG: Record<Lang, Record<LineKind, string[]>> = { ko: LINES, en: LINES_EN, "zh-Hans": LINES_ZH };

/** Landmark lines in English and Chinese, keyed like `LANDMARK_LINES` by the landmark's Korean name. */
export const LANDMARK_LINES_EN: Record<string, string> = {
  "광화문 앞": "Bugaksan shows behind Gwanghwamun. The mountain and the roofs sing together.",
  "세종대왕상": "Under King Sejong a score called jeongganbo was invented!",
  "이순신 장군상": "In front of the admiral I can almost hear a march.",
  "청계광장": "Could the stream's babble be an accompaniment?",
  "서울광장": "Lovely grass. No acorns, though.",
  "숭례문 앞": "Sungnyemun's roof turns up a little at the ends. Does the song rise at the end too?",
  "보신각": "On New Year's Day they ring the bell here thirty-three times. I'd fall asleep counting the beats.",
  "탑골공원": "The old pagoda in the park lives in a glass house. Even pagodas feel the cold.",
  "광장시장": "Smell the mung bean pancakes! Song hunting makes me hungry.",
  "흥인지문 앞": "The great east gate! Did you visit Sungnyemun, the great south gate?",
  "트래펄가 광장": "Four lion statues! Shall I climb up there too?",
  "호스 가즈": "Mister Horse Guard, does your horse walk in time too?",
  "다우닝가 입구": "They say a cat lives here. Will it be my friend?",
  "빅벤": "The chimes go E, C, D, G! Even the clock tower sings.",
  "웨스트민스터 다리": "Across the river the big wheel goes round and round. So do I.",
  "롱푸앵": "Straight on from here to the Arc de Triomphe. Tail up!",
  "조르주 생크": "I smell bread. Is there an acorn croissant?",
  "개선문": "Such a big gate, and no house to go into.",
  "황푸 공원": "What a cool river breeze. My tail is flapping.",
  "난징둥루 끝": "So many people. Mind nobody treads on my tail!",
  "세관 시계탑": "The towers across the river look like they're comparing heights.",
  "와이탄 남쪽": "That pointy tower: what song would you hear from the top?",
  "보행가 입구": "No cars from here on. Look around all you like.",
  "푸젠중루": "So many signs you can barely see the sky. I can still hear the roofline, though!",
  "그랜드 아미 플라자": "They say lots of my squirrel cousins live in Central Park!",
  "세인트 패트릭 대성당": "Two pointy spires, two high notes.",
  "록펠러 센터": "The buildings are so tall my neck hurts.",
  "긴자 잇초메": "The shop signs twinkle. My eyes are busy.",
  "긴자 욘초메 교차로": "The building with the clock tower! What time is it?",
  "긴자 핫초메": "The street's so wide I could run. No, wait, mind the people!",
};

export const LANDMARK_LINES_ZH: Record<string, string> = {
  "광화문 앞": "光化门后面能看到北岳山。山和屋顶一起在唱歌呢。",
  "세종대왕상": "听说世宗大王的时候发明了一种叫井间谱的乐谱！",
  "이순신 장군상": "在将军面前，好像能听到进行曲。",
  "청계광장": "溪水声也能当伴奏吗？",
  "서울광장": "草地真好。虽然没有橡果。",
  "숭례문 앞": "崇礼门的屋顶两端微微翘起。歌也会在结尾往上扬吗？",
  "보신각": "听说新年第一天要在这里敲钟三十三下。数着拍子都要睡着了。",
  "탑골공원": "公园里的古塔住在玻璃房子里。原来塔也怕冷。",
  "광장시장": "绿豆煎饼的香味！找着歌都饿了。",
  "흥인지문 앞": "到达东边的大门啦！南边的大门崇礼门你去过了吗？",
  "트래펄가 광장": "四只狮子雕像！我也爬上去看看？",
  "호스 가즈": "骑兵叔叔，马也会踩着节拍走吗？",
  "다우닝가 입구": "听说这里住着一只猫。它愿意和我做朋友吗？",
  "빅벤": "钟声是 Mi、Do、Re、Sol！钟楼也在唱歌呢。",
  "웨스트민스터 다리": "河对岸的摩天轮转啊转。我也转啊转。",
  "롱푸앵": "从这里一直往前走就是凯旋门。竖起尾巴！",
  "조르주 생크": "有面包的香味。有没有橡果可颂？",
  "개선문": "门这么大，却没有可以进去的房子。",
  "황푸 공원": "江风好凉快。尾巴被吹得呼啦呼啦的。",
  "난징둥루 끝": "人真多。小心别让人踩到尾巴！",
  "세관 시계탑": "江对岸的大楼好像在比个子。",
  "와이탄 남쪽": "那座尖尖的塔，从塔顶会听到什么歌呢？",
  "보행가 입구": "从这里开始车开不进来。可以放心东张西望了。",
  "푸젠중루": "招牌太多了，只能看到一点点天空。不过还是听得到屋顶线！",
  "그랜드 아미 플라자": "听说中央公园里住着好多松鼠亲戚！",
  "세인트 패트릭 대성당": "两个尖尖的屋顶，两个高音。",
  "록펠러 센터": "楼太高了，脖子都酸了。",
  "긴자 잇초메": "店铺招牌闪闪发亮。眼睛都忙不过来了。",
  "긴자 욘초메 교차로": "是那栋有钟楼的楼！现在几点了？",
  "긴자 핫초메": "路这么宽，可以跑起来了。不对，小心行人！",
};

const LANDMARKS_BY_LANG: Record<Lang, Record<string, string>> = { ko: LANDMARK_LINES, en: LANDMARK_LINES_EN, "zh-Hans": LANDMARK_LINES_ZH };

/** What the walker says at a landmark (named in Korean, as in the walk file), or undefined. */
export function landmarkLine(name: string, lang: Lang = "ko"): string | undefined {
  return LANDMARKS_BY_LANG[lang][name];
}

/** A line of `kind`, not the one said last. `random` is 0..1 (Math.random by default). */
export function pickLine(kind: LineKind, last: string, random: () => number = Math.random, lang: Lang = "ko"): string {
  const lines = LINES_BY_LANG[lang][kind];
  const pool = lines.filter((l) => l !== last);
  const from = pool.length ? pool : lines;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}
