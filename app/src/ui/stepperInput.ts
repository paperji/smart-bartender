/**
 * NumberStepper 직접 입력 — 숫자를 눌러 키보드로 넣은 글자를 값으로 바꿈 (순수 함수, tests/stepper-input.test.ts)
 */

/** step 의 소수 자리 수 (10 → 0, 0.5 → 1, 0.25 → 2) */
export function decimalsOf(step: number): number {
  if (!Number.isFinite(step) || Number.isInteger(step)) return 0;
  const s = String(step);
  const i = s.indexOf('.');
  return i < 0 ? 0 : Math.min(4, s.length - i - 1);
}

/** 입력 결과 — 범위 밖(low·high)이면 값을 바꾸지 않고 안내만 */
export type StepperParse = { ok: true; value: number } | { ok: false; reason: 'empty' | 'nan' | 'low' | 'high' };

/**
 * 입력 글자 → 값.
 * - 쉼표(1,000)·띄어쓰기·끝의 단위(750ml, 40%)는 무시
 * - step 칸에 맞추지 않음 (355ml 캔처럼 칸 사이 값도 넣을 수 있게) — 소수 자리만 step 에 맞춤
 * - min~max 밖이면 자르지 않고 low·high (잘못 친 '7' 이 최솟값으로 들어가 남은 양까지 줄이는 일 막기)
 */
export function parseStepperInput(text: string, min: number, max: number, step: number, unit?: string): StepperParse {
  let t = text.replace(/[\s,]/g, '');
  if (unit) {
    const u = unit.replace(/\s/g, '').toLowerCase();
    if (u && t.toLowerCase().endsWith(u)) t = t.slice(0, t.length - u.length);
  }
  if (!t) return { ok: false, reason: 'empty' };
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return { ok: false, reason: 'nan' };
  const n = Number(t);
  if (!Number.isFinite(n)) return { ok: false, reason: 'nan' };
  const f = 10 ** decimalsOf(step);
  const r = Math.round(n * f) / f;
  if (r < min) return { ok: false, reason: 'low' };
  if (r > max) return { ok: false, reason: 'high' };
  return { ok: true, value: r };
}

/** 화면에 보이는 숫자 (소수 2자리까지 — 4.5000000001 같은 값이 보이지 않게) */
export function numText(v: number): string {
  return String(Math.round(v * 100) / 100);
}

/** 입력 칸 첫 글자 */
export function stepperInputText(value: number, step: number): string {
  const f = 10 ** Math.max(decimalsOf(step), 2);
  return String(Math.round(value * f) / f);
}

/** 범위 밖·숫자 아님 안내 (토스트) — 빈칸은 안내 없이 원래 값 */
export function stepperInputMessage(reason: 'empty' | 'nan' | 'low' | 'high', label: string, min: number, max: number, unit?: string): string | null {
  if (reason === 'empty') return null;
  const range = `${numText(min)}~${numText(max)}${unit ?? ''}`;
  if (reason === 'nan') return `${label}: 숫자만 넣어 주세요 (${range}).`;
  return `${label}: ${range} 사이로 넣어 주세요.`;
}
