import { Minus, PencilLine, Plus } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { BACK_CANCEL_ATTR, BACK_CANCEL_EVENT } from '@/lib/backCancel';
import { haptic } from '@/platform/haptics';
import { toast, useToast } from '@/store/toast';

import { cx } from './cx';
import { setInvalidStepper } from './stepperGuard';
import { decimalsOf, numText, parseStepperInput, stepperInputMessage, stepperInputText } from './stepperInput';

export interface NumberStepperProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step: number;
  /** 값 옆 단위 (예: 'ml') */
  unit?: string;
  /** 아래 빠른 선택 버튼 (예: [150, 200, 250]) */
  presets?: number[];
  /** 값 표시 바꾸기 */
  format?: (v: number) => string;
  /** 화면 읽기 이름 (예: '잔 용량') — 필수 */
  label: string;
  /** 이름을 화면에도 보일지 (기본 false) */
  showLabel?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * − 값 + (v2.1 Stepper 와 같은 반올림: step 단위, 소수 2자리)
 * 가운데 숫자를 누르면 키보드로 바로 입력:
 *  - Enter·완료·바깥 누름 = 저장, Esc·안드로이드 뒤로 = 취소, −/+·빠른 선택 = 친 글자를 버리고 그 값으로
 *  - 글자를 안 바꾸고 나가면 값 그대로 (683.4 같은 값이 반올림되지 않게)
 *  - min~max 밖이면 값은 그대로 두고 토스트로 범위 안내 + 칸을 빨간 테두리로 열어 둠
 *    (저장 버튼은 ui/stepperGuard 의 blockOnInvalidStepper 로 멈춤 — 경고가 '저장했어요'에 묻히지 않게)
 *  - 입력 중에도 높이가 같음 — 바깥을 누르는 순간 레이아웃이 움직이면 그 누름이 빗나감
 */
export function NumberStepper({ value, onChange, min, max, step, unit, presets, format, label, showLabel, disabled, className }: NumberStepperProps) {
  const id = useId();
  const hintId = useId();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  /** 범위 밖 글자로 열려 있음 (빨간 테두리) */
  const [invalid, setInvalid] = useState(false);
  /** 이미 경고한 글자 — 같은 글자로 다시 나가면 토스트를 또 띄우지 않음 */
  const warnedTextRef = useRef<string | null>(null);
  /** 이 칸이 띄운 경고 문구 — 칸이 열린 채 화면을 떠나면 그 토스트를 내림 (다음 화면에 남지 않게) */
  const toastMsgRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const valueBtnRef = useRef<HTMLButtonElement>(null);
  /** 열 때의 글자 — 그대로면 저장하지 않음 */
  const initialTextRef = useRef('');
  /** 끝낸 뒤 blur 가 한 번 더 저장하지 않게 */
  const doneRef = useRef(false);
  /** Enter·Esc 로 끝냈으면 숫자 버튼으로 포커스 돌려줌 (바깥을 눌러 끝냈으면 그대로) */
  const refocusRef = useRef(false);

  const set = (v: number) => {
    // 입력 칸이 (범위 밖 글자로) 열려 있으면 그 글자는 버리고 누른 값으로
    if (editing) close(false);
    const n = Math.max(min, Math.min(max, Math.round(v / step) * step));
    if (n !== value) {
      haptic.tap();
      onChange(Math.round(n * 100) / 100);
    }
  };

  const startEdit = () => {
    if (disabled) return;
    const t = stepperInputText(value, step);
    initialTextRef.current = t;
    warnedTextRef.current = null;
    doneRef.current = false;
    setInvalid(false);
    setText(t);
    setEditing(true);
  };

  const close = (refocus: boolean) => {
    doneRef.current = true;
    refocusRef.current = refocus;
    warnedTextRef.current = null;
    setInvalidStepper(id, null);
    setInvalid(false);
    setEditing(false);
  };

  /** 저장하며 끝내기. 범위 밖·숫자 아님이면 경고하고 칸을 열어 둠 (Enter 면 글자 선택) */
  const commit = (fromEnter: boolean) => {
    if (doneRef.current) return;
    if (text.trim() !== initialTextRef.current) {
      const r = parseStepperInput(text, min, max, step, unit);
      if (r.ok) {
        if (r.value !== value) {
          haptic.tap();
          onChange(r.value);
        }
      } else {
        const msg = stepperInputMessage(r.reason, label, min, max, unit);
        if (msg) {
          if (warnedTextRef.current !== text) {
            warnedTextRef.current = text;
            toastMsgRef.current = msg;
            haptic.warning();
            toast(msg, 'warning');
          }
          setInvalid(true);
          setInvalidStepper(id, { message: msg, focus: () => inputRef.current?.focus() });
          if (fromEnter) inputRef.current?.select();
          return;
        }
      }
    }
    close(fromEnter);
  };

  const cancel = (refocus: boolean) => {
    if (doneRef.current) return;
    close(refocus);
  };

  // 뒤로 버튼 취소(lib/backCancel)는 최신 cancel 을 부르게
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;

  // 입력 칸이 열리면 포커스 + 전체 선택 (바로 새 숫자를 치면 바뀜), 뒤로 버튼 취소 듣기
  useEffect(() => {
    if (editing) {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.select();
      const onBack = () => cancelRef.current(false);
      el.addEventListener(BACK_CANCEL_EVENT, onBack);
      return () => el.removeEventListener(BACK_CANCEL_EVENT, onBack);
    }
    if (refocusRef.current) {
      refocusRef.current = false;
      valueBtnRef.current?.focus();
    }
    return undefined;
  }, [editing]);

  // 입력 중에 막히면(disabled) 입력 닫기
  useEffect(() => {
    if (disabled && editing) close(false);
  }, [disabled, editing]);

  // 범위 밖으로 열려 있는데 min·max 가 바뀜 (예: 남은 양 max = 용기 용량) → 같은 글자를 새 범위로 다시 봄
  // useLayoutEffect: 그 범위를 바꾼 커밋 안에서 바로 저장 — 안드로이드 탭은 blur·click 이 한 번에 와서,
  // useEffect(나중 순서)면 바로 이어지는 '저장' 클릭이 예전 값을 저장함
  useLayoutEffect(() => {
    if (!editing || !invalid) return;
    const r = parseStepperInput(text, min, max, step, unit);
    if (r.ok) {
      // 이제 범위 안 → 칸에 보이는 글자 그대로 저장하고 닫음 (초점 없는 칸을 열어 두면 저장 버튼이 이 글자를 놓침)
      if (r.value !== value) {
        haptic.tap();
        onChange(r.value);
      }
      close(false);
    } else {
      const msg = stepperInputMessage(r.reason, label, min, max, unit);
      if (msg) setInvalidStepper(id, { message: msg, focus: () => inputRef.current?.focus() });
    }
    // text 는 입력 때마다 바뀌므로 범위가 바뀔 때만 다시 봄
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [min, max]);

  // 입력 칸이 열려 있는데 값이 바깥에서 바뀜 (예: '가득 채움'·'비우기' 버튼) → 친 글자를 버리고 닫음
  const prevValueRef = useRef(value);
  useLayoutEffect(() => {
    if (prevValueRef.current === value) return;
    prevValueRef.current = value;
    if (editing) close(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, editing]);

  // 화면을 떠나면 '범위 밖 칸' 목록에서 지움
  useEffect(
    () => () => {
      setInvalidStepper(id, null);
      const t = useToast.getState();
      if (toastMsgRef.current && t.message === toastMsgRef.current) t.hide();
    },
    [id],
  );

  const integer = decimalsOf(step) === 0 && Number.isInteger(min);
  const range = `${numText(min)}~${numText(max)}${unit ?? ''}`;

  return (
    <div
      className={cx('sb-stepper', disabled && 'is-disabled', className)}
      role="group"
      aria-labelledby={id}
      onMouseDown={(e) => {
        // 입력 중에 이 스테퍼의 −/+·빠른 선택을 누르면 입력 칸 초점을 그대로 둠 → blur 저장 없이 그 버튼의 set() 이 친 글자를 버림
        // (버튼이 초점을 받지 않는 Safari·macOS Firefox 에서도 같게 — 터치의 mousedown 도 여기로 옴)
        if (!editing) return;
        const btn = (e.target as HTMLElement).closest('button');
        if (btn && e.currentTarget.contains(btn)) e.preventDefault();
      }}
      onBlur={(e) => {
        // 초점이 이 스테퍼 밖으로 나갈 때만 저장 — Tab 으로 −/+·빠른 선택에 옮겨 가면 저장하지 않음
        if (!editing) return;
        const to = e.relatedTarget as Node | null;
        if (to && e.currentTarget.contains(to)) return;
        commit(false);
      }}>
      <span id={id} className={showLabel ? 'sb-stepper__label' : 'sr-only'}>
        {label}
      </span>
      <div className="sb-stepper__row">
        <button type="button" className="sb-stepper__btn" aria-label={`${label} 줄이기`} disabled={disabled || value <= min} onClick={() => set(value - step)}>
          <Minus size={20} aria-hidden="true" />
        </button>
        {editing ? (
          <div className="sb-stepper__value">
            <input
              ref={inputRef}
              className="sb-stepper__input sb-num"
              type="text"
              inputMode={integer ? 'numeric' : 'decimal'}
              pattern={integer ? '[0-9]*' : undefined}
              enterKeyHint="done"
              autoComplete="off"
              placeholder={range}
              aria-label={`${label} 직접 입력 (${range})`}
              aria-describedby={hintId}
              aria-invalid={invalid || undefined}
              value={text}
              maxLength={8}
              {...{ [BACK_CANCEL_ATTR]: '' }}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commit(true);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  cancel(true);
                }
              }}
            />
            {unit ? <span className="sb-stepper__unit">{unit}</span> : null}
          </div>
        ) : (
          <output className="sb-stepper__value sb-num" aria-live="polite">
            <button ref={valueBtnRef} type="button" className="sb-stepper__edit" disabled={disabled} aria-describedby={hintId} onClick={startEdit}>
              <span className="sb-stepper__num">{format ? format(value) : value}</span>
              {unit ? <span className="sb-stepper__unit">{unit}</span> : null}
              <PencilLine size={16} aria-hidden="true" className="sb-stepper__pencil" />
            </button>
          </output>
        )}
        <button type="button" className="sb-stepper__btn" aria-label={`${label} 늘리기`} disabled={disabled || value >= max} onClick={() => set(value + step)}>
          <Plus size={20} aria-hidden="true" />
        </button>
      </div>
      {/* 화면 읽기 전용 안내 — 보이는 줄을 넣고 빼면 높이가 바뀌어 바로 아래 누름이 빗나감 */}
      <span id={hintId} className="sr-only">
        {editing ? `${range} 사이 숫자. 완료를 누르면 저장` : '숫자를 누르면 직접 입력'}
      </span>
      {presets?.length ? (
        <div className="sb-stepper__presets">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={p === value}
              disabled={disabled}
              className={cx('sb-stepper__preset', p === value && 'is-selected')}
              onClick={() => set(p)}>
              <span className="sb-num">
                {p}
                {unit}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
