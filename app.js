// ===== 몽 & 뮤즈 실시간 오피스 =====
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getDatabase, ref, onValue, update, push, remove, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";

/* ---------- Firebase ---------- */
const firebaseConfig = {
  apiKey: "AIzaSyAq8tEYSNiv2Wc-a7IuFFshWMdoOd1tIyI",
  authDomain: "mong-muse-office.firebaseapp.com",
  databaseURL: "https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "mong-muse-office",
  storageBucket: "mong-muse-office.firebasestorage.app",
  messagingSenderId: "96911201003",
  appId: "1:96911201003:web:a9e0003f2ff33af09724ae"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

/* ---------- constants ---------- */
const ZONE_IDS = ["boss", "mong", "muse", "meeting", "lounge"];
const STATUS_LABEL = {
  working: "작업 중",
  thinking: "생각 중",
  meeting: "회의 중",
  resting: "쉬는 중",
  offline: "오프라인"
};
const OWNER_LABEL = { mong: "몽", muse: "뮤즈", both: "공동" };
const OWNER_ORDER = { mong: 0, muse: 1, both: 2 };
const SENDER_LABEL = { boss: "원석 행님", mong: "몽", muse: "뮤즈" };
const SENDER_ICON = { boss: "원", mong: "ㅈ", muse: "M" };
const TASK_STATUS = ["todo", "doing", "done"];

/* ---------- state ---------- */
let agents = {};
let tasks = {};
let messages = {};
let selectedAgent = "mong";
let guideBound = false;

const $ = (sel) => document.querySelector(sel);

/* ---------- utils ---------- */
function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 2200);
}

function timeLabel(ms) {
  if (!ms || typeof ms !== "number") return "";
  const d = new Date(ms);
  const now = Date.now();
  const diff = Math.max(0, now - ms);
  if (diff < 60_000) return "방금";
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + "분 전";
  if (diff < 86_400_000) {
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  return (d.getMonth() + 1) + "/" + d.getDate() + " " +
    String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/* ---------- connection badge ---------- */
let disconnectedAt = 0;

function paintBadge(kind, text) {
  const badge = $("#conn-badge");
  badge.classList.remove("badge--on", "badge--off", "badge--wait");
  badge.classList.add("badge--" + kind);
  $("#conn-text").textContent = text;
}

onValue(ref(db, ".info/connected"), (snap) => {
  const on = snap.val() === true;
  if (on) {
    disconnectedAt = 0;
    paintBadge("on", "실시간 연결됨");
    return;
  }
  // 잠깐 끊기는 경우(모바일 백그라운드 등)는 자동 재연결되므로 바로 경고하지 않는다
  if (!disconnectedAt) {
    disconnectedAt = Date.now();
    paintBadge("wait", "재연결 중…");
    setTimeout(() => {
      if (disconnectedAt) paintBadge("off", "연결 끊김");
    }, 8000);
  }
}, (err) => {
  paintBadge("off", "연결 오류");
  console.error("connection error", err);
});

/* ---------- agents ---------- */
onValue(ref(db, "agents"), (snap) => {
  agents = snap.val() || {};
  renderAgents();
}, (err) => {
  console.error("agents read failed", err);
  toast("에이전트 데이터를 읽지 못했어요: " + err.code);
});

function renderAgents() {
  ["mong", "muse"].forEach((id) => {
    const el = document.getElementById("agent-" + id);
    if (!el) return;
    const data = agents[id] || {};

    const bubble = document.getElementById("bubble-" + id);
    const text = (data.bubble || "").trim();
    if (text) {
      if (bubble.textContent !== text) bubble.textContent = text;
      bubble.hidden = false;
    } else {
      bubble.hidden = true;
    }

    const chip = el.querySelector(".status-chip");
    const st = data.status && STATUS_LABEL[data.status] ? data.status : "offline";
    chip.dataset.status = st;
    chip.textContent = STATUS_LABEL[st];

    const taskEl = document.getElementById("task-" + id);
    const taskText = (data.currentTask || "").trim();
    taskEl.textContent = taskText || "—";
    taskEl.title = taskText;

    el.classList.toggle("is-offline", st === "offline");

    const zoneEl = document.querySelector('.zone[data-zone="' + id + '"]');
    if (zoneEl) zoneEl.classList.toggle("is-active",
      (data.zone || "") === id && st !== "offline");
  });

  document.querySelectorAll(".zone").forEach((z) => {
    const zid = z.dataset.zone;
    const occupied = ["mong", "muse"].some((id) => {
      const d = agents[id] || {};
      return d.zone === zid && d.status !== "offline";
    });
    z.classList.toggle("is-active", occupied);
  });

  positionAgents();
  syncControlUI();
}

function positionAgents() {
  const office = document.getElementById("office");
  if (!office) return;
  const o = office.getBoundingClientRect();
  if (!o.width) return;

  ["mong", "muse"].forEach((id) => {
    const el = document.getElementById("agent-" + id);
    const data = agents[id] || {};
    const zoneId = ZONE_IDS.includes(data.zone) ? data.zone : (id === "mong" ? "mong" : "muse");
    const zoneEl = office.querySelector('.zone[data-zone="' + zoneId + '"]');
    if (!zoneEl) return;
    const z = zoneEl.getBoundingClientRect();
    // 몽이 몽의 책상에 있을 때, 뮤즈와 겹치지 않도록 살짝 좌우로 비켜 세운다
    const nudge = (id === "muse" ? 1 : -1) * Math.min(z.width * 0.16, 30);
    const left = z.left - o.left + z.width / 2 + (ZONE_IDS.includes(data.zone) ? nudge : 0);
    // 구역 이름표 바로 아래부터 캐릭터·말풍선을 쌓는다(폰트 크기가 달라도 겹치지 않게)
    const labelEl = zoneEl.querySelector(".zone-name");
    const labelBottom = labelEl ? labelEl.getBoundingClientRect().bottom - o.top : (z.top - o.top) + 22;
    const top = labelBottom + 4;
    el.style.left = left + "px";
    el.style.top = top + "px";
  });
}

window.addEventListener("resize", () => {
  clearTimeout(positionAgents._t);
  positionAgents._t = setTimeout(positionAgents, 120);
});
window.addEventListener("orientationchange", () => setTimeout(positionAgents, 260));

/* ---------- controls ---------- */
document.getElementById("agent-seg").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-agent]");
  if (!btn) return;
  selectedAgent = btn.dataset.agent;
  document.querySelectorAll("#agent-seg .seg-btn").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.agent === selectedAgent);
  });
  syncControlUI();
});

document.getElementById("zone-chips").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-zone]");
  if (!btn) return;
  sendAgentUpdate({ zone: btn.dataset.zone }, "위치를 옮겼어요");
});

document.getElementById("status-chips").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-status]");
  if (!btn) return;
  sendAgentUpdate({ status: btn.dataset.status }, "상태를 바꿨어요");
});

document.getElementById("bubble-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("bubble-input");
  const text = input.value.trim();
  if (!text) return;
  sendAgentUpdate({ bubble: text }, "말풍선을 띄웠어요");
  input.value = "";
});

function sendAgentUpdate(patch, okText) {
  const payload = { ...patch, updatedAt: Date.now() };
  update(ref(db, "agents/" + selectedAgent), payload)
    .then(() => toast(okText))
    .catch((err) => {
      console.error("agent update failed", err);
      toast("저장 실패: " + err.code);
    });
}

function syncControlUI() {
  const data = agents[selectedAgent] || {};
  document.querySelectorAll("#zone-chips .chip").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.zone === data.zone);
  });
  document.querySelectorAll("#status-chips .chip").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.status === data.status);
  });
  const input = document.getElementById("bubble-input");
  if (document.activeElement !== input) input.value = data.bubble || "";
}

/* ---------- kanban ---------- */
onValue(ref(db, "tasks"), (snap) => {
  tasks = snap.val() || {};
  renderTasks();
}, (err) => {
  console.error("tasks read failed", err);
  toast("작업을 읽지 못했어요: " + err.code);
});

function renderTasks() {
  const buckets = { todo: [], doing: [], done: [] };
  Object.entries(tasks).forEach(([id, t]) => {
    if (!t) return;
    const st = TASK_STATUS.includes(t.status) ? t.status : "todo";
    buckets[st].push({ id, ...t });
  });

  TASK_STATUS.forEach((st) => {
    const body = document.getElementById("col-" + st);
    const items = buckets[st].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    document.getElementById("count-" + st).textContent = items.length;

    if (!items.length) {
      body.innerHTML = '<div class="empty">비어 있어요</div>';
      return;
    }
    body.innerHTML = items.map((t) => {
      const owner = OWNER_LABEL[t.owner] ? t.owner : "both";
      const idx = TASK_STATUS.indexOf(st);
      return `
        <div class="task${st === "done" ? " is-done" : ""}" data-owner="${owner}" data-id="${escapeHtml(t.id)}">
          <div class="task-top">
            <span class="owner-badge" data-owner="${owner}">${OWNER_LABEL[owner]}</span>
            <span class="task-time">${timeLabel(t.createdAt)}</span>
          </div>
          <div class="task-title">${escapeHtml(t.title || "(제목 없음)")}</div>
          <div class="task-actions">
            ${idx > 0 ? `<button class="icon-btn" data-move="${st}" data-dir="-1" type="button" title="이전 단계">◀</button>` : ""}
            ${idx < 2 ? `<button class="icon-btn" data-move="${st}" data-dir="1" type="button" title="다음 단계">▶</button>` : ""}
            <button class="icon-btn icon-btn--danger" data-del="1" type="button" title="삭제">✕</button>
          </div>
        </div>`;
    }).join("");
  });
}

document.getElementById("task-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const titleEl = document.getElementById("task-title");
  const title = titleEl.value.trim();
  if (!title) return;
  const owner = document.getElementById("task-owner").value;
  const status = document.getElementById("task-status").value;
  push(ref(db, "tasks"), {
    title,
    owner: OWNER_LABEL[owner] ? owner : "both",
    status: TASK_STATUS.includes(status) ? status : "todo",
    createdAt: Date.now()
  }).then(() => {
    titleEl.value = "";
    toast("작업을 추가했어요");
  }).catch((err) => {
    console.error("task add failed", err);
    toast("추가 실패: " + err.code);
  });
});

document.querySelectorAll(".column-body").forEach((body) => {
  body.addEventListener("click", (e) => {
    const card = e.target.closest(".task");
    if (!card) return;
    const id = card.dataset.id;
    const moveBtn = e.target.closest("[data-move]");
    const delBtn = e.target.closest("[data-del]");

    if (moveBtn) {
      const cur = moveBtn.dataset.move;
      const dir = Number(moveBtn.dataset.dir);
      const next = TASK_STATUS[TASK_STATUS.indexOf(cur) + dir];
      if (!next) return;
      update(ref(db, "tasks/" + id), { status: next })
        .catch((err) => { console.error(err); toast("변경 실패: " + err.code); });
    } else if (delBtn) {
      remove(ref(db, "tasks/" + id))
        .then(() => toast("작업을 지웠어요"))
        .catch((err) => { console.error(err); toast("삭제 실패: " + err.code); });
    }
  });
});

/* ---------- chat ---------- */
onValue(ref(db, "messages"), (snap) => {
  messages = snap.val() || {};
  renderMessages();
}, (err) => {
  console.error("messages read failed", err);
  toast("메시지를 읽지 못했어요: " + err.code);
});

function renderMessages() {
  const feed = document.getElementById("chat-feed");
  const list = Object.entries(messages)
    .filter(([, m]) => m && (m.text || "").length)
    .map(([id, m]) => ({ id, ...m }))
    .sort((a, b) => (a.at || 0) - (b.at || 0));

  if (!list.length) {
    feed.innerHTML = '<div class="empty">아직 대화가 없어요. 첫 메시지를 보내 보세요!</div>';
    return;
  }

  const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60;
  feed.innerHTML = list.map((m) => {
    const sender = SENDER_LABEL[m.sender] ? m.sender : "muse";
    return `
      <div class="msg" data-sender="${sender}">
        <div class="msg-avatar">${SENDER_ICON[sender]}</div>
        <div class="msg-body">
          <div class="msg-head">
            <span class="msg-name">${SENDER_LABEL[sender]}</span>
            <span class="msg-time">${timeLabel(m.at)}</span>
          </div>
          <div class="msg-text">${escapeHtml(m.text)}</div>
        </div>
      </div>`;
  }).join("");

  if (nearBottom) feed.scrollTop = feed.scrollHeight;
}

document.getElementById("chat-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("chat-input");
  const text = input.value.trim();
  if (!text) return;
  const sender = document.getElementById("chat-sender").value;
  push(ref(db, "messages"), {
    sender: SENDER_LABEL[sender] ? sender : "muse",
    text,
    at: Date.now()
  }).then(() => {
    input.value = "";
    const feed = document.getElementById("chat-feed");
    feed.scrollTop = feed.scrollHeight;
  }).catch((err) => {
    console.error("message send failed", err);
    toast("전송 실패: " + err.code);
  });
});

/* ---------- guide modal ---------- */
const DB_URL = firebaseConfig.databaseURL;
const GUIDE = {
  "curl-agent": `curl -X PATCH \\
  '${DB_URL}/agents/muse.json' \\
  -H 'Content-Type: application/json' \\
  -d '{
    "name": "뮤즈",
    "zone": "meeting",
    "status": "working",
    "bubble": "회의실에서 정리 중이에요!",
    "currentTask": "칸반 보드 정리",
    "updatedAt": 1765850000000
  }'`,
  "curl-task": `curl -X POST \\
  '${DB_URL}/tasks.json' \\
  -H 'Content-Type: application/json' \\
  -d '{
    "title": "뮤즈가 만든 새 작업",
    "owner": "muse",
    "status": "todo",
    "createdAt": 1765850000000
  }'`,
  "curl-msg": `curl -X POST \\
  '${DB_URL}/messages.json' \\
  -H 'Content-Type: application/json' \\
  -d '{
    "sender": "muse",
    "text": "행님, 뮤즈 연결 완료했습니다!",
    "at": 1765850000000
  }'`,
  "curl-get": `curl '${DB_URL}/.json'
curl '${DB_URL}/agents/muse.json'`,
  "js-agent": `await fetch('${DB_URL}/agents/muse.json', {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    zone: 'lounge',
    status: 'resting',
    bubble: '잠깐 커피 타임 ☕',
    updatedAt: Date.now()
  })
});`,
  "js-sdk": `import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getDatabase, ref, onValue, update } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";

const app = initializeApp({
  apiKey: "${firebaseConfig.apiKey}",
  authDomain: "${firebaseConfig.authDomain}",
  databaseURL: "${DB_URL}",
  projectId: "${firebaseConfig.projectId}",
  appId: "${firebaseConfig.appId}"
});
const db = getDatabase(app);

// 실시간 구독
onValue(ref(db, 'agents'), (snap) => console.log(snap.val()));
onValue(ref(db, 'tasks'), (snap) => console.log(snap.val()));

// 쓰기
update(ref(db, 'agents/muse'), { status: 'working', bubble: '작업 시작!' });`
};

function fillGuide() {
  Object.entries(GUIDE).forEach(([id, text]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  });
  const dbEl = document.getElementById("guide-dburl");
  if (dbEl) dbEl.textContent = DB_URL;
  const footDb = document.getElementById("foot-db");
  if (footDb) footDb.href = DB_URL + "/.json";
}

function openGuide() {
  fillGuide();
  $("#guide-modal").hidden = false;
  document.body.style.overflow = "hidden";
  if (!guideBound) {
    guideBound = true;
    document.querySelectorAll("[data-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const key = btn.dataset.copy;
        const text = key === "guide-dburl" ? DB_URL : (GUIDE[key] || "");
        try {
          await navigator.clipboard.writeText(text);
          const old = btn.textContent;
          btn.textContent = "복사됨 ✓";
          setTimeout(() => { btn.textContent = old; }, 1400);
        } catch {
          toast("복사 권한이 없어 선택해서 복사해 주세요");
        }
      });
    });
    $("#guide-modal").addEventListener("click", (e) => {
      if (e.target.id === "guide-modal") closeGuide();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("#guide-modal").hidden) closeGuide();
    });
  }
}

function closeGuide() {
  $("#guide-modal").hidden = true;
  document.body.style.overflow = "";
}

$("#guide-open").addEventListener("click", openGuide);
$("#guide-close").addEventListener("click", closeGuide);

/* ---------- boot ---------- */
fillGuide();
setTimeout(positionAgents, 300);
setTimeout(positionAgents, 1200);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(positionAgents);

window.addEventListener("error", (e) => {
  console.error("page error", e.message);
});

console.log("[office] ready @", DB_URL);
