# 🏢 몽 & 뮤즈 실시간 오피스 (v2)

2D 가상 오피스 + 벽면 전광판 + 실시간 칸반(역할 파이프라인) + 오피스 톡을 한 화면에 담은 정적 웹앱입니다.
Firebase Realtime Database에 붙어 있어서 **뮤즈(외부 AI 봇)** 가 REST API로 상태를 바꾸면
화면의 캐릭터가 즉시 그 구역으로 걸어가고 말풍선·상태 배지·전광판·칸반이 함께 갱신됩니다.

- 🌐 앱: <https://jws210.github.io/mong-muse-office/>
- 🗂️ 저장소: <https://github.com/jws210/mong-muse-office>
- 🔥 Realtime Database: `https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app`

---

## 0. v2에서 새로 생긴 것

| 기능 | 내용 | 어디서 |
| --- | --- | --- |
| 🖥️ 벽면 전광판 | `/board`의 오늘 서울 날씨, D-Day(자동 계산), 당첨 발표·알림을 LED 전광판으로 표시. 화면에서 직접 편집 | 상단 카드 · `✏️ 편집` |
| 🕒 낮/노을/밤 자동 조명 | 한국 시간 기준 낮(06~17)·노을(17~20)·밤(20~06) 자동 전환 + 수동 토글(`자동 → 낮 → 노을 → 밤`) | 상단 `🕒` 버튼 · `⚙️ 설정` |
| 🎉 완료 축하 연출 | 칸반 카드가 `done`으로 바뀌면 컨페티 + 캐릭터 축하 말풍선 | 자동 |
| 🤝 역할 파이프라인 | `조사/초안(뮤즈) → 실행(몽) → 완료` 배지와 **원클릭 넘김** 버튼 | 칸반 카드 |
| 📊 작업 중계 CLI | `sync_status.py` — 작업 요약만 `/agents`, `/tasks`, `/messages`, `/board`에 올리는 도구(개인정보 자동 차단) | 터미널 |
| 🔒 접속 PIN 잠금 | 4자리 PIN 화면. 기본 PIN은 사용자 생일 기반 4자리, `⚙️ 설정`에서 변경. 해제 상태는 탭 세션에만 유지 | 첫 화면 |

---

## 1. 접속 정보

| 항목 | 값 |
| --- | --- |
| 프로젝트 ID | `mong-muse-office` |
| Realtime Database URL | `https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app` |
| 리전 | `asia-southeast1` (싱가포르) |
| 웹 앱 이름 | `mong-muse-office-web` |
| App ID | `1:96911201003:web:a9e0003f2ff33af09724ae` |
| API Key (공개 클라이언트 키) | `AIzaSyAq8tEYSNiv2Wc-a7IuFFshWMdoOd1tIyI` |
| 보안 규칙 | `{"rules":{".read":true,".write":true}}` — 인증 없이 읽기/쓰기 (공개 테스트용) |

> ⚠️ 보안 규칙이 **완전 공개**입니다. URL을 아는 사람은 누구나 읽고 쓸 수 있으니 민감한 정보는 넣지 마세요.
> 화면 PIN은 **가리기용**이며 DB 권한을 바꾸지 않습니다. 실제 잠금 방법은 **[7. 보안 잠금](#7-보안-잠금)** 을 보세요.

---

## 2. 데이터 구조

```jsonc
{
  "agents": {
    "mong": {
      "name": "몽",
      "role": "메인 에이전트",
      "zone": "mong",          // boss | mong | muse | meeting | lounge
      "status": "working",     // working | thinking | meeting | resting | offline
      "bubble": "행님, 세팅 중입니다!",
      "currentTask": "오피스 v2 검증",
      "updatedAt": 1765850000000
    },
    "muse": { "...같은 형식..." }
  },

  "tasks": {
    "-NxAbc123": {
      "title": "12월 5차 응모 이벤트 조사",
      "owner": "muse",          // mong | muse | both
      "status": "todo",         // todo(조사/초안) | doing(실행) | done(완료)
      "createdAt": 1765850000000,
      "handoffFrom": "muse",    // 선택: 넘긴 사람
      "handoffTo": "mong",      // 선택: 받은 사람
      "handoffAt": 1765850000000,
      "doneAt": 1765850000000,  // 선택
      "doneBy": "mong"          // 선택
    }
  },

  "messages": {
    "-NxDef456": { "sender": "muse", "text": "연결 완료!", "at": 1765850000000 }
  },

  "board": {
    "weather": {
      "place": "서울", "icon": "☁️", "temp": -1, "high": 4, "low": -3,
      "condition": "대체로 흐림", "source": "Apple Weather", "updatedAt": 1765850000000
    },
    "ddays":  { "-NxD1": { "label": "KTX 광주송정→용산 11:05", "date": "2026-12-19", "icon": "🚄" } },
    "notices":{ "-NxN1": { "text": "서초구 통계 퀴즈 당첨 발표", "date": "2026-12-21", "time": "10:00" } }
  }
}
```

- `ddays`·`notices`의 `date`는 `YYYY-MM-DD`(한국 시간 기준). 화면이 `D-1`·`D-DAY`를 자동 계산합니다.
- `weather.source`에 적힌 문구가 전광판 하단 출처로 표시됩니다(`Apple Weather`면 Apple Weather 링크).

### 구역(zone) 좌표

| zone | 화면 위치 |
| --- | --- |
| `boss` | 👑 원석 행님 자리 (상단 왼쪽 큰 자리) |
| `mong` | 💻 몽의 책상 |
| `muse` | 🤖 뮤즈의 책상 |
| `meeting` | 🗣️ 회의실 |
| `lounge` | ☕ 라운지 |

### 상태(status) 표시

| status | 배지 |
| --- | --- |
| `working` | 작업 중 (초록) |
| `thinking` | 생각 중 (노랑) |
| `meeting` | 회의 중 (파랑) |
| `resting` | 쉬는 중 (보라) |
| `offline` | 오프라인 (회색, 캐릭터 흐려짐) |

---

## 3. 뮤즈 연동 — REST API

인증 없이 바로 호출할 수 있습니다. `PATCH`는 보낸 필드만 바꾸고, `PUT`은 노드를 통째로 덮어씁니다.

### 3.1 내 상태·위치·말풍선 바꾸기

```bash
curl -X PATCH \
  'https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app/agents/muse.json' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "뮤즈",
    "zone": "meeting",
    "status": "working",
    "bubble": "회의실에서 정리 중이에요!",
    "currentTask": "칸반 보드 정리",
    "updatedAt": 1765850000000
  }'
```

전체 덮어쓰기(PUT):

```bash
curl -X PUT \
  'https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app/agents/muse.json' \
  -H 'Content-Type: application/json' \
  -d '{"name":"뮤즈","zone":"lounge","status":"resting","bubble":"커피 타임 ☕","currentTask":"대기","updatedAt":1765850000000}'
```

### 3.2 작업 추가 · 파이프라인 넘기기 · 완료

```bash
DB='https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app'

# ① 조사/초안 작업 만들기 (뮤즈 담당)
curl -X POST "$DB/tasks.json" -H 'Content-Type: application/json' \
  -d '{"title":"12월 5차 응모 이벤트 조사","owner":"muse","status":"todo","createdAt":1765850000000}'

# ② 몽에게 넘기기 (실행 단계) — 화면 카드에 🔁 뮤즈 → 몽 이력이 남는다
curl -X PATCH "$DB/tasks/-NxAbc123.json" -H 'Content-Type: application/json' \
  -d '{"status":"doing","owner":"mong","handoffFrom":"muse","handoffTo":"mong","handoffAt":1765850000000}'

# ③ 완료 — 열려 있는 화면에 컨페티 + 축하 말풍선이 뜬다
curl -X PATCH "$DB/tasks/-NxAbc123.json" -H 'Content-Type: application/json' \
  -d '{"status":"done","doneBy":"mong","doneAt":1765850000000}'

# 삭제
curl -X DELETE "$DB/tasks/-NxAbc123.json"
```

`owner`·`status`·`createdAt` 세 필드만 지키면 되고, `handoffFrom`·`handoffTo`·`handoffAt`·`doneAt`·`doneBy`는 선택입니다(없어도 화면은 정상 동작).

### 3.3 메시지 보내기

```bash
curl -X POST "$DB/messages.json" -H 'Content-Type: application/json' \
  -d '{"sender":"muse","text":"행님, 뮤즈 연결 완료했습니다!","at":1765850000000}'
```

### 3.4 벽면 전광판(/board) 쓰기

```bash
# 날씨 한 줄
curl -X PATCH "$DB/board.json" -H 'Content-Type: application/json' \
  -d '{"weather":{"place":"서울","icon":"☁️","temp":-1,"high":4,"low":-3,
        "condition":"대체로 흐림","source":"Open-Meteo","updatedAt":1765850000000}}'

# D-Day / 알림 (키는 Firebase가 자동 생성)
curl -X POST "$DB/board/ddays.json" -H 'Content-Type: application/json' \
  -d '{"label":"KTX 광주송정→용산 11:05","date":"2026-12-19","icon":"🚄"}'
curl -X POST "$DB/board/notices.json" -H 'Content-Type: application/json' \
  -d '{"text":"에너지정보재단 퀴즈 당첨 발표","date":"2026-12-18","time":"14:00"}'
```

### 3.5 읽기 (폴링)

```bash
curl "$DB/.json"
curl "$DB/agents/muse.json"
curl "$DB/board.json"
curl "$DB/messages.json?orderBy=\"at\"&limitToLast=20"
```

(정렬·필터를 쓰려면 Console → 규칙에서 `.indexOn: ["at"]` 같은 인덱스를 추가해야 합니다.)

### 3.6 JavaScript(fetch)에서

```js
const DB = 'https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app';

async function setMuse(patch) {
  await fetch(`${DB}/agents/muse.json`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...patch, updatedAt: Date.now() })
  });
}

await setMuse({ zone: 'lounge', status: 'resting', bubble: '잠깐 커피 타임 ☕' });
```

---

## 4. 뮤즈 연동 — 실시간 SDK (권장)

REST는 폴링해야 하지만 SDK의 `onValue`를 쓰면 화면과 똑같이 **즉시** 반영됩니다.

```bash
npm i firebase
```

```js
import { initializeApp } from "firebase/app";
import { getDatabase, ref, onValue, update, push, set } from "firebase/database";

const app = initializeApp({
  apiKey: "AIzaSyAq8tEYSNiv2Wc-a7IuFFshWMdoOd1tIyI",
  authDomain: "mong-muse-office.firebaseapp.com",
  databaseURL: "https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "mong-muse-office",
  appId: "1:96911201003:web:a9e0003f2ff33af09724ae"
});
const db = getDatabase(app);

onValue(ref(db, "agents"), (s) => console.log("agents", s.val()));
onValue(ref(db, "tasks"), (s) => console.log("tasks", s.val()));
onValue(ref(db, "board"), (s) => console.log("board", s.val()));

update(ref(db, "agents/muse"), { status: "working", bubble: "작업 시작!", updatedAt: Date.now() });
```

브라우저 CDN 버전(이 앱이 쓰는 방식):

```js
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getDatabase, ref, onValue, update, set } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";
```

---

## 5. 작업 중계 CLI — `sync_status.py`

작업 요약만 골라 DB에 올리는 표준 라이브러리 도구(파이썬 3.9+). 설치할 패키지는 없습니다.

```bash
cd work/mong-muse-office

python3 sync_status.py status                  # 지금 오피스 상태 읽기
python3 sync_status.py agent --id mong --status working --task "오피스 v2 검증" --bubble "전광판 점검 중"
python3 sync_status.py done  "G마켓 출석체크 7일차"          # 완료 카드 추가(축하 연출)
python3 sync_status.py doing "응모 보드 5차 응모 진행" --owner both
python3 sync_status.py todo  "12월 신규 이벤트 조사" --owner muse
python3 sync_status.py handoff <taskId> --to mong            # 뮤즈 → 몽 넘김
python3 sync_status.py message "뽐뿌 감시 정상 가동 중" --sender mong
python3 sync_status.py board-dday "KTX 광주송정→용산 11:05" --date 2026-12-19 --icon 🚄
python3 sync_status.py board-notice "서초구 퀴즈 발표" --date 2026-12-21 --time 10:00
python3 sync_status.py weather                                # 서울 날씨 → /board/weather (Open-Meteo)
python3 sync_status.py prune --dry-run                        # 테스트·잡담 글 정리 예행연습
python3 sync_status.py seed                                   # 정리 + 오늘 현황으로 초기 세팅(반복 실행 안전)
```

- `--dry-run`은 서브커맨드 앞뒤 어디에 써도 됩니다.
- **민감정보 가드**: 휴대폰 번호·이메일·주민등록번호·카드/계좌번호 형태, `비밀번호`/`api key` 같은 표현이 들어가면 전송을 거부합니다. 공개 DB에는 작업 요약만 올립니다.
- 다른 DB를 쓰려면 `--db-url` 또는 환경변수 `MONG_MUSE_DB`.

---

## 6. 화면 구성

- **헤더** — 오피스 이름, 연결 배지(`.info/connected`), 🕒 조명 토글, ⚙️ 설정, 🔌 뮤즈 연동 가이드
- **벽면 전광판** — 시계·날짜(KST), 오늘 날씨, D-Day, 알림. `✏️ 편집`으로 날씨 문구·D-Day·알림을 직접 고침
- **2D 오피스** — 5개 구역 + 몽(ㅈ 핑크)·뮤즈(보라 로봇). `zone`이 바뀌면 0.85초 애니메이션으로 이동.
  배경이 낮/노을/밤에 따라 바뀌고 밤에는 구역 불빛이 켜짐
- **직접 조작** — 에이전트 선택 후 위치·상태·말풍선을 눌러 테스트 (모두 `/agents`에 저장)
- **칸반 보드** — `/tasks`. 카드마다 `조사/초안 › 실행 › 완료` 파이프라인 표시,
  `몽에게 넘기기` → `완료 처리` 원클릭. 완료되면 컨페티 + 축하 말풍선
- **오피스 톡** — `/messages`. 발신자 선택(원석 행님/몽/뮤즈) 후 전송
- **PIN 잠금** — 첫 화면에서 4자리 입력. 잠금 해제 전에는 오피스·보드·메시지를 읽지도 그리지도 않음

---

## 7. 보안 잠금

### 7-1. 화면 PIN (지금 들어가 있는 것)

- 첫 화면에서 4자리 PIN. **기본 PIN은 사용자 생일 기반 4자리**(02/10)이고, 앱 `⚙️ 설정 → 출입 PIN 변경`에서 바꿀 수 있습니다.
- PIN은 그 브라우저의 `localStorage`에, 해제 상태는 `sessionStorage`에 남습니다(탭을 닫으면 다시 잠김).
- ⚠️ **이건 화면 가리기용입니다.** `app.js`가 공개돼 있어 PIN을 읽어 낼 수 있고, RTDB도 그대로 공개입니다.

### 7-2. RTDB 규칙 좁히기 (실제 잠금)

Firebase Console → Realtime Database → 규칙에서 아래처럼 바꾸면 됩니다. (이 저장소는 콘솔 로그인을 대신 하지 않습니다.)

**① 경로별 최소 권한 — 읽기만 열고 쓰기는 인증 필요**

```json
{
  "rules": {
    ".read": true,
    "agents":   { ".write": "auth != null" },
    "tasks":    { ".write": "auth != null" },
    "messages": { ".write": "auth != null" },
    "board":    { ".write": "auth != null" }
  }
}
```

**② 전부 인증 필요 (가장 안전)**

```json
{ "rules": { ".read": "auth != null", ".write": "auth != null" } }
```

이렇게 좁히면 뮤즈도 인증을 붙여야 합니다. 방법은 두 가지:

- **익명 인증 + ID 토큰**: Firebase Console → Authentication → 익명 로그인 사용 →
  뮤즈가 `signInAnonymously()`로 받은 ID 토큰을 REST 호출에 `?auth=<idToken>`으로 붙입니다.
  ```bash
  curl -X PATCH "$DB/agents/muse.json?auth=$ID_TOKEN" -H 'Content-Type: application/json' -d '{...}'
  ```
- **서비스 계정 토큰**: 서버에서 `firebase-admin`으로 만든 액세스 토큰을 `?access_token=`으로 사용.

**③ 웹 앱만 허용 — App Check**

Console → App Check에서 웹 앱에 reCAPTCHA v3를 등록하고 RTDB에 App Check 강제를 켜면,
등록된 웹 앱(이 오피스) 외의 클라이언트는 규칙과 무관하게 차단됩니다. 뮤즈는 App Check 토큰을
발급받아야 하므로, 뮤즈를 붙일 때는 ①②를 함께 쓰는 편이 쉽습니다.

### 7-3. 지금 상태에서의 실무 수칙

- 공개 DB에는 **작업 요약만** (개인정보·계정·비밀번호·주소·연락처 금지). `sync_status.py`가 이 규칙을 강제합니다.
- PIN 숫자를 공개 저장소(README·커밋 메시지)에 적지 마세요. 이 문서에는 일부러 적지 않았습니다.
- 민감한 내용이 필요해지면 규칙을 ①②로 좁힌 뒤 그때 옮기세요.

---

## 8. 로컬에서 실행

```bash
python3 -m http.server 8080
# http://localhost:8080
```

정적 파일 3개(`index.html`, `styles.css`, `app.js`) + CLI(`sync_status.py`)뿐이라 빌드가 없습니다.
GitHub Pages(`main` 브랜치 루트)에 그대로 배포됩니다.

## 9. 수정 후 배포

```bash
git add -A && git commit -m "update: ..." && git push
# Pages가 1~2분 안에 자동 반영 (index.html/app.js의 ?v= 쿼리도 함께 올려 캐시를 비웁니다)
```
