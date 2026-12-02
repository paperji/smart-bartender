/**
 * 레시피 이름 (오프라인 추천 이름 짓기 + AI 이름 점검)
 *  - 오프라인: 기분·상황·날씨 말 + (재료의 맛이나 색) + 음료 종류. 예: '첫사랑 로즈 쿨러', '리프레시 레몬 에이드', '선샤인 진 하이볼'
 *  - 사용자가 붙인 재료 이름(예: 시연용 '핑크물')은 그대로 넣지 않고, 아는 맛이면 맛 이름, 아니면 색 이름으로 바꿈
 *  - 같은 낱말이 두 번 나오거나('핑크 문 핑크물'), 같은 색을 두 번 말하지 않게('핑크 문 로즈') 고름
 *  - AI 이름: 재료 이름이 그대로 들어갔거나('차분한 핑크물빛') 같은 낱말이 겹치거나 너무 길면 위 방식으로 다시 지음
 * 순수 함수.
 */
import type { Recipe, RecipeRequest } from '../types';

const has = (arr: string[], ...keys: string[]) => arr.some((m) => keys.some((k) => m.includes(k)));

/** 기분별 이름 말 — 같은 조건이라도 '다른 레시피'를 누르면 다른 말이 나오도록 여러 개 */
const MOOD_STEMS: [string, string[]][] = [
  ['행복', ['선샤인', '해피 아워', '골든 데이', '스마일']],
  ['설렘', ['핑크 문', '첫사랑', '로즈 블러시', '스위트하트']],
  ['피곤', ['리프레시', '모닝 부스트', '리바이브', '웨이크 업']],
  ['스트레스', ['쿨 다운', '칠 아웃', '브리즈', '릴리프']],
  ['우울', ['블루 스카이', '레인보우', '선라이즈', '웜 허그']],
  ['차분', ['문라이트', '세레니티', '고요한 밤', '소프트 나잇']],
  ['신남', ['파티 팝', '피에스타', '스파클 나잇', '그루브']],
  ['나른', ['선데이', '슬로우 모먼트', '시에스타']],
];
const SITUATION_STEMS: [RegExp, string[]][] = [
  [/데이트/, ['스위트하트', '로즈 블러시', '데이트 나잇']],
  [/파티/, ['파티 팝', '피에스타', '셀러브레이션']],
  [/운동/, ['리차지', '에너지 업', '프레시 스타트']],
  [/휴식/, ['릴랙스', '선데이', '브레이크 타임']],
  [/공부|작업/, ['포커스', '브레이크 타임', '플로우']],
  [/혼술/, ['솔로 나잇', '미드나잇', '마이 타임']],
  [/식사/, ['디너 타임', '비스트로', '브런치']],
];

/** 아는 맛 — 재료 이름에 들어 있으면 이 말로 (먼저 적힌 것이 우선: '파인애플'이 '애플'보다 먼저) */
const FLAVOR_WORDS: [RegExp, string][] = [
  [/파인애플/, '파인애플'],
  [/블루베리/, '블루베리'],
  [/크랜베리/, '크랜베리'],
  [/오렌지|감귤|귤/, '오렌지'],
  [/레몬/, '레몬'],
  [/라임/, '라임'],
  [/자몽/, '자몽'],
  [/유자/, '유자'],
  [/사과|애플/, '애플'],
  [/포도|그레이프/, '그레이프'],
  [/복숭아|피치/, '피치'],
  [/딸기/, '딸기'],
  [/체리/, '체리'],
  [/망고/, '망고'],
  [/석류/, '석류'],
  [/키위/, '키위'],
  [/수박/, '수박'],
  [/매실/, '매실'],
  [/코코넛/, '코코넛'],
  [/진저|생강/, '진저'],
  [/콜라/, '콜라'],
  [/토닉/, '토닉'],
  [/민트/, '민트'],
  [/바닐라/, '바닐라'],
  [/꿀|허니/, '허니'],
  [/말차|녹차/, '말차'],
  [/커피|에스프레소/, '커피'],
  [/요거트|요구르트/, '요거트'],
  [/우유|밀크/, '밀크'],
  [/그레나딘/, '그레나딘'],
  [/보드카/, '보드카'],
  [/^(.*\s)?진$/, '진'],
  [/럼$|^럼/, '럼'],
  [/위스키/, '위스키'],
  [/데킬라|테킬라/, '데킬라'],
  [/와인/, '와인'],
];

/** 맛을 모르는 재료(예: 시연용 '핑크물')는 이름 속 색으로. tokens: 이 색을 이미 말하는 낱말 (겹침 검사용) */
const COLOR_WORDS: { re: RegExp; words: string[]; tokens: string[] }[] = [
  { re: /핑크|분홍|장미/, words: ['로즈', '블러시'], tokens: ['핑크', '로즈', '블러시'] },
  { re: /빨강|빨간|레드|붉/, words: ['루비', '레드'], tokens: ['레드', '루비'] },
  { re: /주황/, words: ['선셋', '코랄'], tokens: ['선셋', '코랄', '선라이즈'] },
  { re: /노랑|노란|옐로|금색/, words: ['골드', '옐로'], tokens: ['골드', '골든', '옐로'] },
  { re: /초록|녹색|그린|연두/, words: ['에메랄드', '그린'], tokens: ['그린', '에메랄드'] },
  { re: /파랑|파란|블루|하늘|푸른/, words: ['아쿠아', '블루', '오션'], tokens: ['블루', '아쿠아', '오션', '스카이'] },
  { re: /보라|퍼플/, words: ['바이올렛', '퍼플'], tokens: ['바이올렛', '퍼플'] },
  { re: /하양|하얀|흰|화이트|투명/, words: ['크리스탈', '화이트'], tokens: ['화이트', '크리스탈', '스노우'] },
  { re: /검정|검은|블랙/, words: ['미드나잇', '블랙'], tokens: ['블랙', '미드나잇'] },
];

/** 어느 색이든 색을 말하는 낱말 — 재료 색을 이름에 넣을 때는 이런 말이 든 기분 말과 섞지 않음 ('핑크 문 아쿠아' ✗) */
const ANY_COLOR_TOKENS = COLOR_WORDS.flatMap((c) => c.tokens);

/** 이름 최대 길이(띄어쓰기 포함) — AI 이름 규칙(15자 이내)보다 조금 짧게 */
const NAME_MAX = 14;

export interface RecipeNameInput {
  moods: string[];
  situation: string;
  cond: string;
  hot: boolean;
  cold: boolean;
  alcoholic: boolean;
  flavor: { sweet: number; sour: number; fizzy: number };
  /** 가장 많이 들어간 무알콜 재료가 우유류 → '라떼' */
  hasDairy: boolean;
  /** 이름에 쓸 재료 후보 — 먼저 적힌 것이 우선 (보통 많이 들어간 순) */
  ingredientNames: string[];
  seed: number;
}

const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean);
/** 두 말이 같은 낱말을 쓰는지 (한쪽이 다른 쪽을 품어도 겹침: '스파클 나잇'·'스파클러') */
function sharesWord(a: string, b: string): boolean {
  return wordsOf(a).some((x) => wordsOf(b).some((y) => x.includes(y) || y.includes(x)));
}

function stemsFor(i: RecipeNameInput): string[] {
  for (const [key, list] of MOOD_STEMS) if (has(i.moods, key)) return list;
  for (const [re, list] of SITUATION_STEMS) if (re.test(i.situation)) return list;
  if (i.cond.includes('비')) return ['레이니', '레인드롭', '빗소리'];
  if (i.cond.includes('눈')) return ['스노우', '화이트 윈터', '첫눈'];
  if (i.hot) return ['썸머', '트로피컬', '오아시스'];
  if (i.cold) return ['윈터', '코지 나잇', '벽난로'];
  return ['하우스', '시그니처', '데일리'];
}

/** 오프라인 추천 레시피 이름 (재료 이름을 그대로 쓰지 않고, 같은 낱말·같은 색을 두 번 말하지 않음) */
export function recipeName(i: RecipeNameInput): string {
  const f = i.flavor;
  const noun = i.alcoholic
    ? f.fizzy >= 3
      ? f.sour >= 3
        ? '피즈'
        : '하이볼'
      : f.sour >= 3
        ? '사워'
        : '칵테일'
    : f.fizzy >= 3
      ? f.sour >= 2
        ? '에이드'
        : '스파클러'
      : i.hasDairy
        ? '라떼'
        : f.sweet >= 3
          ? '펀치'
          : '쿨러';
  const seed = i.seed >>> 0;

  // 재료의 맛(아는 것) → 없으면 색
  const flavors = i.ingredientNames
    .map((n) => FLAVOR_WORDS.find(([re]) => re.test(n.trim()))?.[1])
    .filter((w): w is string => !!w);
  let accent: { word: string; tokens: string[] } | null = null;
  let finalNoun = noun;
  if (flavors.length) {
    accent = { word: flavors[0], tokens: [flavors[0]] };
    // 무알콜 콜라는 '콜라 에이드' 대신 '레몬 콜라'·'콜라'처럼 콜라를 음료 종류로
    if (flavors[0] === '콜라' && !i.alcoholic) {
      const other = flavors.find((w) => w !== '콜라');
      accent = other ? { word: other, tokens: [other] } : null;
      finalNoun = '콜라';
    }
  } else {
    for (const n of i.ingredientNames) {
      const c = COLOR_WORDS.find((x) => x.re.test(n));
      if (c) {
        // 색을 넣을 때는 다른 색 말이 든 기분 말과도 섞지 않음
        accent = { word: c.words[seed % c.words.length], tokens: ANY_COLOR_TOKENS };
        break;
      }
    }
  }
  if (accent && (sharesWord(accent.word, finalNoun) || (finalNoun === '라떼' && accent.word === '밀크'))) accent = null;

  const stems = stemsFor(i);
  const start = seed % stems.length;
  const ordered = stems.map((_, k) => stems[(start + k) % stems.length]);
  const fitNoun = ordered.filter((s) => !sharesWord(s, finalNoun));
  const pool = fitNoun.length ? fitNoun : ordered;
  if (accent) {
    const a = accent;
    for (const s of pool) {
      if (sharesWord(s, a.word) || a.tokens.some((t) => s.includes(t))) continue;
      const full = `${s} ${a.word} ${finalNoun}`;
      if (full.length <= NAME_MAX) return full;
    }
  }
  return `${pool[0]} ${finalNoun}`;
}

// ── AI 이름 점검 ──

/** 이름에 그대로 들어가도 자연스러운 음료 이름 (재료 이름이 이것과 같으면 넣어도 됨) */
const DRINK_WORDS = new Set(['콜라', '사이다', '토닉', '소다', '진저에일', '우유', '레몬', '라임', '진', '럼', '보드카', '위스키', '데킬라', '와인', '맥주']);
/** AI 이름 최대 길이 — 프롬프트는 15자 이내를 요구, 조금 넘는 것은 봐줌 */
const AI_NAME_MAX = 18;

const squash = (s: string) => s.replace(/\s+/g, '');

/**
 * AI 가 지은 이름의 문제 (없으면 null)
 *  - 재료 이름이 그대로 들어감: '핑크물'·'오렌지주스'·'레몬즙'처럼 물/주스/즙/시럽으로 끝나거나 맛을 알 수 없는 사용자 이름
 *  - 같은 낱말이 겹침 ('핑크 문 핑크물', '블루 블루')
 *  - 비었거나 너무 김
 */
export function aiNameProblem(name: string, ingredientNames: readonly string[]): 'EMPTY' | 'LONG' | 'INGREDIENT' | 'REPEAT' | null {
  const n = name.trim();
  if (!n) return 'EMPTY';
  if (n.length > AI_NAME_MAX) return 'LONG';
  const flat = squash(n);
  for (const raw of ingredientNames) {
    const ing = squash(raw ?? '');
    if (ing.length < 2 || !flat.includes(ing)) continue;
    const plainDrink = DRINK_WORDS.has(ing);
    if (!plainDrink || /(물|워터|주스|즙|시럽|원액)$/u.test(ing)) return 'INGREDIENT';
  }
  const words = wordsOf(n.replace(/[^\p{L}\p{N}\s]/gu, ' '));
  for (let a = 0; a < words.length; a++) {
    for (let b = a + 1; b < words.length; b++) {
      const x = words[a];
      const y = words[b];
      if (x === y || (Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x)))) return 'REPEAT';
    }
  }
  return null;
}

/** 사용자 입력에서 이름 짓기에 쓰는 기분·상황·날씨 (offline.ts buildOfflineRecipe 와 같은 판정) */
export function nameMoodOf(u: RecipeRequest['user']) {
  const cond = u.weather?.condition ?? '';
  const temp = u.weather?.tempC;
  return {
    moods: u.moods ?? [],
    situation: u.situation ?? '',
    cond,
    hot: cond.includes('더움') || (typeof temp === 'number' && temp >= 26),
    cold: cond.includes('추움') || cond.includes('눈') || (typeof temp === 'number' && temp <= 5),
  };
}

function hashName(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * AI 레시피 이름 점검 — 문제가 있으면 오프라인 방식(recipeName)으로 다시 짓고 영어 이름은 비움.
 * 문제가 없으면 그대로 돌려줌 (같은 객체).
 */
export function polishAiRecipeName(recipe: Recipe, req: RecipeRequest): Recipe {
  const byPump = new Map(req.ingredients.map((i) => [i.pump, i]));
  const names = [...new Set([...recipe.ingredients.map((i) => i.name), ...req.ingredients.map((i) => i.name)])];
  if (!aiNameProblem(recipe.name, names)) return recipe;
  const alcoholic = recipe.estimatedAbv > 0;
  const parts = recipe.ingredients.map((i) => ({ ...i, info: byPump.get(i.pump) }));
  const isAlc = (p: (typeof parts)[number]) => (p.info?.abv ?? 0) > 0;
  const main = [...parts].sort((a, b) => b.ml - a.ml).find((p) => !isAlc(p));
  const ordered = [...parts].sort((a, b) => (alcoholic ? Number(isAlc(b)) - Number(isAlc(a)) : 0) || b.ml - a.ml);
  const name = recipeName({
    ...nameMoodOf(req.user),
    alcoholic,
    flavor: recipe.flavor,
    hasDairy: main?.info?.category === 'dairy',
    ingredientNames: ordered.map((p) => p.name),
    seed: hashName(recipe.name + JSON.stringify(req.user)),
  });
  return { ...recipe, name, nameEn: '' };
}
