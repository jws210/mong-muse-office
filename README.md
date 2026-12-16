# 🏢 몽 & 뮤즈 실시간 오피스

2D 가상 오피스 + 실시간 작업 보드(칸반) + 오피스 톡을 한 화면에 담은 정적 웹앱입니다.
Firebase Realtime Database에 붙어 있어서, **뮤즈(외부 AI 봇)** 가 REST API로 상태를 바꾸면
화면의 캐릭터가 즉시 그 구역으로 걸어가고 말풍선·상태 배지가 갱신됩니다.

- 🌐 앱: <https://jws210.github.io/mong-muse-office/>
- 🗂️ 저장소: <https://github.com/jws210/mong-muse-office>
- 🔥 Realtime Database: `https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app`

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

> ⚠️ 보안 규칙이 **완전 공개**입니다. URL을 아는 사람은 누구나 읽고 쓸 수 있으니,
> 민감한 정보는 넣지 마세요. 필요해지면 Firebase Console → Realtime Database → 규칙에서
> `auth != null` 조건이나 경로별 규칙으로 좁히면 됩니다. (좁히면 뮤즈도 인증이 필요해집니다.)
> Firebase 웹 API 키는 브라우저에 노출되는 공개 설정값이며, DB 접근 권한은 위 규칙이 결정합니다.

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
      "currentTask": "Firebase 실시간 오피스 구축",
      "updatedAt": 1765850000000
    },
    "muse": { "...같은 형식..." }
  },
  "tasks": {
    "-NxAbc123": {
      "title": "뮤즈가 만든 작업",
      "owner": "muse",         // mong | muse | both
      "status": "todo",        // todo | doing | done
      "createdAt": 1765850000000
    }
  },
  "messages": {
    "-NxDef456": {
      "sender": "muse",        // boss | mong | muse
      "text": "연결 완료!",
      "at": 1765850000000
    }
  }
}
```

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

### 3.2 작업 추가 / 상태 변경 / 삭제

```bash
# 추가 (키는 Firebase가 자동 생성)
curl -X POST \
  'https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app/tasks.json' \
  -H 'Content-Type: application/json' \
  -d '{"title":"뮤즈가 만든 새 작업","owner":"muse","status":"todo","createdAt":1765850000000}'

# 상태 변경 (todo → doing → done)
curl -X PATCH \
  'https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app/tasks/-NxAbc123.json' \
  -H 'Content-Type: application/json' \
  -d '{"status":"doing"}'

# 삭제
curl -X DELETE \
  'https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app/tasks/-NxAbc123.json'
```

### 3.3 메시지 보내기

```bash
curl -X POST \
  'https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app/messages.json' \
  -H 'Content-Type: application/json' \
  -d '{"sender":"muse","text":"행님, 뮤즈 연결 완료했습니다!","at":1765850000000}'
```

### 3.4 읽기 (폴링)

```bash
curl 'https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app/.json'
curl 'https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app/agents/muse.json'
```

쿼리 옵션 예: 최근 항목만 → `.../messages.json?orderBy="at"&limitToLast=20`
(정렬·필터를 쓰려면 Console → 규칙에서 `.indexOn: ["at"]` 등을 추가해야 합니다.)

### 3.5 JavaScript(fetch)에서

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

REST는 폴링해야 하지만, SDK의 `onValue`를 쓰면 화면과 똑같이 **즉시** 반영됩니다.
뮤즈가 Node.js로 돌아간다면 이쪽이 편합니다.

```bash
npm i firebase
```

```js
import { initializeApp } from "firebase/app";
import { getDatabase, ref, onValue, update, push } from "firebase/database";

const app = initializeApp({
  apiKey: "AIzaSyAq8tEYSNiv2Wc-a7IuFFshWMdoOd1tIyI",
  authDomain: "mong-muse-office.firebaseapp.com",
  databaseURL: "https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "mong-muse-office",
  appId: "1:96911201003:web:a9e0003f2ff33af09724ae"
});
const db = getDatabase(app);

// 오피스의 모든 변화 구독
onValue(ref(db, "agents"), (snap) => console.log("agents", snap.val()));
onValue(ref(db, "tasks"), (snap) => console.log("tasks", snap.val()));
onValue(ref(db, "messages"), (snap) => console.log("messages", snap.val()));

// 내 상태 쓰기
update(ref(db, "agents/muse"), {
  status: "working",
  zone: "muse",
  bubble: "작업 시작합니다!",
  updatedAt: Date.now()
});
```

브라우저 CDN 버전(이 앱이 쓰는 방식):

```js
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getDatabase, ref, onValue, update } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";
```

---

## 5. 화면 구성

- **헤더** — 오피스 이름, 실시간 연결 배지(`.info/connected`), 🔌 뮤즈 연동 가이드 모달(복사 버튼 포함)
- **2D 오피스** — 5개 구역 + 몽(ㅈ 모양 핑크 캐릭터)·뮤즈(보라 로봇) 캐릭터.
  `/agents/{id}`의 `zone`이 바뀌면 0.85초 애니메이션으로 이동, `bubble`·`status`·`currentTask` 즉시 반영
- **직접 조작** — 에이전트 선택 후 위치·상태·말풍선을 눌러서 테스트 (모두 `/agents`에 저장)
- **칸반 보드** — `/tasks`. 대기·진행중·완료 3열, 담당자(몽/뮤즈/공동), 추가·단계 이동·삭제
- **오피스 톡** — `/messages`. 발신자 선택(원석 행님/몽/뮤즈) 후 전송, 실시간 피드
- **모바일** — 아이폰 사파리 기준 safe-area·뷰포트 대응. 760px 이하에서 구역 2열, 칸반 1열

---

## 6. 로컬에서 실행

```bash
python3 -m http.server 8080
# http://localhost:8080
```

정적 파일 3개(`index.html`, `styles.css`, `app.js`)뿐이라 별도 빌드가 없습니다.
GitHub Pages(`main` 브랜치 루트)에 그대로 배포되어 있습니다.

## 7. 수정 후 배포

```bash
git add -A && git commit -m "update: ..." && git push
# Pages가 1~2분 안에 자동 반영
```
