/**
 * 안드로이드 뒤로 버튼이 화면 이동보다 먼저 '취소'하는 편집 칸 (예: NumberStepper 숫자 직접 입력)
 *  - 칸은 열려 있는 동안 BACK_CANCEL_ATTR 를 달고 BACK_CANCEL_EVENT 를 들음 → 받으면 입력을 버리고 닫음
 *  - platform/capacitor/backButton 이 뒤로 버튼에서 fireBackCancel() 을 부름
 *  - 키보드 Esc 와 달리 창(ui/Modal)의 document Esc 캡처를 건드리지 않음
 *  - 창(aria-modal)이 열려 있으면 그 창 안의 칸만 셈 — 창 뒤에 남은 칸(범위 밖 숫자로 열린 채 남은 칸)보다 창이 먼저 닫힘
 */
export const BACK_CANCEL_ATTR = 'data-back-cancel';
export const BACK_CANCEL_EVENT = 'sb:back-cancel';

/** 뒤로 버튼이 취소할 칸: 초점이 있는 칸 → (창이 열려 있으면 맨 위 창 안의) 마지막 칸 */
function backCancelTarget(): Element | null {
  if (typeof document === 'undefined') return null;
  const all = [...document.querySelectorAll(`[${BACK_CANCEL_ATTR}]`)];
  if (!all.length) return null;
  const dialogs = document.querySelectorAll('[aria-modal="true"]');
  const top = dialogs[dialogs.length - 1] ?? null;
  const usable = top ? all.filter((el) => top.contains(el)) : all;
  const active = document.activeElement;
  if (active && usable.includes(active)) return active;
  return usable[usable.length - 1] ?? null;
}

/** 지금 뒤로 버튼이 취소할 편집 칸이 있는지 */
export function hasBackCancelTarget(): boolean {
  return backCancelTarget() !== null;
}

/** 그 칸에 취소를 알림 → 알렸으면 true */
export function fireBackCancel(): boolean {
  if (typeof Event === 'undefined') return false;
  const el = backCancelTarget();
  if (!el) return false;
  el.dispatchEvent(new Event(BACK_CANCEL_EVENT));
  return true;
}
