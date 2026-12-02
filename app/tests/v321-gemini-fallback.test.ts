/// <reference types="node" />
/**
 * v3.2.1 Gemini 가 붐빌 때 다른 모델로 — 가짜 fetch 만 씀(실제 AI 호출·실제 키 없음)
 * 2026-12-02 실기: 고른 gemini-3.6-flash 가 503 "high demand" 또는 29~71초(앱 제한 25초) → 오프라인 추천만 나옴.
 *  - callGeminiWithFallback: 고른 모델 실패(503·429·404·빈 응답)면 바로, 늦으면 hedgeMs 뒤 대신 모델도 함께 → 먼저 온 답
 *  - 키·크레딧·인터넷·요청 형식 문제는 모델을 바꿔도 같으므로 고른 모델 한 번으로 끝
 *  - 끝나면 남은 요청은 끊음(signal), 전체 시간이 지나면 TIMEOUT
 *  - generateRecipe: 실제로 답한 모델을 result.model 에, 안내 문구 맨 앞에 busyModelNotice
 *  - 붐빔 기억: 고른 모델이 붐볐으면 5분 동안은 기다리지 않고 처음부터 대신 모델도 함께 (함께 부른 요청에서 진 것만으로는 늘리지 않음)
 *  - 대신 모델을 쓴 이유(switchReason)별 안내 — 모델 이름이 틀리면(404) 설정에서 확인하라고, pro 모델은 18초까지 기다림
 *  - fetchJson: 밖에서 넘긴 signal 로 끊기면 TIMEOUT 코드의 AiError
 *  - 공유 서버 연결 실패 문구: 인터넷이 되는데도 안 되면 서버가 쉬는 중이라고 알려 줌
 */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { AiError, fetchJson } from '../src/lib/ai/aiCommon';
import {
  callAi,
  callGeminiWithFallback,
  GEMINI_BUSY_MEMORY_MS,
  GEMINI_FALLBACK_MODELS,
  GEMINI_HEDGE_MS,
  GEMINI_HEDGE_SLOW_MS,
  geminiHedgeMsFor,
  geminiRecentlyBusy,
  geminiRetryable,
  resetGeminiBusy,
} from '../src/lib/ai/aiClient';
import { buildRequest, busyModelNotice, generateRecipe } from '../src/lib/ai/recommend';
import { defaultSlots } from '../src/lib/presets';
import { SHARE_ERROR_TEXT } from '../src/lib/share/api';
import type { UserInput } from '../src/lib/types';

const FAKE_KEY = 'gemini-key-not-real-0000-abcd';
const input: UserInput = {
  moods: ['상쾌함'],
  taste: { sweet: 3, sour: 2, bitter: 0, fizzy: 3 },
  strength: 'none',
  weather: null,
  situation: '',
  preference: '',
  cupMl: 200,
};
const req = buildRequest(input, defaultSlots());
const RECIPE = { name: '테스트 에이드', ingredients: [{ pump: 1, name: '사이다', ml: 150 }, { pump: 2, name: '오렌지주스', ml: 50 }] };

type Plan = { status?: number; body?: unknown; delayMs?: number; hang?: boolean; throws?: 'network' };
interface Call {
  model: string;
  signal: AbortSignal | null;
  aborted: () => boolean;
}

const ok = (name = RECIPE.name) => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ recipe: { ...RECIPE, name }, explore: [] }) }] } }] } });
const busy = { status: 503, body: { error: { code: 503, message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.', status: 'UNAVAILABLE' } } };
const quota = { status: 429, body: { error: { code: 429, message: 'You exceeded your current quota', status: 'RESOURCE_EXHAUSTED' } } };
const noModel = { status: 404, body: { error: { code: 404, message: 'models/x is not found', status: 'NOT_FOUND' } } };
const badKey = { status: 400, body: { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } } };
const empty = { status: 200, body: { candidates: [{ content: { parts: [] }, finishReason: 'OTHER' }] } };

/** 모델별로 정한 응답을 주는 가짜 fetch (signal 로 끊으면 AbortError) */
async function withGemini<T>(plans: Record<string, Plan | Plan[]>, fn: (calls: Call[]) => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  const calls: Call[] = [];
  const seen: Record<string, number> = {};
  globalThis.fetch = (async (url: any, init?: RequestInit) => {
    const m = /models\/([^:]+):generateContent/.exec(String(url));
    const model = m ? decodeURIComponent(m[1]) : '?';
    const signal = init?.signal ?? null;
    calls.push({ model, signal, aborted: () => !!signal?.aborted });
    const p0 = plans[model] ?? { status: 404, body: { error: { code: 404, message: `no plan for ${model}` } } };
    const n = (seen[model] = (seen[model] ?? 0) + 1);
    const p = Array.isArray(p0) ? p0[Math.min(n - 1, p0.length - 1)] : p0;
    const abortErr = () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    if (signal?.aborted) throw abortErr();
    await new Promise<void>((resolve, reject) => {
      if (p.hang) {
        signal?.addEventListener('abort', () => reject(abortErr()), { once: true });
        return;
      }
      const t = setTimeout(resolve, p.delayMs ?? 0);
      signal?.addEventListener('abort', () => (clearTimeout(t), reject(abortErr())), { once: true });
    });
    if (p.throws === 'network') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(p.body ?? null), { status: p.status ?? 200 });
  }) as typeof fetch;
  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = real;
  }
}

const P = 'gemini-3.6-flash';
const [F1, F2, F3] = GEMINI_FALLBACK_MODELS;
const recipeName = (raw: { recipe: unknown }) => (raw.recipe as { name: string }).name;

// 붐빔 기억은 모듈 상태라 테스트마다 지움
beforeEach(() => resetGeminiBusy());

test('대신 모델 목록: 3개, 고른 기본 모델과 겹치지 않음, 기다리는 시간은 전체 제한(25초)보다 짧음', () => {
  assert.deepEqual([...GEMINI_FALLBACK_MODELS], ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest']);
  assert.ok(!GEMINI_FALLBACK_MODELS.includes(P));
  assert.ok(GEMINI_HEDGE_MS > 0 && GEMINI_HEDGE_MS < 25000);
});

test('geminiRetryable: 503·429·404·시간 초과·빈 응답은 다른 모델로, 키·크레딧·인터넷·요청 형식은 그대로 실패', () => {
  for (const c of ['UPSTREAM', 'RATE_LIMIT', 'MODEL', 'TIMEOUT', undefined]) assert.equal(geminiRetryable(new AiError('x', c)), true, String(c));
  for (const c of ['AUTH', 'BILLING', 'NETWORK', 'BAD_REQUEST']) assert.equal(geminiRetryable(new AiError('x', c)), false, c);
});

test('고른 모델이 503(high demand) → 바로 대신 모델 → 그 답을 씀, model = 대신 모델', async () => {
  const t0 = Date.now();
  const r = await withGemini({ [P]: busy, [F1]: ok('대신 1') }, async (calls) => {
    const raw = await callGeminiWithFallback(FAKE_KEY, req, P, 25000);
    assert.deepEqual(calls.map((c) => c.model), [P, F1]);
    return raw;
  });
  assert.equal(r.model, F1);
  assert.equal(recipeName(r), '대신 1');
  assert.ok(Date.now() - t0 < 2000, '503 이면 hedge 시간을 기다리지 않음');
});

test('대신 모델도 503·404 → 다음 대신 모델로', async () => {
  const r = await withGemini({ [P]: busy, [F1]: busy, [F2]: noModel, [F3]: ok('대신 3') }, async (calls) => {
    const raw = await callGeminiWithFallback(FAKE_KEY, req, P, 25000);
    assert.deepEqual(calls.map((c) => c.model), [P, F1, F2, F3]);
    return raw;
  });
  assert.equal(r.model, F3);
});

test('고른 모델이 429·404·빈 응답이어도 대신 모델로', async () => {
  for (const bad of [quota, noModel, empty]) {
    const r = await withGemini({ [P]: bad, [F1]: ok() }, () => callGeminiWithFallback(FAKE_KEY, req, P, 25000));
    assert.equal(r.model, F1, JSON.stringify(bad.body).slice(0, 40));
  }
});

test('키 오류(API_KEY_INVALID)는 다른 모델을 부르지 않고 바로 AUTH', async () => {
  await withGemini({ [P]: badKey, [F1]: ok() }, async (calls) => {
    await assert.rejects(callGeminiWithFallback(FAKE_KEY, req, P, 25000), (e: unknown) => e instanceof AiError && e.code === 'AUTH');
    assert.deepEqual(calls.map((c) => c.model), [P]);
  });
});

test('인터넷 연결 실패도 다른 모델을 부르지 않고 바로 NETWORK', async () => {
  await withGemini({ [P]: { throws: 'network' }, [F1]: ok() }, async (calls) => {
    await assert.rejects(callGeminiWithFallback(FAKE_KEY, req, P, 25000), (e: unknown) => e instanceof AiError && e.code === 'NETWORK');
    assert.equal(calls.length, 1);
  });
});

test('고른 모델이 늦으면 hedgeMs 뒤 대신 모델도 부르고, 먼저 온 답을 씀 — 늦은 요청은 끊음', async () => {
  await withGemini({ [P]: { ...ok('고른 것'), delayMs: 400 }, [F1]: { ...ok('대신 1'), delayMs: 20 } }, async (calls) => {
    const raw = await callGeminiWithFallback(FAKE_KEY, req, P, 5000, { hedgeMs: 50 });
    assert.equal(raw.model, F1);
    assert.equal(recipeName(raw), '대신 1');
    assert.equal(raw.switchReason, 'SLOW');
    assert.deepEqual(calls.map((c) => c.model), [P, F1]);
    assert.equal(calls[0].aborted(), true, '고른 모델 요청은 끊김');
  });
});

test('고른 모델이 hedgeMs 를 넘겼어도 대신 모델보다 먼저 답하면 고른 모델의 답', async () => {
  await withGemini({ [P]: { ...ok('고른 것'), delayMs: 120 }, [F1]: { ...ok('대신 1'), delayMs: 400 } }, async (calls) => {
    const raw = await callGeminiWithFallback(FAKE_KEY, req, P, 5000, { hedgeMs: 50 });
    assert.equal(raw.model, P);
    assert.equal(recipeName(raw), '고른 것');
    assert.equal(calls[1].aborted(), true, '대신 모델 요청은 끊김');
  });
});

test('hedgeMs 안에 답하면 대신 모델은 부르지 않음', async () => {
  await withGemini({ [P]: { ...ok('고른 것'), delayMs: 10 }, [F1]: ok() }, async (calls) => {
    const raw = await callGeminiWithFallback(FAKE_KEY, req, P, 5000, { hedgeMs: 200 });
    assert.equal(raw.model, P);
    await new Promise((r) => setTimeout(r, 260));
    assert.deepEqual(calls.map((c) => c.model), [P], 'hedge 타이머가 정리됨');
  });
});

test('고른 모델이 늦은 채로 대신 모델이 모두 실패하면 고른 모델을 끝까지 기다림', async () => {
  await withGemini({ [P]: { ...ok('고른 것'), delayMs: 200 }, [F1]: busy, [F2]: busy, [F3]: busy }, async (calls) => {
    const raw = await callGeminiWithFallback(FAKE_KEY, req, P, 5000, { hedgeMs: 20 });
    assert.equal(raw.model, P);
    assert.equal(calls.length, 4);
  });
});

test('모두 503 → 고른 모델의 오류(UPSTREAM, Google 원문)로 실패', async () => {
  await withGemini({ [P]: busy, [F1]: busy, [F2]: busy, [F3]: busy }, async (calls) => {
    await assert.rejects(
      callGeminiWithFallback(FAKE_KEY, req, P, 25000),
      (e: unknown) => e instanceof AiError && e.code === 'UPSTREAM' && /high demand/.test(e.message),
    );
    assert.equal(calls.length, 4);
  });
});

test('전체 시간이 지나면 모두 끊고 TIMEOUT', async () => {
  await withGemini({ [P]: { hang: true }, [F1]: { hang: true }, [F2]: { hang: true }, [F3]: { hang: true } }, async (calls) => {
    const t0 = Date.now();
    await assert.rejects(callGeminiWithFallback(FAKE_KEY, req, P, 1700, { hedgeMs: 50 }), (e: unknown) => e instanceof AiError && e.code === 'TIMEOUT');
    const took = Date.now() - t0;
    assert.ok(took >= 1650 && took < 2500, `${took}ms`);
    assert.deepEqual(calls.map((c) => c.model), [P, F1], '대신 모델은 하나만 떠서 기다림(실패해야 다음)');
    for (const c of calls) assert.equal(c.aborted(), true, `${c.model} 끊김`);
  });
});

test('남은 시간이 1.5초보다 짧으면 대신 모델을 새로 부르지 않음 (보내 봐야 시간 안에 못 옴)', async () => {
  await withGemini({ [P]: { hang: true }, [F1]: ok() }, async (calls) => {
    await assert.rejects(callGeminiWithFallback(FAKE_KEY, req, P, 300, { hedgeMs: 50 }), (e: unknown) => e instanceof AiError && e.code === 'TIMEOUT');
    assert.deepEqual(calls.map((c) => c.model), [P]);
    assert.equal(calls[0].aborted(), true);
  });
  // 고른 모델이 503 으로 끝났는데 남은 시간이 짧으면 → 대신 모델 없이 고른 모델의 오류
  await withGemini({ [P]: { ...busy, delayMs: 50 }, [F1]: ok() }, async (calls) => {
    await assert.rejects(callGeminiWithFallback(FAKE_KEY, req, P, 600), (e: unknown) => e instanceof AiError && e.code === 'UPSTREAM');
    assert.deepEqual(calls.map((c) => c.model), [P]);
  });
});

test('fallbacks: [] 이면 예전처럼 고른 모델만 (503 → UPSTREAM)', async () => {
  await withGemini({ [P]: busy, [F1]: ok() }, async (calls) => {
    await assert.rejects(callGeminiWithFallback(FAKE_KEY, req, P, 25000, { fallbacks: [] }), (e: unknown) => e instanceof AiError && e.code === 'UPSTREAM');
    assert.equal(calls.length, 1);
  });
});

test('고른 모델이 대신 모델 목록에 있으면 두 번 부르지 않음', async () => {
  await withGemini({ [F1]: busy, [F2]: ok('대신 2') }, async (calls) => {
    const raw = await callGeminiWithFallback(FAKE_KEY, req, F1, 25000);
    assert.equal(raw.model, F2);
    assert.deepEqual(calls.map((c) => c.model), [F1, F2]);
  });
});

test('callAi(gemini) 도 붐비면 대신 모델로', async () => {
  const raw = await withGemini({ [P]: busy, [F1]: ok() }, () => callAi('gemini', FAKE_KEY, req, P, 25000));
  assert.equal(raw.model, F1);
});

test('generateRecipe: 대신 모델이 만든 레시피는 AI 레시피(direct)로, model = 대신 모델, 맨 앞에 안내', async () => {
  const r = await withGemini({ [P]: busy, [F1]: ok() }, () =>
    generateRecipe({ input, slots: defaultSlots(), aiMode: 'ai', aiProvider: 'gemini', aiKey: FAKE_KEY, aiModel: P }),
  );
  assert.equal(r.source, 'direct');
  assert.equal(r.provider, 'gemini');
  assert.equal(r.model, F1);
  assert.equal(r.fallbackReason, undefined);
  assert.equal(r.warnings[0], busyModelNotice(P, F1));
  assert.match(r.warnings[0], /^고른 모델\(gemini-3\.6-flash\)이 붐벼서 gemini-2\.5-flash 로 만들었어요\.$/);
});

test('generateRecipe: 고른 모델이 답하면 안내 없음, model = 고른 모델', async () => {
  const r = await withGemini({ [P]: ok() }, () =>
    generateRecipe({ input, slots: defaultSlots(), aiMode: 'ai', aiProvider: 'gemini', aiKey: FAKE_KEY, aiModel: P }),
  );
  assert.equal(r.source, 'direct');
  assert.equal(r.model, P);
  assert.ok(!r.warnings.some((w) => w.includes('붐벼서')));
});

test('generateRecipe: 모두 붐비면 오프라인 추천 + 원인(UPSTREAM)', async () => {
  const r = await withGemini({ [P]: busy, [F1]: busy, [F2]: busy, [F3]: busy }, () =>
    generateRecipe({ input, slots: defaultSlots(), aiMode: 'ai', aiProvider: 'gemini', aiKey: FAKE_KEY, aiModel: P }),
  );
  assert.equal(r.source, 'offline');
  assert.equal(r.fallbackCode, 'UPSTREAM');
  assert.match(r.fallbackReason ?? '', /high demand/);
  assert.ok(!(r.fallbackReason ?? '').includes(FAKE_KEY));
});

test('fetchJson: 밖에서 넘긴 signal 로 끊으면 TIMEOUT 코드 (이미 끊긴 signal 이면 보내자마자)', async () => {
  await withGemini({ [P]: { hang: true } }, async () => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${P}:generateContent`;
    const c = new AbortController();
    const p = fetchJson(url, { method: 'POST', signal: c.signal }, 5000);
    setTimeout(() => c.abort(), 20);
    await assert.rejects(p, (e: unknown) => e instanceof AiError && e.code === 'TIMEOUT');
    const c2 = new AbortController();
    c2.abort();
    await assert.rejects(fetchJson(url, { method: 'POST', signal: c2.signal }, 5000), (e: unknown) => e instanceof AiError && e.code === 'TIMEOUT');
  });
});

test('공유 서버 연결 실패 문구: 인터넷 확인 + 인터넷이 되는데도 안 되면 서버가 쉬는 중이라고 알려 줌', () => {
  assert.match(SHARE_ERROR_TEXT.NETWORK, /인터넷 연결을 확인해 주세요/);
  assert.match(SHARE_ERROR_TEXT.NETWORK, /서버가 쉬는 중/);
  assert.match(SHARE_ERROR_TEXT.NETWORK, /1주일/);
});

test('붐빔 기억: 고른 모델이 503 이었으면 다음 요청은 기다리지 않고 처음부터 대신 모델도 함께 (고른 모델도 부름)', async () => {
  await withGemini({ [P]: busy, [F1]: ok() }, () => callGeminiWithFallback(FAKE_KEY, req, P, 25000));
  assert.equal(geminiRecentlyBusy(P), true);
  assert.ok(GEMINI_BUSY_MEMORY_MS >= 60_000);
  const t0 = Date.now();
  await withGemini({ [P]: { ...ok('고른 것'), delayMs: 3000 }, [F1]: { ...ok('대신 1'), delayMs: 20 } }, async (calls) => {
    const raw = await callGeminiWithFallback(FAKE_KEY, req, P, 25000);
    assert.equal(raw.model, F1);
    assert.deepEqual(calls.map((c) => c.model), [P, F1], '고른 모델도 함께 부름');
  });
  assert.ok(Date.now() - t0 < 1500, '10초(hedge)를 기다리지 않음');
});

test('붐빔 기억: 함께 부른 요청에서 대신 모델이 먼저 답해도 기억을 늘리지 않음 (회복한 고른 모델이 영영 안 쓰이지 않게 — 검토 C1)', async () => {
  await withGemini({ [P]: busy, [F1]: ok() }, () => callGeminiWithFallback(FAKE_KEY, req, P, 25000));
  const t2 = Date.now();
  // 고른 모델은 회복(300ms) — 다만 대신 모델(50ms)이 더 빨라 이김
  const raw = await withGemini({ [P]: { ...ok('고른 것'), delayMs: 300 }, [F1]: { ...ok('대신 1'), delayMs: 50 } }, () =>
    callGeminiWithFallback(FAKE_KEY, req, P, 25000),
  );
  assert.equal(raw.model, F1);
  assert.equal(raw.switchReason, 'RECENT');
  assert.equal(geminiRecentlyBusy(P, t2 + GEMINI_BUSY_MEMORY_MS), false, '처음 기억한 때(5분 뒤)에 끝남 — 늘어나지 않음');
  assert.equal(geminiRecentlyBusy(P), true, '처음 기억은 그대로');
});

test('대신 모델을 쓴 이유(switchReason)와 붐빔 기억: 503·429·늦음은 붐빔, 404·빈 응답은 붐빔 아님', async () => {
  const cases: Array<[Plan, string, boolean]> = [
    [busy, 'BUSY', true],
    [quota, 'RATE_LIMIT', true],
    [noModel, 'MODEL', false],
    [empty, 'FAILED', false],
  ];
  for (const [plan, reason, marks] of cases) {
    resetGeminiBusy();
    const raw = await withGemini({ [P]: plan, [F1]: ok() }, () => callGeminiWithFallback(FAKE_KEY, req, P, 25000));
    assert.equal(raw.switchReason, reason, reason);
    assert.equal(geminiRecentlyBusy(P), marks, `${reason} 붐빔 기억`);
  }
  // 기다리는 시간을 다 채운 뒤 대신 모델이 이김 → SLOW, 붐빔으로 기억
  resetGeminiBusy();
  const slow = await withGemini({ [P]: { ...ok(), delayMs: 400 }, [F1]: { ...ok(), delayMs: 20 } }, () =>
    callGeminiWithFallback(FAKE_KEY, req, P, 5000, { hedgeMs: 50 }),
  );
  assert.equal(slow.switchReason, 'SLOW');
  assert.equal(geminiRecentlyBusy(P), true);
  // 고른 모델이 답하면 이유 없음
  resetGeminiBusy();
  const own = await withGemini({ [P]: ok() }, () => callGeminiWithFallback(FAKE_KEY, req, P, 25000));
  assert.equal(own.switchReason, undefined);
});

test('busyModelNotice: 이유마다 문구 — 모델이 없으면 붐빔이 아니라 설정에서 이름 확인 (검토 C2·C3)', () => {
  assert.equal(busyModelNotice(P, F1), `고른 모델(${P})이 붐벼서 ${F1} 로 만들었어요.`);
  assert.equal(busyModelNotice(P, F1, 'BUSY'), busyModelNotice(P, F1));
  assert.match(busyModelNotice('gemini-3.6-flsh', F1, 'MODEL'), /^고른 모델\(gemini-3\.6-flsh\)을 이 키로 찾을 수 없어서 gemini-2\.5-flash 로 만들었어요\. 설정에서 모델 이름을 확인해 주세요\.$/);
  assert.match(busyModelNotice(P, F1, 'RATE_LIMIT'), /사용량 한도에 걸려서/);
  assert.match(busyModelNotice(P, F1, 'SLOW'), /답이 늦어서/);
  assert.match(busyModelNotice(P, F1, 'RECENT'), /조금 전까지 붐벼서, 먼저 답한/);
  assert.match(busyModelNotice(P, F1, 'FAILED'), /레시피를 주지 않아서/);
  for (const r of ['MODEL', 'RATE_LIMIT', 'SLOW', 'RECENT', 'FAILED'] as const) assert.ok(!busyModelNotice(P, F1, r).includes('붐벼서 ') || r === 'RECENT', r);
});

test('generateRecipe: 고른 모델 이름이 틀리면(404) 대신 모델로 만들고 "설정에서 모델 이름 확인" 안내', async () => {
  const bad = 'gemini-3.6-flsh';
  const r = await withGemini({ [bad]: noModel, [F1]: ok() }, () =>
    generateRecipe({ input, slots: defaultSlots(), aiMode: 'ai', aiProvider: 'gemini', aiKey: FAKE_KEY, aiModel: bad }),
  );
  assert.equal(r.source, 'direct');
  assert.equal(r.model, F1);
  assert.equal(r.warnings[0], busyModelNotice(bad, F1, 'MODEL'));
  assert.equal(geminiRecentlyBusy(bad), false);
});

test('pro 모델(원래 느림)은 18초까지 혼자 기다림, 그 밖에는 10초', () => {
  assert.equal(geminiHedgeMsFor('gemini-3.6-flash'), GEMINI_HEDGE_MS);
  assert.equal(geminiHedgeMsFor('gemini-3.5-flash-lite'), GEMINI_HEDGE_MS);
  for (const m of ['gemini-2.5-pro', 'gemini-pro-latest', 'gemini-3.1-pro-preview', 'gemini-3.1-pro-preview-customtools']) assert.equal(geminiHedgeMsFor(m), GEMINI_HEDGE_SLOW_MS, m);
  assert.ok(GEMINI_HEDGE_SLOW_MS > GEMINI_HEDGE_MS && GEMINI_HEDGE_SLOW_MS + 3000 < 25000, '대신 모델이 답할 시간(약 3초)은 남김');
});

test('붐빔 기억: 고른 모델이 다시 이기면 지워지고, 대신 모델이 이기면 남음', async () => {
  await withGemini({ [P]: busy, [F1]: ok() }, () => callGeminiWithFallback(FAKE_KEY, req, P, 25000));
  assert.equal(geminiRecentlyBusy(P), true);
  // 붐빔 기억 중: 고른 모델이 먼저 답함 → 기억 지움
  await withGemini({ [P]: { ...ok('고른 것'), delayMs: 10 }, [F1]: { ...ok(), delayMs: 300 } }, async () => {
    const raw = await callGeminiWithFallback(FAKE_KEY, req, P, 25000);
    assert.equal(raw.model, P);
  });
  assert.equal(geminiRecentlyBusy(P), false);
  // 기억이 없으면 hedge 시간 안에 답한 고른 모델만 부름
  await withGemini({ [P]: ok() }, async (calls) => {
    await callGeminiWithFallback(FAKE_KEY, req, P, 25000);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(calls.length, 1);
  });
});

test('붐빔 기억: 시간 초과도 붐빔, 키 오류·인터넷 오류는 붐빔이 아님', async () => {
  await withGemini({ [P]: { hang: true } }, () =>
    assert.rejects(callGeminiWithFallback(FAKE_KEY, req, P, 200, { fallbacks: [] }), (e: unknown) => e instanceof AiError && e.code === 'TIMEOUT'),
  );
  assert.equal(geminiRecentlyBusy(P), true);
  resetGeminiBusy();
  await withGemini({ [P]: badKey }, () => assert.rejects(callGeminiWithFallback(FAKE_KEY, req, P, 25000)));
  await withGemini({ [P]: { throws: 'network' } }, () => assert.rejects(callGeminiWithFallback(FAKE_KEY, req, P, 25000)));
  assert.equal(geminiRecentlyBusy(P), false);
});
