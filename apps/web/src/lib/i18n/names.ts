// Names that come from the static data in Korean (public/showcase, public/walk, public/expeditions,
// written by services/api/scripts/build_*.py): places, cities, walks, composers, song titles.
// Translated here, keyed by the Korean text, so the data files stay as built. An unknown name is
// shown as it is in the file.
import { translate, type Lang } from "../i18n.ts";

/** Korean place name → [English, Simplified Chinese]. */
export const PLACES: Record<string, [string, string]> = {
  // Showcase viewpoints around Seoul (also the base of "X에서 남동쪽 1.1km" labels).
  "남한산성 수어장대": ["Sueojangdae, Namhansanseong", "南汉山城守御将台"],
  "북악산 백악마루": ["Baegakmaru, Bugaksan", "北岳山白岳顶"],
  "하늘공원": ["Haneul Park", "天空公园"],
  "대모산": ["Daemosan", "大母山"],
  "아차산": ["Achasan", "峨嵯山"],
  "행주산성": ["Haengjusanseong Fortress", "幸州山城"],
  "청계산입구역": ["Cheonggyesan Entrance Station", "清溪山入口站"],
  "양주 송추": ["Songchu, Yangju", "杨州松湫"],
  "성남 모란역": ["Moran Station, Seongnam", "城南牡丹站"],
  "노원역": ["Nowon Station", "芦原站"],
  "진관사": ["Jingwansa Temple", "津宽寺"],
  "우면산": ["Umyeonsan", "牛眠山"],
  "도봉산 자운봉": ["Jaunbong, Dobongsan", "道峰山紫云峰"],
  "남양주 덕소역": ["Deokso Station, Namyangju", "南杨州德沼站"],
  "성북동": ["Seongbuk-dong", "城北洞"],
  "북한산 백운대": ["Baegundae, Bukhansan", "北汉山白云台"],
  "인왕산 정상": ["Inwangsan summit", "仁王山顶"],
  "고양 삼송역": ["Samsong Station, Goyang", "高阳三松站"],
  "고양 벽제": ["Byeokje, Goyang", "高阳碧蹄"],
  "평창동": ["Pyeongchang-dong", "平仓洞"],
  "의정부 장암역": ["Jangam Station, Uijeongbu", "议政府长岩站"],
  "오류동역": ["Oryu-dong Station", "梧柳洞站"],
  "고양 화정역": ["Hwajeong Station, Goyang", "高阳花井站"],
  "석수역": ["Seoksu Station", "石水站"],
  "올림픽공원": ["Olympic Park", "奥林匹克公园"],
  "망우역": ["Mangu Station", "忘忧站"],
  "고양 원당역": ["Wondang Station, Goyang", "高阳元堂站"],
  "광명역": ["Gwangmyeong Station", "光明站"],
  "사당역": ["Sadang Station", "舍堂站"],
  "연신내역": ["Yeonsinnae Station", "延新川站"],
  "광명 철산역": ["Cheolsan Station, Gwangmyeong", "光明铁山站"],
  "방화역": ["Banghwa Station", "傍花站"],
  "고양 지축역": ["Jichuk Station, Goyang", "高阳纸杻站"],
  "개봉역": ["Gaebong Station", "开峰站"],
  "갈매역": ["Galmae Station", "葛梅站"],
  "수락산 정상": ["Suraksan summit", "水落山顶"],
  "부천역": ["Bucheon Station", "富川站"],
  "개화산": ["Gaehwasan", "开花山"],
  "용마산 정상": ["Yongmasan summit", "龙马山顶"],
  "남양주 별내역": ["Byeollae Station, Namyangju", "南杨州别内站"],
  "청계산 매봉": ["Maebong, Cheonggyesan", "清溪山鹰峰"],
  "우이동": ["Ui-dong", "牛耳洞"],
  "미아사거리역": ["Miasageori Station", "弥阿十字路口站"],
  "북한산 효자동": ["Hyoja-dong, Bukhansan", "北汉山孝子洞"],
  "서울대": ["Seoul National University", "首尔大学"],
  "고덕역": ["Godeok Station", "高德站"],
  "롯데월드": ["Lotte World", "乐天世界"],
  "김포공항": ["Gimpo Airport", "金浦机场"],
  "관악산 연주대": ["Yeonjudae, Gwanaksan", "冠岳山恋主台"],
  "남산 팔각정": ["Palgakjeong, Namsan", "南山八角亭"],
  "신림역": ["Sillim Station", "新林站"],
  "하남 미사역": ["Misa Station, Hanam", "河南渼沙站"],
  "안산 봉수대": ["Beacon mound, Ansan", "鞍山烽燧台"],
  "복정역": ["Bokjeong Station", "福井站"],
  "구리역": ["Guri Station", "九里站"],
  "남양주 진접": ["Jinjeop, Namyangju", "南杨州榛接"],
  "고양 식사동": ["Siksa-dong, Goyang", "高阳食寺洞"],
  "남양주 퇴계원": ["Toegyewon, Namyangju", "南杨州退溪院"],
  "수서역": ["Suseo Station", "水西站"],
  "불암산 정상": ["Buramsan summit", "佛岩山顶"],
  "과천 정부청사역": ["Government Complex Gwacheon Station", "果川政府厅舍站"],
  "서울숲": ["Seoul Forest", "首尔林"],
  "고양 대곡역": ["Daegok Station, Goyang", "高阳大谷站"],
  "목동": ["Mok-dong", "木洞"],
  "월드컵경기장": ["World Cup Stadium", "世界杯竞技场"],
  "이태원": ["Itaewon", "梨泰院"],
  "건대입구역": ["Konkuk Univ. Station", "建大入口站"],
  "강남역": ["Gangnam Station", "江南站"],
  "서울역": ["Seoul Station", "首尔站"],
  "광화문": ["Gwanghwamun", "光化门"],
  "선유도공원": ["Seonyudo Park", "仙游岛公园"],
  "청량리역": ["Cheongnyangni Station", "清凉里站"],
  "고척스카이돔": ["Gocheok Sky Dome", "高尺天空巨蛋"],
  "서울 일대": ["the Seoul area", "首尔一带"],

  // Cities, walks and their streets.
  "서울": ["Seoul", "首尔"],
  "런던": ["London", "伦敦"],
  "파리": ["Paris", "巴黎"],
  "상하이": ["Shanghai", "上海"],
  "뉴욕": ["New York", "纽约"],
  "도쿄": ["Tokyo", "东京"],
  "광화문에서 숭례문·흥인지문까지": ["Gwanghwamun to Sungnyemun and Heunginjimun", "从光化门到崇礼门、兴仁之门"],
  "트래펄가 광장에서 국회의사당까지": ["Trafalgar Square to the Houses of Parliament", "从特拉法加广场到国会大厦"],
  "샹젤리제, 롱푸앵에서 개선문까지": ["Champs-Élysées, Rond-Point to the Arc de Triomphe", "香榭丽舍大街：从圆点广场到凯旋门"],
  "와이탄 강변과 난징둥루": ["The Bund riverside and Nanjing East Road", "外滩江畔与南京东路"],
  "5번가, 센트럴파크에서 록펠러 센터까지": ["Fifth Avenue, Central Park to Rockefeller Center", "第五大道：从中央公园到洛克菲勒中心"],
  "긴자 주오도리": ["Ginza Chuo-dori", "银座中央通"],
  "세종대로 (숭례문)": ["Sejong-daero (Sungnyemun)", "世宗大路（崇礼门）"],
  "종로 (흥인지문)": ["Jongno (Heunginjimun)", "钟路（兴仁之门）"],
  "와이탄 강변": ["The Bund riverside", "外滩江畔"],
  "난징둥루 (보행가)": ["Nanjing East Road (pedestrian street)", "南京东路（步行街）"],

  // Walk landmarks.
  "광화문 앞": ["Gwanghwamun Gate", "光化门前"],
  "세종대왕상": ["King Sejong statue", "世宗大王像"],
  "이순신 장군상": ["Admiral Yi Sun-sin statue", "李舜臣将军像"],
  "청계광장": ["Cheonggye Plaza", "清溪广场"],
  "서울광장": ["Seoul Plaza", "首尔广场"],
  "숭례문 앞": ["Sungnyemun Gate", "崇礼门前"],
  "보신각": ["Bosingak Pavilion", "普信阁"],
  "탑골공원": ["Tapgol Park", "塔谷公园"],
  "광장시장": ["Gwangjang Market", "广藏市场"],
  "흥인지문 앞": ["Heunginjimun Gate", "兴仁之门前"],
  "트래펄가 광장": ["Trafalgar Square", "特拉法加广场"],
  "호스 가즈": ["Horse Guards", "皇家骑兵卫队"],
  "다우닝가 입구": ["Downing Street entrance", "唐宁街入口"],
  "빅벤": ["Big Ben", "大本钟"],
  "웨스트민스터 다리": ["Westminster Bridge", "威斯敏斯特桥"],
  "그랜드 아미 플라자": ["Grand Army Plaza", "大军广场"],
  "세인트 패트릭 대성당": ["St. Patrick's Cathedral", "圣帕特里克大教堂"],
  "록펠러 센터": ["Rockefeller Center", "洛克菲勒中心"],
  "롱푸앵": ["Rond-Point", "圆点广场"],
  "조르주 생크": ["George V", "乔治五世"],
  "개선문": ["Arc de Triomphe", "凯旋门"],
  "황푸 공원": ["Huangpu Park", "黄浦公园"],
  "난징둥루 끝": ["End of Nanjing East Road", "南京东路尽头"],
  "세관 시계탑": ["Customs House clock tower", "海关钟楼"],
  "와이탄 남쪽": ["South end of the Bund", "外滩南端"],
  "보행가 입구": ["Pedestrian street entrance", "步行街入口"],
  "푸젠중루": ["Fujian Middle Road", "福建中路"],
  "긴자 잇초메": ["Ginza 1-chome", "银座一丁目"],
  "긴자 욘초메 교차로": ["Ginza 4-chome crossing", "银座四丁目路口"],
  "긴자 핫초메": ["Ginza 8-chome", "银座八丁目"],
};

/** Korean composer name → [English, Simplified Chinese]. */
export const COMPOSERS: Record<string, [string, string]> = {
  "모차르트": ["Mozart", "莫扎特"],
  "차이콥스키": ["Tchaikovsky", "柴可夫斯基"],
  "몬티": ["Monti", "蒙蒂"],
  "오펜바흐": ["Offenbach", "奥芬巴赫"],
  "파가니니": ["Paganini", "帕格尼尼"],
  "베토벤": ["Beethoven", "贝多芬"],
  "바흐": ["Bach", "巴赫"],
  "바그너": ["Wagner", "瓦格纳"],
  "생상스": ["Saint-Saëns", "圣-桑"],
  "드뷔시": ["Debussy", "德彪西"],
  "브람스": ["Brahms", "勃拉姆斯"],
  "멘델스존": ["Mendelssohn", "门德尔松"],
  "쇼팽": ["Chopin", "肖邦"],
  "알베니스": ["Albéniz", "阿尔贝尼斯"],
  "슈만": ["Schumann", "舒曼"],
  "텔레만": ["Telemann", "泰勒曼"],
  "푸치니": ["Puccini", "普契尼"],
  "탤리스": ["Tallis", "塔利斯"],
  "슈베르트": ["Schubert", "舒伯特"],
  "헨델": ["Handel", "亨德尔"],
  "사티": ["Satie", "萨蒂"],
  "비발디": ["Vivaldi", "维瓦尔第"],
  "로시니": ["Rossini", "罗西尼"],
  "하이든": ["Haydn", "海顿"],
  "리스트": ["Liszt", "李斯特"],
  "비제": ["Bizet", "比才"],
  "파헬벨": ["Pachelbel", "帕赫贝尔"],
  "베르디": ["Verdi", "威尔第"],
  "수자": ["Sousa", "苏萨"],
  "드보르자크": ["Dvořák", "德沃夏克"],
  "아일랜드 민요": ["Irish folk song", "爱尔兰民歌"],
};

/**
 * Common Chinese titles, keyed by the original title. English shows the original title itself;
 * Chinese uses these where a familiar name exists and the original title otherwise.
 */
export const ZH_TITLES: Record<string, string> = {
  "Rondo alla Turca": "土耳其进行曲",
  "Barcarolle (Hoffmann)": "船歌（《霍夫曼的故事》）",
  "Csárdás": "查尔达什舞曲",
  "Swan Lake: Scene": "天鹅湖：场景",
  "Ah vous dirai-je, maman": "小星星变奏曲",
  "Ode To Joy": "欢乐颂",
  "Ode to Joy": "欢乐颂",
  "The Swan": "天鹅",
  "Danse macabre Op.40": "骷髅之舞 Op.40",
  "La fille aux cheveux de lin": "亚麻色头发的少女",
  "o mio babbino caro": "我亲爱的爸爸",
  "Toccata and Fugue in D minor BWV 565": "D小调托卡塔与赋格 BWV 565",
  "Winterreise D.911": "冬之旅 D.911",
  "Les contes d'Hoffmann": "霍夫曼的故事",
  "Aida": "阿依达",
  "Don Giovanni K.527": "唐璜 K.527",
  "the magic flute-arie": "魔笛（咏叹调）",
  "La gazza ladra": "贼鹊",
  "The Stars and Stripes Forever": "星条旗永不落",
  "A Midsummer Night's Dream overture Op.21": "仲夏夜之梦序曲 Op.21",
  "A Midsummer Night's Dream incidental music Op.61": "仲夏夜之梦配乐 Op.61",
  "Swan Lake": "天鹅湖",
  "Rule Britannia WWV 42": "统治吧，不列颠 WWV 42",
  "Ich habe genug BWV 82": "我已知足 BWV 82",
  "Concerto No. 3 in F major Op. 8 RV 293 Autumn (L'autunno)": "F大调第三协奏曲《秋》Op. 8 RV 293",
};

const OFFSET = /^(.+?)에서 (북동|북서|남동|남서|북|남|동|서)쪽 ([\d.]+)km( 지점)?$/;
const DIR_KEYS = { 북: "n", 북동: "ne", 동: "e", 남동: "se", 남: "s", 남서: "sw", 서: "w", 북서: "nw" } as const;

function lookup(table: Record<string, [string, string]>, name: string, lang: Lang): string | null {
  const known = table[name];
  if (!known) return null;
  return lang === "en" ? known[0] : known[1];
}

/**
 * A place, city, walk or street name from the data, in `lang`. Labels built as
 * "<place>에서 <direction>쪽 <km>km[ 지점]" are put together again around the translated place.
 */
export function placeName(name: string, lang: Lang): string {
  if (lang === "ko" || !name) return name;
  const known = lookup(PLACES, name, lang);
  if (known) return known;
  const m = OFFSET.exec(name);
  if (!m) return name;
  const base = lookup(PLACES, m[1], lang) ?? m[1];
  const dir = translate(lang, `dir.${DIR_KEYS[m[2] as keyof typeof DIR_KEYS]}`);
  return translate(lang, m[4] ? "place.offsetPoint" : "place.offset", { base, dir, km: m[3] });
}

export function composerName(name: string, lang: Lang): string {
  if (lang === "ko") return name;
  return lookup(COMPOSERS, name, lang) ?? name;
}

/** A song's title: Korean as given, English the original, Chinese a common name when there is one. */
export function songTitle(song: { ko?: string; title?: string }, lang: Lang): string {
  const original = song.title || song.ko || "";
  if (lang === "ko") return song.ko || original;
  if (lang === "en") return original;
  return ZH_TITLES[original] ?? original;
}

/** Every name a song may be searched by: its titles and its composer in all three languages. */
export function songAliases(song: { ko: string; title: string; composer: string }): string[] {
  const zhTitle = ZH_TITLES[song.title];
  return [...(zhTitle ? [zhTitle] : []), ...(COMPOSERS[song.composer] ?? [])];
}
