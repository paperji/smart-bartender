/// <reference types="node" />
/**
 * NumberStepper 직접 입력 (ui/stepperInput) — 숫자를 눌러 키보드로 넣은 값 처리
 * + 안드로이드 뒤로 버튼이 열린 입력부터 취소 (platform/capacitor/backButton · lib/backCancel)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { decideBack, handleBackButton, type BackContext, type BackDeps } from '../src/platform/capacitor/backButton';
import { decimalsOf, numText, parseStepperInput, stepperInputMessage, stepperInputText } from '../src/ui/stepperInput';

const ok = (value: number) => ({ ok: true, value });
const bad = (reason: string) => ({ ok: false, reason });

test('step 소수 자리', () => {
  assert.equal(decimalsOf(10), 0);
  assert.equal(decimalsOf(50), 0);
  assert.equal(decimalsOf(0.5), 1);
  assert.equal(decimalsOf(0.25), 2);
});

test('용기 용량: 칸(50) 사이 값도 그대로 (355ml 캔)', () => {
  assert.deepEqual(parseStepperInput('355', 100, 3000, 50, 'ml'), ok(355));
  assert.deepEqual(parseStepperInput('750', 100, 3000, 50, 'ml'), ok(750));
  // 끝값 포함
  assert.deepEqual(parseStepperInput('100', 100, 3000, 50, 'ml'), ok(100));
  assert.deepEqual(parseStepperInput('3000', 100, 3000, 50, 'ml'), ok(3000));
});

test('범위 밖은 자르지 않고 low·high (잘못 친 값이 최솟값으로 들어가지 않게)', () => {
  assert.deepEqual(parseStepperInput('5000', 100, 3000, 50, 'ml'), bad('high'));
  assert.deepEqual(parseStepperInput('7', 100, 3000, 50, 'ml'), bad('low'));
  assert.deepEqual(parseStepperInput('-30', 0, 700, 10, 'ml'), bad('low'));
  // 남은 양은 용기 용량까지
  assert.deepEqual(parseStepperInput('900', 0, 700, 10, 'ml'), bad('high'));
  assert.deepEqual(parseStepperInput('700', 0, 700, 10, 'ml'), ok(700));
});

test('쉼표·띄어쓰기·끝 단위는 무시', () => {
  assert.deepEqual(parseStepperInput('1,000', 100, 3000, 50, 'ml'), ok(1000));
  assert.deepEqual(parseStepperInput(' 750 ml ', 100, 3000, 50, 'ml'), ok(750));
  assert.deepEqual(parseStepperInput('750ML', 100, 3000, 50, 'ml'), ok(750));
  assert.deepEqual(parseStepperInput('40%', 0, 60, 0.5, '%'), ok(40));
});

test('빈칸은 empty, 숫자가 아니면 nan', () => {
  for (const t of ['', '   ', 'ml']) assert.deepEqual(parseStepperInput(t, 0, 3000, 10, 'ml'), bad('empty'), t);
  for (const t of ['abc', '7a5', '1.2.3', '.', '-', '일곱']) assert.deepEqual(parseStepperInput(t, 0, 3000, 10, 'ml'), bad('nan'), t);
});

test('소수: 정수 칸은 반올림, 0.5 칸은 소수 1자리', () => {
  assert.deepEqual(parseStepperInput('683.6', 0, 700, 10, 'ml'), ok(684));
  assert.deepEqual(parseStepperInput('4.8', 0, 60, 0.5, '%'), ok(4.8));
  assert.deepEqual(parseStepperInput('16.55', 0, 60, 0.5, '%'), ok(16.6));
  assert.deepEqual(parseStepperInput('.5', 0, 60, 0.5, '%'), ok(0.5));
});

test('입력 칸 첫 글자 · 숫자 표시', () => {
  assert.equal(stepperInputText(750, 50), '750');
  // 제조 뒤 0.1ml 단위로 줄어든 남은 양도 그대로 보임 (열었다 닫아도 바뀌지 않게 NumberStepper 가 글자 비교)
  assert.equal(stepperInputText(683.4, 10), '683.4');
  assert.equal(stepperInputText(4.5, 0.5), '4.5');
  assert.equal(stepperInputText(0.1 + 0.2, 0.5), '0.3');
  assert.equal(numText(3000), '3000');
  assert.equal(numText(683.4000001), '683.4');
});

test('안내 문구: 빈칸은 없음, 범위 밖·숫자 아님은 범위를 알려 줌', () => {
  assert.equal(stepperInputMessage('empty', '용기 용량', 100, 3000, 'ml'), null);
  assert.equal(stepperInputMessage('high', '용기 용량', 100, 3000, 'ml'), '용기 용량: 100~3000ml 사이로 넣어 주세요.');
  assert.equal(stepperInputMessage('low', '남은 양', 0, 683.4, 'ml'), '남은 양: 0~683.4ml 사이로 넣어 주세요.');
  assert.match(stepperInputMessage('nan', '알코올 도수', 0, 60, '%') ?? '', /숫자만/);
});

test('NumberStepper: 글자를 안 바꾸면 저장 안 함 · 범위 밖은 토스트(같은 글자면 한 번) + 칸 유지 · 높이 고정 · 뒤로 취소 표시', () => {
  const src = readFileSync(new URL('../src/ui/NumberStepper.tsx', import.meta.url), 'utf8');
  assert.match(src, /text\.trim\(\) !== initialTextRef\.current/);
  assert.match(src, /toast\(msg, 'warning'\)/);
  assert.match(src, /warnedTextRef\.current !== text/);
  assert.match(src, /setInvalidStepper\(id, \{ message: msg/);
  assert.match(src, /aria-invalid=/);
  assert.match(src, /BACK_CANCEL_ATTR/);
  assert.match(src, /BACK_CANCEL_EVENT/);
  // 입력 중에만 보이는 줄(높이가 바뀌는 요소)이 없어야 함 — 안내는 sr-only 하나
  assert.doesNotMatch(src, /sb-stepper__hint/);
  const css = readFileSync(new URL('../src/ui/components.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.sb-stepper__hint/);
  // 가운데 칸 높이를 48px 로 고정 (− + 버튼과 같음) → 숫자 ↔ 입력 칸, 큰 글자에서도 줄 높이가 같음
  assert.match(css, /\.sb-stepper__value \{[^}]*height: 48px/);
  assert.match(css, /\.sb-stepper__unit \{[^}]*white-space: nowrap/);
  // 저장·실행 버튼이 범위 밖 칸을 먼저 확인
  for (const f of ['../src/screens/ingredients/IngredientEditScreen.tsx', '../src/screens/home/HomeScreen.tsx']) {
    assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /if \(blockOnInvalidStepper\(\)\) return;/, f);
  }
});

test('NumberStepper: 스테퍼 밖으로 초점이 나갈 때만 저장 · 범위가 바뀌면 다시 봄 · 떠날 때 자기 경고를 내림 · 도수 안내 줄 높이 고정', () => {
  const src = readFileSync(new URL('../src/ui/NumberStepper.tsx', import.meta.url), 'utf8');
  // −/+·빠른 선택으로 초점이 옮겨 가면 저장하지 않음 (set() 이 친 글자를 버림)
  assert.match(src, /e\.currentTarget\.contains\(to\)\) return;\s*commit\(false\)/);
  assert.doesNotMatch(src, /onBlur=\{\(\) => commit\(false\)\}/);
  assert.match(src, /\}, \[min, max\]\);/);
  assert.match(src, /t\.message === toastMsgRef\.current\) t\.hide\(\)/);
  // 같은 스테퍼 버튼을 누를 때 입력 칸 초점 유지 (Safari 처럼 버튼이 초점을 안 받아도 blur 저장이 먼저 일어나지 않게)
  assert.match(src, /closest\('button'\);\s*if \(btn && e\.currentTarget\.contains\(btn\)\) e\.preventDefault\(\)/);
  // 범위 밖 칸이 범위 안이 되면 그 글자로 저장하고 닫음 · 값이 바깥에서 바뀌면 닫음
  // — 둘 다 useLayoutEffect (같은 탭의 '저장' 클릭보다 먼저 반영)
  assert.match(src, /useLayoutEffect\(\(\) => \{\s*if \(!editing \|\| !invalid\) return;/);
  assert.match(src, /const prevValueRef = useRef\(value\);\s*useLayoutEffect\(/);
  assert.match(src, /onChange\(r\.value\);\s*\}\s*close\(false\);\s*\} else \{/);
  assert.match(src, /if \(editing\) close\(false\);\s*\/\/ eslint-disable-next-line react-hooks\/exhaustive-deps\s*\}, \[value, editing\]\);/);
  const edit = readFileSync(new URL('../src/screens/ingredients/IngredientEditScreen.tsx', import.meta.url), 'utf8');
  assert.match(edit, /className="ingredients-edit__abvnote"/);
  const css = readFileSync(new URL('../src/screens/ingredients/ingredients.css', import.meta.url), 'utf8');
  // 두 문구를 한 칸에 겹쳐 visibility 만 바꿈 → 높이 = 긴 문구 (글자 크기와 상관없이)
  assert.match(css, /\.ingredients-edit__abvnote > \* \{\s*grid-area: 1 \/ 1;/);
  assert.match(css, /\.ingredients-edit__abvnote > \.is-hidden \{\s*visibility: hidden;/);
});

test('stepperGuard: 범위 밖 칸이 있으면 막고 그 칸으로 초점, 지우면 통과', async () => {
  const { blockOnInvalidStepper, invalidStepper, setInvalidStepper } = await import('../src/ui/stepperGuard');
  const { useToast } = await import('../src/store/toast');
  assert.equal(blockOnInvalidStepper(), false);
  let focused = 0;
  setInvalidStepper('a', { message: '용기 용량: 100~3000ml 사이로 넣어 주세요.', focus: () => focused++ });
  assert.equal(invalidStepper()?.message, '용기 용량: 100~3000ml 사이로 넣어 주세요.');
  assert.equal(blockOnInvalidStepper(), true);
  assert.equal(focused, 1);
  assert.match(JSON.stringify(useToast.getState()), /100~3000ml/);
  setInvalidStepper('a', null);
  assert.equal(blockOnInvalidStepper(), false);
});

const ctx = (o: Partial<BackContext>): BackContext => ({ path: '/', dialogOpen: false, hasHistory: false, busy: false, ...o });

test('뒤로 버튼: 입력 칸이 열려 있으면 화면 이동·창 닫기보다 먼저 입력 취소', () => {
  assert.equal(decideBack(ctx({ path: '/ingredients/2', editing: true, hasHistory: true })), 'cancel-edit');
  assert.equal(decideBack(ctx({ path: '/', editing: true })), 'cancel-edit');
  assert.equal(decideBack(ctx({ path: '/recipe', editing: true, dialogOpen: true })), 'cancel-edit');
  // 열린 칸이 없으면 예전과 같음
  assert.equal(decideBack(ctx({ path: '/ingredients/2', hasHistory: true })), 'history-back');
  assert.equal(decideBack(ctx({ path: '/', editing: false })), 'minimize');

  const log: string[] = [];
  const deps: BackDeps = {
    context: () => ctx({ path: '/', editing: true }),
    cancelEdit: () => log.push('cancel-edit'),
    closeDialog: () => log.push('close-dialog'),
    historyBack: () => log.push('history-back'),
    goHome: () => log.push('go-home'),
    minimize: () => log.push('minimize'),
    blocked: () => log.push('blocked'),
  };
  assert.equal(handleBackButton(deps), 'cancel-edit');
  assert.deepEqual(log, ['cancel-edit']);
});
