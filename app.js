// ===== 몽 & 뮤즈 실시간 오피스 (v2) =====
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getDatabase, ref, onValue, update, push, remove, set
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
const DB_URL = firebaseConfig.databaseURL;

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
const SENDER_LABEL = { boss: "원석 행님", mong: "몽", muse: "뮤즈" };
const SENDER_ICON = { boss: "원", mong: "ㅈ", muse: "M" };
const TASK_STATUS = ["todo", "doing", "done"];

// 🤝 역할 분담 파이프라인: 조사/초안(뮤즈) → 실행(몽) → 완료
const PIPE_STEPS = [
  { status: "todo", label: "조사/초안", who: "뮤즈" },
  { status: "doing", label: "실행", who: "몽" },
  { status: "done", label: "완료", who: "🏁" }
];
const HAND_LABEL = { todo: "몽에게 넘기기", doing: "완료 처리" };

/* ---------- storage keys ---------- */
const PIN_KEY = "mongmuse.pin";
const UNLOCK_KEY = "mongmuse.unlocked";     // sessionStorage: 탭을 닫으면 다시 잠김
const THEME_KEY = "mongmuse.theme";         // auto | day | sunset | night
const DEFAULT_PIN = "0210";

/* ---------- state ---------- */
let agents = {};
let tasks = {};
let messages = {};
let board = {};
let selectedAgent = "mong";
let guideBound = false;
let themeMode = localStorage.getItem(THEME_KEY) || "auto";
let realtimeStarted = false;
let tasksInitialized = false;
let prevTasks = {};
let celebBubbles = {};   // { mong|muse: {text, until} }

const $ = (sel) => document.querySelector(sel);

/* ---------- utils ---------- */
function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 2200);
}

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function timeLabel(ms) {
  if (!ms || typeof ms !== "number") return "";
  const d = new Date(ms);
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60_000) return "방금";
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + "분 전";
  if (diff < 86_400_000) {
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  return (d.getMonth() + 1) + "/" + d.getDate() + " " +
    String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

/* ---------- 한국 시간 ---------- */
const SEOUL_TZ = "Asia/Seoul";
const seoulFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: SEOUL_TZ,
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
  weekday: "short", hour12: false
});
const WEEK_KR = { Mon: "월", Tue: "화", Wed: "수", Thu: "목", Fri: "금", Sat: "토", Sun: "일" };

function seoulNow() {
  const parts = seoulFmt.formatToParts(new Date());
  const o = {};
  parts.forEach((p) => { o[p.type] = p.value; });
  const hh = Number(o.hour) % 24;
  return {
    y: Number(o.year), m: Number(o.month), d: Number(o.day),
    hh, mm: Number(o.minute), ss: Number(o.second),
    weekday: WEEK_KR[o.weekday] || ""
  };
}

function todayKey() {
  const t = seoulNow();
  return t.y + "-" + String(t.m).padStart(2, "0") + "-" + String(t.d).padStart(2, "0");
}

/** YYYY-MM-DD 까지 남은 일수 (오늘=0) */
function daysUntil(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ""))) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d);
  const t = seoulNow();
  const today = Date.UTC(t.y, t.m - 1, t.d);
  return Math.round((target - today) / 86_400_000);
}

function ddayLabel(n) {
  if (n === null) return "—";
  if (n === 0) return "D-DAY";
  return n > 0 ? "D-" + n : "D+" + (-n);
}

function dateShort(dateStr) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(dateStr || ""));
  return m ? Number(m[1]) + "/" + Number(m[2]) : "";
}

/* ================= 🔒 PIN LOCK ================= */
function getPin() {
  const p = localStorage.getItem(PIN_KEY);
  return /^\d{4}$/.test(p || "") ? p : DEFAULT_PIN;
}

let pinBuffer = "";

function paintPinDots() {
  document.querySelectorAll("#lock-pin .pin-dot").forEach((dot, i) => {
    dot.classList.toggle("is-on", i < pinBuffer.length);
  });
}

function pinKey(k) {
  if (k === "clear") { pinBuffer = ""; paintPinDots(); return; }
  if (k === "back") { pinBuffer = pinBuffer.slice(0, -1); paintPinDots(); return; }
  if (!/^\d$/.test(k) || pinBuffer.length >= 4) return;
  pinBuffer += k;
  paintPinDots();
  if (pinBuffer.length === 4) setTimeout(tryUnlock, 140);
}

function tryUnlock() {
  if (pinBuffer === getPin()) {
    unlockOffice();
    return;
  }
  const box = $("#lock-pin");
  box.classList.remove("is-wrong");
  void box.offsetWidth;
  box.classList.add("is-wrong");
  $("#lock-msg").textContent = "PIN이 맞지 않아요. 다시 입력해 주세요.";
  $("#lock-msg").classList.add("is-error");
  pinBuffer = "";
  setTimeout(paintPinDots, 220);
}

function unlockOffice() {
  pinBuffer = "";
  paintPinDots();
  sessionStorage.setItem(UNLOCK_KEY, "1");
  document.body.classList.remove("is-locked");
  $("#lock").hidden = true;
  document.body.style.overflow = "";
  startRealtime();
}

function lockOffice(reload = true) {
  sessionStorage.removeItem(UNLOCK_KEY);
  if (reload) {
    window.location.reload();
    return;
  }
  document.body.classList.add("is-locked");
  $("#lock").hidden = false;
  document.body.style.overflow = "hidden";
}

function isLocked() {
  return document.body.classList.contains("is-locked");
}

$("#keypad").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-key]");
  if (btn) pinKey(btn.dataset.key);
});

document.addEventListener("keydown", (e) => {
  if (!isLocked()) return;
  if (/^\d$/.test(e.key)) pinKey(e.key);
  else if (e.key === "Backspace") pinKey("back");
  else if (e.key === "Escape") pinKey("clear");
});

$("#lock-now").addEventListener("click", () => lockOffice(true));

/* ================= 🕒 조명 (낮/노을/밤) ================= */
function themePeriod(hour) {
  if (hour >= 6 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "sunset";
  return "night";
}

const THEME_META = {
  day: { label: "낮", icon: "☀️", color: "#f3eeff", orb: "" },
  sunset: { label: "노을", icon: "🌇", color: "#ffdcc4", orb: "🌇" },
  night: { label: "밤", icon: "🌙", color: "#12101f", orb: "🌙" }
};

function applyTheme() {
  const t = seoulNow();
  const auto = themePeriod(t.hh);
  const eff = themeMode === "auto" ? auto : themeMode;
  const meta = THEME_META[eff] || THEME_META.day;

  document.body.dataset.theme = eff;
  document.body.dataset.themeMode = themeMode;

  const colorMeta = document.querySelector('meta[name="theme-color"]');
  if (colorMeta) colorMeta.setAttribute("content", meta.color);

  const themeBtn = $("#theme-btn");
  themeBtn.textContent = themeMode === "auto"
    ? `🕒 자동 · ${meta.icon} ${meta.label}`
    : `${meta.icon} ${meta.label}`;
  themeBtn.title = "누를 때마다 자동 → 낮 → 노을 → 밤 순서로 바뀝니다";

  const lightBadge = $("#light-badge");
  if (lightBadge) {
    lightBadge.textContent = `${meta.icon} ${meta.label}${themeMode === "auto" ? " (자동)" : ""}`;
    lightBadge.dataset.theme = eff;
  }

  const orb = $("#sky-orb");
  if (orb) orb.textContent = meta.orb;

  document.querySelectorAll("#theme-seg [data-theme-mode]").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.themeMode === themeMode);
  });
}

$("#theme-btn").addEventListener("click", () => {
  const order = ["auto", "day", "sunset", "night"];
  themeMode = order[(order.indexOf(themeMode) + 1) % order.length];
  localStorage.setItem(THEME_KEY, themeMode);
  applyTheme();
  toast("조명: " + (themeMode === "auto" ? "자동(한국 시간)" : (THEME_META[themeMode] || {}).label));
});

$("#theme-seg").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-theme-mode]");
  if (!btn) return;
  themeMode = btn.dataset.themeMode;
  localStorage.setItem(THEME_KEY, themeMode);
  applyTheme();
});

/* ================= 🖥️ 벽면 전광판 ================= */
function renderBoard() {
  const t = seoulNow();
  $("#board-time").textContent =
    String(t.hh).padStart(2, "0") + ":" + String(t.mm).padStart(2, "0");
  $("#board-date").textContent =
    t.m + "월 " + t.d + "일 " + t.weekday + "요일";

  // 날씨
  const w = board.weather || {};
  $("#board-place").textContent = w.place || "서울";
  $("#bw-icon").textContent = w.icon || "🌤️";
  const temp = (w.temp === 0 || w.temp) ? w.temp : null;
  $("#bw-temp").textContent = temp === null ? "—" : `${temp}°`;
  const cond = w.condition || "";
  const range = (w.high === 0 || w.high || w.low === 0 || w.low) && (w.high || w.low)
    ? `${w.high ?? "?"}° / ${w.low ?? "?"}°`
    : "";
  $("#bw-sub").textContent = [cond, range].filter(Boolean).join(" · ") || "날씨 정보 없음";

  // D-Day
  const ddBox = $("#board-ddays");
  const ddays = Object.entries(board.ddays || {})
    .map(([id, v]) => ({ id, ...v }))
    .filter((v) => v && v.label)
    .map((v) => ({ ...v, n: daysUntil(v.date) }))
    .sort((a, b) => {
      const an = a.n === null ? 9999 : a.n;
      const bn = b.n === null ? 9999 : b.n;
      return an - bn;
    });

  ddBox.innerHTML = ddays.length
    ? ddays.map((v) => `
        <div class="dday${v.n === 0 ? " is-today" : ""}">
          <span class="dday-badge">${ddayLabel(v.n)}</span>
          <span class="dday-body">
            <span class="dday-label">${escapeHtml(v.icon || "")} ${escapeHtml(v.label)}</span>
            <span class="dday-date">${escapeHtml(dateShort(v.date))}</span>
          </span>
        </div>`).join("")
    : '<div class="led-empty">등록된 D-Day가 없어요</div>';

  // 알림
  const notices = Object.entries(board.notices || {})
    .map(([id, v]) => ({ id, ...v }))
    .filter((v) => v && v.text)
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));

  const nb = $("#board-notices");
  nb.innerHTML = notices.length
    ? notices.map((v) => {
        const n = daysUntil(v.date);
        return `<li>
          <span class="note-when">${escapeHtml(dateShort(v.date) || "")}${v.time ? " " + escapeHtml(v.time) : ""}</span>
          <span class="note-text">${escapeHtml(v.text)}</span>
          ${n !== null ? `<span class="note-dday">${ddayLabel(n)}</span>` : ""}
        </li>`;
      }).join("")
    : '<li class="led-empty">등록된 알림이 없어요</li>';

  // 출처
  const attrib = $("#board-attrib");
  const src = w.source || "";
  const when = w.updatedAt ? timeLabel(w.updatedAt) : "";
  attrib.innerHTML = src
    ? `날씨 출처: ${src === "Apple Weather"
        ? '<a href="https://developer.apple.com/weatherkit/data-source-attribution/" target="_blank" rel="noopener">&#xF8FF; Weather</a>'
        : escapeHtml(src)}${when ? " · " + when : ""}`
    : "날씨 출처 미지정";
}

function onBoardChange(snap) {
  board = snap.val() || {};
  if (!isLocked()) renderBoard();
}

/* ---------- 전광판 편집 ---------- */
let boardDraft = { ddays: [], notices: [] };

function rowDdayHtml(v) {
  return `<div class="row row--dday">
    <input class="row-icon" type="text" maxlength="4" placeholder="🚄" value="${escapeHtml(v.icon || "")}" />
    <input class="row-label" type="text" maxlength="40" placeholder="KTX 광주송정→용산 11:05" value="${escapeHtml(v.label || "")}" />
    <input class="row-date" type="date" value="${escapeHtml(v.date || "")}" />
    <button class="icon-btn icon-btn--danger" type="button" data-row-del="dday">✕</button>
  </div>`;
}

function rowNoticeHtml(v) {
  return `<div class="row row--notice">
    <input class="row-text" type="text" maxlength="80" placeholder="에너지정보재단 당첨 발표" value="${escapeHtml(v.text || "")}" />
    <input class="row-date" type="date" value="${escapeHtml(v.date || "")}" />
    <input class="row-time" type="text" maxlength="5" placeholder="14:00" value="${escapeHtml(v.time || "")}" />
    <button class="icon-btn icon-btn--danger" type="button" data-row-del="notice">✕</button>
  </div>`;
}

function paintDdayRows() {
  const box = $("#dday-rows");
  box.innerHTML = boardDraft.ddays.length
    ? boardDraft.ddays.map(rowDdayHtml).join("")
    : '<div class="empty">아직 없음</div>';
}

function paintNoticeRows() {
  const box = $("#notice-rows");
  box.innerHTML = boardDraft.notices.length
    ? boardDraft.notices.map(rowNoticeHtml).join("")
    : '<div class="empty">아직 없음</div>';
}

function collectRows() {
  const readRows = (boxSel, type) => Array.from(document.querySelectorAll(boxSel + " .row")).map((row, i) => {
    if (type === "dday") {
      return {
        id: (boardDraft.ddays[i] || {}).id,
        icon: row.querySelector(".row-icon").value.trim(),
        label: row.querySelector(".row-label").value.trim(),
        date: row.querySelector(".row-date").value
      };
    }
    return {
      id: (boardDraft.notices[i] || {}).id,
      text: row.querySelector(".row-text").value.trim(),
      date: row.querySelector(".row-date").value,
      time: row.querySelector(".row-time").value.trim()
    };
  });
  return { ddays: readRows("#dday-rows", "dday"), notices: readRows("#notice-rows", "notice") };
}

function openBoardEdit() {
  const w = board.weather || {};
  const ddays = Object.entries(board.ddays || {}).map(([id, v]) => ({ id, ...(v || {}) }))
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  const notices = Object.entries(board.notices || {}).map(([id, v]) => ({ id, ...(v || {}) }))
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));

  boardDraft = { ddays, notices };

  $("#be-place").value = w.place || "서울";
  $("#be-icon").value = w.icon || "☁️";
  $("#be-temp").value = w.temp ?? "";
  $("#be-range").value = (w.high ?? "") + " / " + (w.low ?? "");
  $("#be-cond").value = w.condition || "";
  $("#be-source").value = w.source || "";

  paintDdayRows();
  paintNoticeRows();
  $("#board-modal").hidden = false;
  document.body.style.overflow = "hidden";
}

function closeBoardEdit() {
  $("#board-modal").hidden = true;
  document.body.style.overflow = "";
}

$("#board-edit").addEventListener("click", openBoardEdit);
$("#board-close").addEventListener("click", closeBoardEdit);

$("#dday-add").addEventListener("click", () => {
  boardDraft = { ...boardDraft, ...collectRows() };
  boardDraft.ddays.push({ id: "", icon: "", label: "", date: "" });
  paintDdayRows();
});

$("#notice-add").addEventListener("click", () => {
  boardDraft = { ...boardDraft, ...collectRows() };
  boardDraft.notices.push({ id: "", text: "", date: "", time: "" });
  paintNoticeRows();
});

$("#board-modal").addEventListener("click", (e) => {
  if (e.target.id === "board-modal") closeBoardEdit();
  const del = e.target.closest("[data-row-del]");
  if (!del) return;
  const merged = collectRows();
  if (del.dataset.rowDel === "dday") {
    const idx = Array.from(document.querySelectorAll("#dday-rows .row")).indexOf(del.closest(".row"));
    merged.ddays.splice(idx, 1);
    boardDraft = merged;
    paintDdayRows();
  } else {
    const idx = Array.from(document.querySelectorAll("#notice-rows .row")).indexOf(del.closest(".row"));
    merged.notices.splice(idx, 1);
    boardDraft = merged;
    paintNoticeRows();
  }
});

function parseNum(v) {
  const n = Number(String(v).replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : null;
}

$("#board-save").addEventListener("click", async () => {
  const merged = collectRows();
  const rangeParts = String($("#be-range").value).split("/").map((s) => s.trim());

  const weather = {
    place: $("#be-place").value.trim() || "서울",
    icon: $("#be-icon").value.trim() || "🌤️",
    temp: parseNum($("#be-temp").value),
    high: parseNum(rangeParts[0] || ""),
    low: parseNum(rangeParts[1] || ""),
    condition: $("#be-cond").value.trim(),
    source: $("#be-source").value.trim(),
    updatedAt: Date.now()
  };

  const toMap = (rows, minKey) => {
    const out = {};
    rows.forEach((r, i) => {
      const hasValue = minKey === "label" ? r.label : r.text;
      if (!hasValue) return;
      const id = r.id || ("k" + Date.now() + "_" + i);
      const item = { ...r };
      delete item.id;
      out[id] = item;
    });
    return out;
  };

  try {
    await update(ref(db, "board"), { weather });
    await set(ref(db, "board/ddays"), toMap(merged.ddays, "label"));
    await set(ref(db, "board/notices"), toMap(merged.notices, "text"));
    toast("전광판을 저장했어요");
    closeBoardEdit();
  } catch (err) {
    console.error("board save failed", err);
    toast("저장 실패: " + (err.code || err.message));
  }
});

/* ================= 🎉 완료 축하 연출 ================= */
const confettiCanvas = document.getElementById("confetti");
const cctx = confettiCanvas.getContext("2d");
let particles = [];
let confettiRunning = false;

function sizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  confettiCanvas.width = Math.floor(window.innerWidth * dpr);
  confettiCanvas.height = Math.floor(window.innerHeight * dpr);
  confettiCanvas.style.width = window.innerWidth + "px";
  confettiCanvas.style.height = window.innerHeight + "px";
  cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
sizeCanvas();
window.addEventListener("resize", sizeCanvas);

const CONFETTI_COLORS = ["#ff6fa5", "#6b5bd6", "#3fbfa0", "#e9a13b", "#4b8bf5", "#ffd166"];

function burstConfetti(n = 90) {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const W = window.innerWidth;
  const H = window.innerHeight;
  for (let i = 0; i < n; i++) {
    particles.push({
      x: W / 2 + (Math.random() - 0.5) * W * 0.35,
      y: H * 0.62 + (Math.random() - 0.5) * 60,
      vx: (Math.random() - 0.5) * 9,
      vy: -Math.random() * 11 - 4,
      w: 5 + Math.random() * 6,
      h: 7 + Math.random() * 8,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.28,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      life: 0
    });
  }
  if (!confettiRunning) {
    confettiRunning = true;
    requestAnimationFrame(stepConfetti);
  }
}

function stepConfetti() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  cctx.clearRect(0, 0, W, H);

  particles = particles.filter((p) => p.life < 190 && p.y < H + 40);
  particles.forEach((p) => {
    p.life++;
    p.vy += 0.28;
    p.vx *= 0.995;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    cctx.save();
    cctx.translate(p.x, p.y);
    cctx.rotate(p.rot);
    cctx.globalAlpha = Math.max(0, 1 - p.life / 190);
    cctx.fillStyle = p.color;
    cctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    cctx.restore();
  });

  if (particles.length) {
    requestAnimationFrame(stepConfetti);
  } else {
    confettiRunning = false;
    cctx.clearRect(0, 0, W, H);
  }
}

function celebrateTask(t) {
  const owner = t.owner === "muse" ? "muse" : "mong";
  const title = (t.title || "작업").trim();
  burstConfetti();
  const msg = "🎉 " + title.slice(0, 22) + (title.length > 22 ? "…" : "") + " 완료!";
  celebBubbles[owner] = { text: msg, until: Date.now() + 5200 };
  celebBubbles[owner === "mong" ? "muse" : "mong"] = { text: "수고하셨어요! 👏", until: Date.now() + 5200 };
  renderAgents();
  toast("🎉 완료! " + title);
  setTimeout(() => { renderAgents(); }, 5400);
}

/* ================= 연결 배지 ================= */
let disconnectedAt = 0;

function paintBadge(kind, text) {
  const badge = $("#conn-badge");
  if (!badge) return;
  badge.classList.remove("badge--on", "badge--off", "badge--wait");
  badge.classList.add("badge--" + kind);
  $("#conn-text").textContent = text;
}

/* ================= 에이전트 ================= */
function renderAgents() {
  ["mong", "muse"].forEach((id) => {
    const el = document.getElementById("agent-" + id);
    if (!el) return;
    const data = agents[id] || {};

    const bubble = document.getElementById("bubble-" + id);
    const celeb = celebBubbles[id];
    const celebText = celeb && celeb.until > Date.now() ? celeb.text : "";
    if (celeb && celeb.until <= Date.now()) delete celebBubbles[id];
    const text = (celebText || data.bubble || "").trim();
    if (text) {
      if (bubble.textContent !== text) bubble.textContent = text;
      bubble.hidden = false;
      bubble.classList.toggle("bubble--party", Boolean(celebText));
    } else {
      bubble.hidden = true;
      bubble.classList.remove("bubble--party");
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
    const nudge = (id === "muse" ? 1 : -1) * Math.min(z.width * 0.16, 30);
    const left = z.left - o.left + z.width / 2 + (ZONE_IDS.includes(data.zone) ? nudge : 0);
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
      toast("저장 실패: " + (err.code || err.message));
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

/* ================= 칸반 + 파이프라인 ================= */
function pipelineHtml(status) {
  const idx = Math.max(0, TASK_STATUS.indexOf(status));
  return '<div class="pipe">' + PIPE_STEPS.map((s, i) => {
    const cls = i < idx ? "is-past" : (i === idx ? "is-now" : "");
    return `<span class="pipe-step ${cls}">${s.label}</span>`;
  }).join('<span class="pipe-arrow">›</span>') + "</div>";
}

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
      const handoff = (t.handoffFrom && t.handoffTo)
        ? `<div class="task-handoff">🔁 ${OWNER_LABEL[t.handoffFrom] || t.handoffFrom} → ${OWNER_LABEL[t.handoffTo] || t.handoffTo} · ${timeLabel(t.handoffAt)}</div>`
        : "";
      const doneLine = (st === "done" && t.doneAt)
        ? `<div class="task-handoff task-handoff--done">🏁 완료 ${timeLabel(t.doneAt)}</div>`
        : "";
      const hand = HAND_LABEL[st]
        ? `<button class="btn btn--hand" data-hand="1" type="button">${HAND_LABEL[st]} ➡</button>`
        : "";
      return `
        <div class="task${st === "done" ? " is-done" : ""}" data-owner="${owner}" data-status="${st}" data-id="${escapeHtml(t.id)}">
          <div class="task-top">
            <span class="owner-badge" data-owner="${owner}">${OWNER_LABEL[owner]}</span>
            <span class="task-time">${timeLabel(t.createdAt)}</span>
          </div>
          <div class="task-title">${escapeHtml(t.title || "(제목 없음)")}</div>
          ${pipelineHtml(st)}
          ${handoff}
          ${doneLine}
          <div class="task-actions">
            ${hand}
            ${st !== "todo" ? '<button class="icon-btn" data-back="1" type="button" title="이전 단계로">◀</button>' : ""}
            <button class="icon-btn icon-btn--danger" data-del="1" type="button" title="삭제">✕</button>
          </div>
        </div>`;
    }).join("");
  });
}

function handTask(id, status) {
  if (status === "todo") {
    // 뮤즈(조사/초안) → 몽(실행) 넘김
    update(ref(db, "tasks/" + id), {
      status: "doing",
      owner: "mong",
      handoffFrom: "muse",
      handoffTo: "mong",
      handoffAt: Date.now(),
      updatedAt: Date.now()
    }).catch((err) => toast("넘김 실패: " + (err.code || err.message)));
  } else if (status === "doing") {
    update(ref(db, "tasks/" + id), {
      status: "done",
      doneBy: "mong",
      doneAt: Date.now(),
      updatedAt: Date.now()
    }).catch((err) => toast("완료 처리 실패: " + (err.code || err.message)));
  }
}

document.getElementById("task-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const titleEl = document.getElementById("task-title");
  const title = titleEl.value.trim();
  if (!title) return;
  const owner = document.getElementById("task-owner").value;
  const status = document.getElementById("task-status").value;
  const payload = {
    title,
    owner: OWNER_LABEL[owner] ? owner : "both",
    status: TASK_STATUS.includes(status) ? status : "todo",
    createdAt: Date.now()
  };
  if (payload.status === "done") payload.doneAt = Date.now();
  push(ref(db, "tasks"), payload).then(() => {
    titleEl.value = "";
    toast("작업을 추가했어요");
  }).catch((err) => {
    console.error("task add failed", err);
    toast("추가 실패: " + (err.code || err.message));
  });
});

document.querySelectorAll(".column-body").forEach((body) => {
  body.addEventListener("click", (e) => {
    const card = e.target.closest(".task");
    if (!card) return;
    const id = card.dataset.id;
    const cur = card.dataset.status;
    const handBtn = e.target.closest("[data-hand]");
    const backBtn = e.target.closest("[data-back]");
    const delBtn = e.target.closest("[data-del]");

    if (handBtn) {
      handTask(id, cur);
    } else if (backBtn) {
      const next = TASK_STATUS[Math.max(0, TASK_STATUS.indexOf(cur) - 1)];
      const patch = { status: next, updatedAt: Date.now() };
      if (next === "todo") { patch.handoffFrom = null; patch.handoffTo = null; patch.handoffAt = null; }
      if (next !== "done") { patch.doneAt = null; patch.doneBy = null; }
      update(ref(db, "tasks/" + id), patch)
        .catch((err) => { console.error(err); toast("변경 실패: " + (err.code || err.message)); });
    } else if (delBtn) {
      remove(ref(db, "tasks/" + id))
        .then(() => toast("작업을 지웠어요"))
        .catch((err) => { console.error(err); toast("삭제 실패: " + (err.code || err.message)); });
    }
  });
});

/* ================= 오피스 톡 ================= */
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
    toast("전송 실패: " + (err.code || err.message));
  });
});

/* ================= 실시간 구독 시작 (PIN 해제 후) ================= */
function startRealtime() {
  if (realtimeStarted) return;
  realtimeStarted = true;

  onValue(ref(db, ".info/connected"), (snap) => {
    const on = snap.val() === true;
    if (on) {
      disconnectedAt = 0;
      paintBadge("on", "실시간 연결됨");
      return;
    }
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

  onValue(ref(db, "agents"), (snap) => {
    agents = snap.val() || {};
    renderAgents();
  }, (err) => {
    console.error("agents read failed", err);
    toast("에이전트 데이터를 읽지 못했어요: " + err.code);
  });

  onValue(ref(db, "tasks"), (snap) => {
    const next = snap.val() || {};
    if (tasksInitialized) {
      Object.entries(next).forEach(([id, t]) => {
        if (!t) return;
        const before = prevTasks[id];
        if (t.status === "done" && (!before || before.status !== "done")) celebrateTask(t);
      });
    }
    prevTasks = next;
    tasks = next;
    tasksInitialized = true;
    renderTasks();
  }, (err) => {
    console.error("tasks read failed", err);
    toast("작업을 읽지 못했어요: " + err.code);
  });

  onValue(ref(db, "messages"), (snap) => {
    messages = snap.val() || {};
    renderMessages();
  }, (err) => {
    console.error("messages read failed", err);
    toast("메시지를 읽지 못했어요: " + err.code);
  });

  onValue(ref(db, "board"), onBoardChange, (err) => {
    console.error("board read failed", err);
    toast("전광판을 읽지 못했어요: " + err.code);
  });

  setTimeout(positionAgents, 300);
  setTimeout(positionAgents, 1200);
  setTimeout(positionAgents, 2400);
}

/* ================= 시계 / 조명 타이머 ================= */
function tick() {
  if (isLocked()) return;
  renderBoardClock();
}
function renderBoardClock() {
  const t = seoulNow();
  const timeEl = $("#board-time");
  const dateEl = $("#board-date");
  if (timeEl) timeEl.textContent = String(t.hh).padStart(2, "0") + ":" + String(t.mm).padStart(2, "0");
  if (dateEl) dateEl.textContent = t.m + "월 " + t.d + "일 " + t.weekday + "요일";
}

setInterval(() => {
  tick();
  applyTheme();
}, 1000 * 20);
setInterval(() => { applyTheme(); }, 1000 * 60 * 5);

/* ================= 설정 모달 ================= */
function openSettings() {
  applyTheme();
  $("#settings-dburl").textContent = DB_URL;
  $("#pin-msg").textContent = "";
  $("#pin-form").reset();
  $("#settings-modal").hidden = false;
  document.body.style.overflow = "hidden";
}
function closeSettings() {
  $("#settings-modal").hidden = true;
  document.body.style.overflow = "";
}
$("#settings-open").addEventListener("click", openSettings);
$("#settings-close").addEventListener("click", closeSettings);
$("#settings-modal").addEventListener("click", (e) => {
  if (e.target.id === "settings-modal") closeSettings();
});

$("#pin-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const cur = $("#pin-cur").value.trim();
  const n1 = $("#pin-new").value.trim();
  const n2 = $("#pin-new2").value.trim();
  const msg = $("#pin-msg");
  msg.classList.remove("is-error");

  if (cur !== getPin()) {
    msg.textContent = "현재 PIN이 맞지 않아요.";
    msg.classList.add("is-error");
    return;
  }
  if (!/^\d{4}$/.test(n1)) {
    msg.textContent = "새 PIN은 숫자 4자리로 정해 주세요.";
    msg.classList.add("is-error");
    return;
  }
  if (n1 !== n2) {
    msg.textContent = "새 PIN 확인이 일치하지 않아요.";
    msg.classList.add("is-error");
    return;
  }
  localStorage.setItem(PIN_KEY, n1);
  $("#pin-form").reset();
  toast("PIN을 바꿨어요. 다음 잠금부터 적용됩니다.");
});

/* ================= 뮤즈 연동 가이드 ================= */
const GUIDE = {
  "curl-agent": `curl -X PATCH \\\n  '${DB_URL}/agents/muse.json' \\\n  -H 'Content-Type: application/json' \\\n  -d '{\n    "name": "뮤즈",\n    "zone": "meeting",\n    "status": "working",\n    "bubble": "회의실에서 정리 중이에요!",\n    "currentTask": "칸반 보드 정리",\n    "updatedAt": 1765850000000\n  }'`,
  "curl-task": `# 1) 조사/초안 작업 만들기 (뮤즈)\ncurl -X POST \\\n  '${DB_URL}/tasks.json' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"title":"12월 5차 응모 이벤트 조사","owner":"muse","status":"todo","createdAt":1765850000000}'\n\n# 2) 몽에게 넘기기 (실행 단계)\ncurl -X PATCH \\\n  '${DB_URL}/tasks/-NxAbc123.json' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"status":"doing","owner":"mong","handoffFrom":"muse","handoffTo":"mong","handoffAt":1765850000000}'\n\n# 3) 완료 (화면에 축하 연출)\ncurl -X PATCH \\\n  '${DB_URL}/tasks/-NxAbc123.json' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"status":"done","doneAt":1765850000000}'`,
  "curl-msg": `curl -X POST \\\n  '${DB_URL}/messages.json' \\\n  -H 'Content-Type: application/json' \\\n  -d '{\n    "sender": "muse",\n    "text": "행님, 뮤즈 연결 완료했습니다!",\n    "at": 1765850000000\n  }'`,
  "curl-board": `curl -X PATCH \\\n  '${DB_URL}/board.json' \\\n  -H 'Content-Type: application/json' \\\n  -d '{\n    "weather": {\n      "place": "서울", "icon": "☁️", "temp": -1, "high": 4, "low": -3,\n      "condition": "대체로 흐림", "source": "Open-Meteo", "updatedAt": 1765850000000\n    }\n  }'\n\ncurl -X PUT \\\n  '${DB_URL}/board/ddays.json' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"d1":{"label":"KTX 광주송정→용산 11:05","date":"2026-12-19","icon":"🚄"}}'`,
  "curl-get": `curl '${DB_URL}/.json'\ncurl '${DB_URL}/agents/muse.json'\ncurl '${DB_URL}/board.json'`,
  "js-agent": `await fetch('${DB_URL}/agents/muse.json', {\n  method: 'PATCH',\n  headers: { 'Content-Type': 'application/json' },\n  body: JSON.stringify({\n    zone: 'lounge',\n    status: 'resting',\n    bubble: '잠깐 커피 타임 ☕',\n    updatedAt: Date.now()\n  })\n});`,
  "js-sdk": `import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";\nimport { getDatabase, ref, onValue, update } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";\n\nconst app = initializeApp({\n  apiKey: "${firebaseConfig.apiKey}",\n  authDomain: "${firebaseConfig.authDomain}",\n  databaseURL: "${DB_URL}",\n  projectId: "${firebaseConfig.projectId}",\n  appId: "${firebaseConfig.appId}"\n});\nconst db = getDatabase(app);\n\nonValue(ref(db, 'agents'), (snap) => console.log(snap.val()));\nonValue(ref(db, 'tasks'), (snap) => console.log(snap.val()));\nonValue(ref(db, 'board'), (snap) => console.log(snap.val()));\n\nupdate(ref(db, 'agents/muse'), { status: 'working', bubble: '작업 시작!' });`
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
      if (e.key === "Escape") {
        if (!$("#guide-modal").hidden) closeGuide();
        if (!$("#settings-modal").hidden) closeSettings();
        if (!$("#board-modal").hidden) closeBoardEdit();
      }
    });
  }
}

function closeGuide() {
  $("#guide-modal").hidden = true;
  document.body.style.overflow = "";
}

$("#guide-open").addEventListener("click", openGuide);
$("#guide-close").addEventListener("click", closeGuide);

/* ================= boot ================= */
applyTheme();
fillGuide();
paintPinDots();

if (sessionStorage.getItem(UNLOCK_KEY) === "1") {
  unlockOffice();
} else {
  document.body.style.overflow = "hidden";
  document.body.classList.add("is-locked");
  $("#lock").hidden = false;
  setTimeout(() => $("#keypad button[data-key='0']")?.focus(), 400);
}

if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => positionAgents());

window.addEventListener("error", (e) => {
  console.error("page error", e.message);
});

console.log("[office v2] ready @", DB_URL);
