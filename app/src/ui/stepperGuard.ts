/**
 * 범위 밖 숫자가 들어 있는 채로 열려 있는 NumberStepper 입력 칸 목록 — 저장·실행 버튼이 먼저 확인
 *  - 칸을 두고 바로 '저장'을 누르면 칸은 blur 로 '범위 밖' 경고를 띄우는데, 이어지는 저장의 '저장했어요' 토스트가
 *    그 경고를 덮고 예전 값이 저장됨 → 저장 버튼이 blockOnInvalidStepper() 로 멈추고 그 칸으로 초점
 *  - 칸은 범위 밖이면 닫히지 않고(빨간 테두리) 남아 있음: 고치거나 Esc·안드로이드 뒤로·−/+·빠른 선택으로 끝냄
 */
import { toast } from '@/store/toast';

export interface InvalidStepper {
  /** 경고 문구 (예: '용기 용량: 100~3000ml 사이로 넣어 주세요.') */
  message: string;
  /** 그 입력 칸으로 초점 */
  focus(): void;
}

const pending = new Map<string, InvalidStepper>();

/** NumberStepper 가 부름 — null 이면 지움 */
export function setInvalidStepper(id: string, entry: InvalidStepper | null): void {
  if (entry) pending.set(id, entry);
  else pending.delete(id);
}

/** 열려 있는 범위 밖 칸 (먼저 열린 것) */
export function invalidStepper(): InvalidStepper | null {
  for (const v of pending.values()) return v;
  return null;
}

/** 저장·실행 버튼 맨 앞에서: 범위 밖 칸이 있으면 안내하고 그 칸으로 초점 → true (멈춤) */
export function blockOnInvalidStepper(): boolean {
  const p = invalidStepper();
  if (!p) return false;
  toast(p.message, 'warning');
  try {
    p.focus();
  } catch {
    /* 칸이 막 사라졌으면 안내만 */
  }
  return true;
}
