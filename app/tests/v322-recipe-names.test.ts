/// <reference types="node" />
/**
 * v3.2.2 레시피 이름 다듬기
 *  - 오프라인 이름: 재료 이름('핑크물')을 그대로 넣지 않고, 같은 낱말·같은 색을 두 번 말하지 않음 ('핑크 문 핑크물 쿨러' ✗)
 *  - AI 이름: 재료 이름이 그대로 들어갔거나 같은 낱말이 겹치면 앱이 다시 지음 (좋은 이름은 그대로)
 * fetch 는 가짜만 사용 — 실제 Gemini 를 부르지 않음.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { offlineRecipe } from '../src/lib/ai/offline';
import { aiNameProblem, polishAiRecipeName, recipeName } from '../src/lib/ai/recipeName';
import { buildRequest, generateRecipe } from '../src/lib/ai/recommend';
import { defaultSlots, MOODS, SITUATIONS, WEATHER_CHOICES } from '../src/lib/presets';
import type { PumpSlot, Strength, UserInput } from '../src/lib/types';

const slot = (pump: number, name: string, category: PumpSlot['category'], abv = 0): PumpSlot => ({
  pump,
  name,
  category,
  abv,
  capacityMl: 1000,
  remainingMl: 800,
  color: '#fff',
  notes: '',
  updatedAt: 0,
});

/** 시연용: 펌프 4개 모두 식용색소 물 */
const DEMO = [slot(1, '노랑물', 'water'), slot(2, '초록물', 'water'), slot(3, '핑크물', 'water'), slot(4, '파랑물', 'water')];

const input = (over: Partial<UserInput> = {}): UserInput => ({
  moods: [],
  taste: { sweet: 3, sour: 2, bitter: 1, fizzy: 3 },
  strength: 'none',
  weather: null,
  situation: '',
  preference: '',
  cupMl: 200,
  ...over,
});

/** 같은 색을 두 번 말하는지 (예: '핑크 문 로즈', '로즈 블러시 에메랄드') */
const COLOR = ['핑크', '로즈', '블러시', '레드', '루비', '선셋', '코랄', '골드', '골든', '옐로', '그린', '에메랄드', '블루', '아쿠아', '오션', '스카이', '바이올렛', '퍼플', '화이트', '크리스탈', '스노우', '블랙', '미드나잇'];
const colorWords = (name: string) => COLOR.filter((c) => name.includes(c)).length;

function allOfflineNames(slots: PumpSlot[], strength: Strength, adult: boolean): string[] {
  const out: string[] = [];
  const weathers = [null, ...WEATHER_CHOICES.map((condition) => ({ condition, tempC: condition === '더움' ? 30 : condition === '추움' ? -3 : 15 }))];
  for (const m of [...MOODS, '']) {
    for (const situation of ['', ...SITUATIONS]) {
      for (const weather of [weathers[0], weathers[3], weathers[5]]) {
        for (let v = 0; v < 3; v++) {
          const req = buildRequest(input({ moods: m ? [m] : [], situation, weather, strength }), slots, [], 'normal', adult);
          out.push(String((offlineRecipe(req, { variation: v }) as { name: string }).name));
        }
      }
    }
  }
  return out;
}

test('오프라인 이름 (시연용 색 물): 재료 이름·같은 낱말·색 두 번 없이, 14자 이내', () => {
  const names = allOfflineNames(DEMO, 'none', false);
  const demoNames = DEMO.map((s) => s.name);
  for (const n of names) {
    assert.ok(!n.includes('물'), `재료 이름이 들어감: ${n}`);
    assert.equal(aiNameProblem(n, demoNames), null, `이름 문제: ${n}`);
    assert.ok(n.length <= 14, `너무 김: ${n}`);
    assert.ok(colorWords(n) <= 1, `색을 두 번 말함: ${n}`);
  }
  assert.ok(!names.includes('핑크 문 핑크물 쿨러'));
  assert.ok(new Set(names).size >= 20, `이름이 다양해야 함 (${new Set(names).size}개)`);
});

test('오프라인 이름 (기본 재료): 맛 이름은 살리고(오렌지·레몬), 무알콜 콜라는 \'콜라 에이드\' 대신 \'… 콜라\'', () => {
  const slots = defaultSlots();
  const names = allOfflineNames(slots, 'none', false);
  const ing = slots.map((s) => s.name);
  for (const n of names) {
    assert.equal(aiNameProblem(n, ing), null, `이름 문제: ${n}`);
    assert.ok(!/주스|즙/.test(n), `재료 이름이 들어감: ${n}`);
    assert.ok(!/콜라 (에이드|스파클러|펀치|쿨러)/.test(n), `어색한 콜라 이름: ${n}`);
  }
  assert.ok(names.some((n) => n.includes('오렌지')), '오렌지주스 → 오렌지');
});

test('recipeName: 술이 들어가면 술 이름 + 하이볼/사워/피즈, 같은 색·같은 낱말을 피해 기분 말을 고름', () => {
  const base = { moods: [] as string[], situation: '', cond: '', hot: false, cold: false, hasDairy: false, seed: 0 };
  assert.match(recipeName({ ...base, alcoholic: true, flavor: { sweet: 2, sour: 2, fizzy: 4 }, ingredientNames: ['드라이 진', '토닉워터'] }), / 진 하이볼$/);
  assert.match(recipeName({ ...base, alcoholic: true, flavor: { sweet: 2, sour: 4, fizzy: 4 }, ingredientNames: ['보드카', '레몬즙', '탄산수'] }), / 보드카 피즈$/);
  assert.match(recipeName({ ...base, alcoholic: true, flavor: { sweet: 2, sour: 4, fizzy: 0 }, ingredientNames: ['화이트 럼', '라임즙'] }), / 럼 사워$/);
  // '진저에일'은 진이 아님
  assert.ok(!/ 진 /.test(recipeName({ ...base, alcoholic: false, flavor: { sweet: 3, sour: 1, fizzy: 4 }, ingredientNames: ['진저에일'] })));
  // 우유가 주재료면 라떼, '밀크 라떼'처럼 겹치지 않음
  const latte = recipeName({ ...base, alcoholic: false, hasDairy: true, flavor: { sweet: 3, sour: 0, fizzy: 0 }, ingredientNames: ['우유', '딸기시럽'] });
  assert.match(latte, /라떼$/);
  assert.ok(!latte.includes('밀크'), latte);
  // 설렘 + 핑크물: 어떤 시드에서도 '핑크 문 로즈/블러시'처럼 색이 겹치지 않음
  for (let seed = 0; seed < 40; seed++) {
    const n = recipeName({ ...base, moods: ['설렘'], seed, alcoholic: false, flavor: { sweet: 0, sour: 0, fizzy: 0 }, ingredientNames: ['핑크물', '노랑물'] });
    assert.ok(colorWords(n) <= 1, n);
    assert.ok(!n.includes('물'), n);
  }
  // 우울(블루 스카이) + 블루베리: '블루'가 두 번 나오지 않음
  for (let seed = 0; seed < 20; seed++) {
    const n = recipeName({ ...base, moods: ['우울'], seed, alcoholic: false, flavor: { sweet: 3, sour: 1, fizzy: 0 }, ingredientNames: ['블루베리주스'] });
    assert.ok(n.split('블루').length <= 2, n);
  }
  // 신남(스파클 나잇) + 스파클러: '스파클'이 두 번 나오지 않음
  for (let seed = 0; seed < 20; seed++) {
    const n = recipeName({ ...base, moods: ['신남'], seed, alcoholic: false, flavor: { sweet: 2, sour: 0, fizzy: 4 }, ingredientNames: ['사이다'] });
    assert.ok(n.split('스파클').length <= 2, n);
  }
});

test('aiNameProblem: 재료 이름 그대로·같은 낱말 반복·빈 이름·너무 긴 이름을 잡고, 좋은 이름은 통과', () => {
  const ing = ['노랑물', '초록물', '핑크물', '파랑물', '오렌지주스', '레몬즙', '콜라', '사이다'];
  assert.equal(aiNameProblem('핑크 문 핑크물 쿨러', ing), 'INGREDIENT');
  assert.equal(aiNameProblem('차분한 핑크물빛', ing), 'INGREDIENT');
  assert.equal(aiNameProblem('오렌지주스 스파클', ing), 'INGREDIENT');
  assert.equal(aiNameProblem('레몬즙 하이볼', ing), 'INGREDIENT');
  assert.equal(aiNameProblem('블루 블루베리 쿨러', ing), 'REPEAT');
  assert.equal(aiNameProblem('핑크 핑크빛 하루', ing), 'REPEAT');
  assert.equal(aiNameProblem('  ', ing), 'EMPTY');
  assert.equal(aiNameProblem('아주아주 길고 긴 이름을 가진 특별한 음료', ing), 'LONG');
  for (const ok of ['로즈 선셋 벨벳', '에메랄드 시트러스', '골든 오로라 피즈', '첫눈 오는 밤', '레몬 콜라 하이볼', '설렘 무지개빛', '해피 선샤인']) {
    assert.equal(aiNameProblem(ok, ing), null, ok);
  }
});

test('polishAiRecipeName: 문제 있는 AI 이름만 다시 짓고 영어 이름은 비움', () => {
  const req = buildRequest(input({ moods: ['설렘'] }), DEMO, [], 'normal', false);
  const recipe = {
    name: '핑크 문 핑크물 쿨러',
    nameEn: 'Pink Moon Pink Water Cooler',
    description: '',
    reason: '',
    ingredients: [
      { pump: 3, name: '핑크물', ml: 120 },
      { pump: 1, name: '노랑물', ml: 80 },
    ],
    totalMl: 200,
    estimatedAbv: 0,
    flavor: { sweet: 0, sour: 0, bitter: 0, fizzy: 0, strength: 0 },
    garnish: '',
    tips: '',
    suggestions: [],
  };
  const fixed = polishAiRecipeName(recipe, req);
  assert.notEqual(fixed.name, recipe.name);
  assert.equal(aiNameProblem(fixed.name, DEMO.map((s) => s.name)), null, fixed.name);
  assert.ok(!fixed.name.includes('물'), fixed.name);
  assert.equal(fixed.nameEn, '');
  assert.deepEqual(fixed.ingredients, recipe.ingredients, '이름만 바뀜');
  const good = { ...recipe, name: '로즈 선셋 벨벳', nameEn: 'Rose Sunset Velvet' };
  assert.equal(polishAiRecipeName(good, req), good, '좋은 이름은 그대로');
});

/** fetch 를 가짜 Gemini 응답으로 바꿔 실행 */
async function withFakeGemini<T>(recipe: unknown, fn: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any) => {
    if (!String(url).startsWith('https://generativelanguage.googleapis.com/')) throw new TypeError(`가짜 fetch: ${url}`);
    const text = JSON.stringify({ recipe, explore: [] });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
}

const aiRaw = (name: string, nameEn: string) => ({
  name,
  nameEn,
  description: '노랑물과 핑크물을 섞은 음료',
  reason: '설레는 날에 어울려요.',
  ingredients: [
    { pump: 3, name: '핑크물', ml: 120 },
    { pump: 1, name: '노랑물', ml: 80 },
  ],
  estimatedAbv: 0,
  flavor: { sweet: 1, sour: 0, bitter: 0, fizzy: 0, strength: 0 },
  garnish: '',
  tips: '',
  suggestions: [],
});

test('generateRecipe (AI): 재료 이름이 든 AI 이름은 앱이 다시 짓고, 좋은 이름은 그대로', async () => {
  const opts = { input: input({ moods: ['설렘'] }), slots: DEMO, aiMode: 'ai' as const, aiKey: 'test-key-not-real', aiModel: 'gemini-2.5-flash' };
  const bad = await withFakeGemini(aiRaw('핑크 문 핑크물 쿨러', 'Pink Moon Pink Water Cooler'), () => generateRecipe(opts));
  assert.equal(bad.source, 'direct');
  assert.ok(bad.recipe && !bad.recipe.name.includes('물'), String(bad.recipe?.name));
  assert.equal(aiNameProblem(bad.recipe!.name, DEMO.map((s) => s.name)), null, bad.recipe!.name);
  assert.equal(bad.recipe!.nameEn, '');
  const good = await withFakeGemini(aiRaw('로즈 선셋 벨벳', 'Rose Sunset Velvet'), () => generateRecipe(opts));
  assert.equal(good.recipe?.name, '로즈 선셋 벨벳');
  assert.equal(good.recipe?.nameEn, 'Rose Sunset Velvet');
});
