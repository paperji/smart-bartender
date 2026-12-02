<div align="center">

<img src="app/public/icons/icon-192.png" width="84" alt="">

# AI 스마트 바텐더

**지금 기분을 고르면, AI가 레시피를 만들고 기계가 한 잔을 섞어 줘요.**

[![최신 버전](https://img.shields.io/github/v/release/paperji/smart-bartender?style=flat-square&label=%EC%B5%9C%EC%8B%A0%20%EB%B2%84%EC%A0%84&color=ff7a2f)](https://github.com/paperji/smart-bartender/releases/latest)
![플랫폼](https://img.shields.io/badge/Web%20%C2%B7%20Android%20%C2%B7%20Windows-555?style=flat-square)
![ESP32](https://img.shields.io/badge/ESP32-BLE-1f8a70?style=flat-square)

[**웹앱 바로 열기**](https://paperji.github.io/smart-bartender/) &nbsp;·&nbsp; [**APK · EXE 내려받기**](https://github.com/paperji/smart-bartender/releases/latest)

<br>

<img src="docs/images/app-screens.png" width="780" alt="앱 화면 — 기분 고르기, 추천 레시피, 제조 중">

</div>

<br>

## 이렇게 동작해요

| ① 고르기 | ② 추천 | ③ 제조 |
|:---|:---|:---|
| 기분 · 맛 · 도수 · 날씨를 골라요 | AI가 **지금 장착된 재료만으로** 레시피를 만들어요 | 블루투스로 보내면 펌프 4개가 양을 맞춰 섞어요 |

```mermaid
flowchart LR
    A["📱 앱"] -- "HTTPS" --> B["🤖 AI<br/>Gemini · ChatGPT · Claude …"]
    A -- "블루투스(BLE)" --> C["ESP32"]
    C --> D["릴레이 → 펌프 ×4"]
    D --> E["🍹 한 잔"]
```

## 주요 기능

- **AI 8종 중 선택** — Gemini · ChatGPT · Claude 등. 내 API 키는 내 기기에만 저장돼요.
- **키가 없어도 동작** — 앱에 내장된 오프라인 추천으로 바로 만들 수 있어요.
- **모두의 레시피** — 만든 잔을 공유하고, 많이 만든 순 TOP 5에서 골라 만들어요.
- **안전 장치** — 비상 정지, 펌프당 최대 120초, 술은 만 19세 확인 뒤에만 만들어요.
- **데모 모드** — 기기가 없어도 가상 기기로 처음부터 끝까지 체험할 수 있어요.

## 시작하기

| | 방법 |
|:---|:---|
| 🌐 **웹앱** | [paperji.github.io/smart-bartender](https://paperji.github.io/smart-bartender/)를 **Chrome · Edge**로 열기 (아이폰 사파리는 블루투스 미지원) |
| 🤖 **안드로이드** | [Releases](https://github.com/paperji/smart-bartender/releases/latest)에서 `.apk`를 받아 설치 |
| 🪟 **Windows** | [Releases](https://github.com/paperji/smart-bartender/releases/latest)에서 `-portable.exe`를 받아 실행 (설치 없음) |

처음 켜면 데모 모드예요. 실제 기기는 **기기 탭 → 데모 모드 끄기 → 기기 검색**으로 연결해요.

## 하드웨어

<img src="docs/images/prototype.jpg" width="780" alt="조립을 마친 시제품 — 앞면과 내부 전장 박스">

ESP32 · 4채널 릴레이 · 펌프 4개 · 체크밸브 노즐로 만들었어요. 밸브 없이 **펌프를 돌리는 시간**으로 양을 맞추고,
펌프마다 유량을 재서(캘리브레이션) 기기에 저장해요. 납땜 없이 조립할 수 있어요.

[회로도](hardware/circuit/) · [제작 가이드](hardware/guide/) · [부품 목록](hardware/BOM.md) · [3D 프린팅 부품](hardware/3dprint/)

## 개발

```bash
cd app
npm ci
npm run dev    # http://localhost:5173 — 데모 기기에 자동 연결
npm test
```

APK · EXE 빌드와 배포는 [app/README.md](app/README.md), 펌웨어 업로드는 [firmware/README.md](firmware/README.md)에 있어요.

| 폴더 | 내용 |
|:---|:---|
| [`app/`](app/) | 앱 — React 19 · TypeScript · Vite, 안드로이드(Capacitor) · Windows(Electron) |
| [`firmware/`](firmware/) | ESP32 펌웨어 (Arduino) |
| [`hardware/`](hardware/) | 회로도 · 제작 가이드 · 부품 목록 · 3D 프린팅 부품 |
| [`docs/`](docs/) | 설계 명세 [SPEC.md](docs/SPEC.md) · 프로젝트 정리 |
| `backend/` · `legacy/` | 보정 규칙 기준 구현(테스트용) · 이전 앱 v2.1(참고용) |

<br>

<div align="center">
<sub>안양대학교 정보전기전자공학과 캡스톤디자인 · 팀 <b>홍당무</b> · 2026</sub>
</div>
