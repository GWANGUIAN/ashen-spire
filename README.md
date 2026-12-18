# Ashen Spire · 잿빛 첨탑

봉인이 깨진 첨탑을 오르는 원소 마법검사의 탑다운 액션 로그라이트입니다. 브라우저에서 바로 실행됩니다.
이미지 파일 없이, 모든 이펙트를 코드로 그리는 [pixelfx](https://github.com/patch-gg/pixelfx) 위에 만들었습니다.

**플레이:** https://gwanguian.github.io/ashen-spire/

## 조작

| 동작 | 키보드·마우스 | 게임패드 |
|---|---|---|
| 이동 | WASD / 방향키 | 왼쪽 스틱 |
| 조준 | 마우스 | 오른쪽 스틱 |
| 공격 (3타 콤보) | 좌클릭 | X / RT |
| 대시 (무적) | Space / Shift / 우클릭 | A |
| 주문 1–4 | Q · E · R · F | LB · RB · LT · B |
| 상호작용 | G / Tab | Y |
| 일시정지 | Esc | Start |
| 디버그 표시 | F3 | — |

## 특징

- 10개 층과 보스 '잿불 심장'(3페이즈). 갈림길에서 다음 방의 보상(주문·강화·황금·회복)과 방 종류(전투·정예·보물·샘·상점)를 고릅니다.
- 17가지 주문과 24가지 강화 카드. 카드에 이펙트 미리보기가 실시간으로 재생됩니다.
- 상태이상과 원소 반응
  - 빙결 상태에서 물리·대지·번개 피해를 받으면 **파쇄**
  - 화상과 독이 겹치면 **연소 폭발**
  - 감전 상태에서는 피해가 **연쇄 전이**
- 10종의 적과 정예 변이. 사망 연출은 원소에 따라 달라집니다(얼어 부서짐, 타서 흩어짐, 분해, 영혼 상승).
- 이펙트 빛이 실제로 방을 밝히는 픽셀 조명. 히트스톱, 화면 흔들림, 넉백 수치는 pixelfx의 타이밍 데이터를 그대로 씁니다.
- 영혼 파편으로 시작 주문을 영구 해금. 저장은 브라우저 localStorage에 됩니다.
- 접근성 설정: 화면 흔들림과 번쩍임 줄이기, 데미지 숫자 표시 여부, 음량 조절.

## 개발

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest
npm run build      # tsc + vite build → dist/
```

`main`에 푸시하면 GitHub Actions가 빌드해서 GitHub Pages에 배포합니다(`.github/workflows/deploy.yml`).

### 구조

- `src/engine/`: 렌더러(조명·디더링), 입력, 텍스트(Galmuri), 오디오(ZzFX + 시퀀서), 저장
- `src/game/`: 월드, 플레이어, 주문, 적, 보스, 방 생성, 런, 카드, 화면
- `lib/pixelfx/`: pixelfx 소스를 그대로 가져온 사본. `src/fx/ashen/`에는 이 게임용으로 만든 이펙트(`danger-ring`)가 있습니다.

## 크레딧

- [pixelfx](https://github.com/patch-gg/pixelfx): MIT License. `lib/pixelfx/LICENSE`, `NOTICE.md` 참조
- [Galmuri](https://github.com/quiple/galmuri) 글꼴: SIL Open Font License 1.1
- [ZzFX](https://github.com/KilledByAPixel/ZzFX): MIT License
