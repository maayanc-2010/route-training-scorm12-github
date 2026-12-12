/* =========================================================
   Choosing a Daily Training Route- interactive logic
   1. Data (single source of truth for map + quiz)
   2. Shared helpers
   3. Mini-game "small world"
   4. Summary quiz (validation + graded feedback)
   5. Go / no-go checklist, navigation, init
   LMS functions (initLmsConnection, getLearnerName, isLmsConnected,
   isLmsReviewMode, reportQuizAttempt, reportGameInteraction,
   getSaveMessage, getGameSaveMessage) come from scorm.js, and
   initPracticeTools / clearSavedPractice from practice-tools.js,
   both loaded before this file.
   ========================================================= */
"use strict";

/* ---------- 1. Data ---------- */

const ROUTE_NAMES = {
  A: "A- לולאת הפארק",
  B: "B- רחוב הרצל, מרכז העיר",
  C: "C- שכונת הגפן",
};

// Each map element: position on the SVG, the route it belongs to,
// whether it supports today's case, and the explanation shown in feedback.
// The order is fixed: the G1 SCORM letters a-j (scorm.js) follow it.
// x / y are display only; they are spread over the map so the correct
// elements do not form one obvious area.
const MAP_ELEMENTS = [
  { id: "crosswalk1", label: "מעבר חצייה מרומזר", route: "C", x: 250, y: 70, supports: true,
    why: "מתרגל בדיוק את מטרת שלב ב': עצירה בשפה וחצייה ברמזור." },
  { id: "shade", label: "מדרכה מוצלת", route: "C", x: 385, y: 225, supports: true,
    why: "ב-31°C הצל שומר על הכפות של נובה ומאפשר להתרכז בתרגול." },
  { id: "crosswalk2", label: "מעבר עם אי תנועה", route: "C", x: 640, y: 320, supports: true,
    why: "חצייה בשני שלבים עם עצירה באמצע: חזרה נוספת על מטרת האימון בתנועה מתונה." },
  { id: "curb", label: "שפת מדרכה מונמכת", route: "C", x: 520, y: 410, supports: true,
    why: "מאפשרת לתרגל זיהוי שפה ועצירה מדויקת, שזו מטרת האימון." },
  { id: "water", label: "ברזייה", route: "C", x: 120, y: 365, supports: true,
    why: "ביום חם ועם כלבה עייפה, נקודת שתייה ומנוחה בדרך היא שיקול בטיחות." },
  { id: "junction", label: "צומת ראשי עמוס", route: "B", x: 520, y: 137, supports: false,
    why: "יש בו חצייה, אבל התנועה הכבדה מעמיסה יותר מדי על כלבה עייפה בשלב ב'." },
  { id: "construction", label: "עבודות בנייה", route: "B", x: 690, y: 60, supports: false,
    why: "רעש ומכשולים משתנים מסיטים את המיקוד מתרגול העצירות." },
  { id: "market", label: "שוק הומה", route: "B", x: 680, y: 222, supports: false,
    why: "ריחות וצפיפות הם הסחה גבוהה, והמסלול כולו (60 דק') חורג מ-40 הדקות הזמינות." },
  { id: "lawn", label: "מדשאה פתוחה", route: "A", x: 60, y: 430, supports: false,
    why: "נעימה ומוצלת, אבל אין בה שפות מדרכה או מעברים, כך שהיא לא מתרגלת את המטרה." },
  { id: "dogpark", label: "גינת כלבים", route: "A", x: 195, y: 435, supports: false,
    why: "הסחה חזקה לכלבה בשלב ב', בלי ערך לתרגול חצייה." },
];

const SVG_NS = "http://www.w3.org/2000/svg";

// Every learner route starts at the training center drawn on the map
const MAP_START = { x: 120, y: 222, label: "מרכז ההדרכה" };

const QUIZ = {
  q1: {
    correct: "C",
    feedback: {
      A: "הפארק מתאים לחום ולעייפות, אבל אין בו מעברי חצייה ושפות מדרכה, ולכן הוא לא מתרגל את מטרת שלב ב'. המטרה מחייבת לשקול אפשרות אחרת.",
      B: "יש בו מעברים מרומזרים, אבל 60 דקות חורגות מ-40 הדקות הזמינות, האספלט חשוף בחום, והעומס גבוה מדי לכלבה עייפה.",
      C: "נכון. 4 מעברים מרומזרים בתנועה מתונה משרתים את המטרה, 35 דקות נכנסות ב-40, והצל והברזייה מתאימים לחום ולעייפות.",
    },
  },
  q2: {
    correct: ["heat", "crossings", "time", "energy"],
    why: {
      heat: "טמפרטורת המדרכה: ב-31°C אספלט חשוף עלול לפגוע בכפות.",
      crossings: "מספר המעברים המרומזרים: זה מה שקובע אם המסלול מתרגל את המטרה.",
      time: "משך מול זמן זמין: מסלול שלא נכנס ב-40 דקות ייקטע באמצע.",
      energy: "רמת האנרגיה: כלבה עייפה צריכה מסלול קצר וממוקד יותר.",
      exam: "שלב א' כבר מאחוריה: את מטרת האימון קובע השלב הנוכחי (שלב ב'), ולא הציון במבחן הקודם.",
      morning: "היציאה היא אחר הצהריים: מה שקובע הוא העומס בשעת היציאה, ולא בבוקר.",
    },
  },
  q3: {
    correct: "time",
    feedback: {
      time: "נכון. 60 דקות חורגות מ-40 הדקות הזמינות, ולכן מסלול B נפסל עוד לפני שבודקים את שאר מאפייניו.",
      crossings: "מעברים מרומזרים דווקא תומכים במטרת האימון, ולכן הם לא סיבה לפסול. הנתון שפוסל הוא משך המסלול.",
      center: "המיקום עצמו לא פוסל: בשלב ג' נתרגל גם במרכז העיר. הנתון שפוסל היום הוא משך המסלול מול הזמן הזמין.",
    },
  },
  q4: {
    min: 35,
    max: 40,
    feedback: {
      correct: "נכון. מסלול C נמשך 35 דקות, וזמן של עד 40 דקות משאיר מרווח קטן למנוחה ולמשוב.",
      short: "מסלול C נמשך 35 דקות. בפחות זמן לא תספיקו להשלים אותו, ותצטרכו לקצר את התרגול באמצע.",
      long: "עמדו לרשותכם 40 דקות בלבד. תכנון ארוך יותר חורג מתנאי היציאה ומחייב לשקול קיצור.",
    },
  },
};

const STATE_LABELS = {
  correct: "✔ תשובה נכונה",
  partial: "◐ תשובה חלקית",
  wrong: "✖ תשובה לא מדויקת",
};

/* ---------- 2. Shared helpers ---------- */

/** Escape text before inserting it into an HTML template. */
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/** Build a feedback box (correct / partial / wrong) with a visible text label. */
function buildFeedbackHtml(state, message, extraListItems = []) {
  const list = extraListItems.length
    ? `<ul>${extraListItems.map((item) => `<li>${item}</li>`).join("")}</ul>`
    : "";
  return `<div class="state-${state}">
            <span class="state-label">${STATE_LABELS[state]}</span>
            <p class="mb-0">${message}</p>${list}
          </div>`;
}

/** Return "correct" / "partial" / "wrong" from hit, miss and false-pick counts. */
function gradeSet(hits, misses, falsePicks) {
  if (hits === 0) return "wrong";
  if (misses === 0 && falsePicks === 0) return "correct";
  return "partial";
}

/** Reveal a panel and move focus to it so screen readers announce it. */
function showPanel(panel, html) {
  panel.innerHTML = html;
  panel.hidden = false;
  panel.focus({ preventScroll: true });
  panel.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/* ---------- 3. Mini-game ---------- */

const selectedElements = new Set();

// Display only: close the drawn route with a last leg back to the training center
let routeReturnsToCenter = false;

// Display only: true after a graded check; the next station click starts a fresh route
let routeWasChecked = false;

// Display only: labels drawn above the marker so neighbouring labels do not overlap
const LABELS_ABOVE_MARKER = new Set(["shade"]);

/** Draw map markers and the matching accessible toggle buttons from MAP_ELEMENTS. */
function renderMapElements() {
  const markerLayer = document.getElementById("mapMarkers");
  const list = document.getElementById("elementList");

  MAP_ELEMENTS.forEach((element, index) => {
    const number = index + 1;

    // SVG marker (pointer shortcut; hidden from assistive tech, mirrored by the button)
    const marker = document.createElementNS(SVG_NS, "g");
    marker.setAttribute("class", "map-marker");
    marker.setAttribute("transform", `translate(${element.x} ${element.y})`);
    marker.dataset.id = element.id;
    // marker-hit: invisible, larger touch area (does not overlap neighbours, min. distance 80)
    const labelY = LABELS_ABOVE_MARKER.has(element.id) ? -30 : 36;
    marker.innerHTML = `<circle class="marker-hit" r="28"></circle>
      <circle class="marker-dot" r="18"></circle>
      <text class="marker-num">${number}</text>
      <text class="marker-label" y="${labelY}">${escapeHtml(element.label)}</text>`;
    markerLayer.appendChild(marker);

    // Accessible toggle button
    const item = document.createElement("li");
    item.innerHTML = `<button type="button" class="element-toggle" aria-pressed="false" data-id="${element.id}">
        <span class="toggle-num" aria-hidden="true">${number}</span>
        <span>${escapeHtml(element.label)}</span>
        <span class="toggle-state" aria-hidden="true"></span>
      </button>`;
    list.appendChild(item);
  });
}

/** A station click from the map or the list: after a check it starts a new route. */
function pickStation(id) {
  if (routeWasChecked) resetGame();
  toggleElement(id);
}

/** Toggle one element and keep the marker and button in sync. */
function toggleElement(id) {
  if (selectedElements.has(id)) {
    selectedElements.delete(id);
  } else {
    selectedElements.add(id);
  }
  syncElementUi(id);
  updateSelectedCount();
  drawUserRoute();
}

function updateSelectedCount() {
  document.getElementById("selectedCount").textContent = selectedElements.size;
}

/** The learner's stops in click order (a Set keeps insertion order). */
function getRouteStops() {
  return [...selectedElements].map((id) => MAP_ELEMENTS.find((element) => element.id === id));
}

/**
 * Draw the learner's own route: from the training center through the chosen
 * stops in click order. Any change clears the colour of the last check.
 */
function drawUserRoute() {
  const stops = getRouteStops();
  const points = [MAP_START, ...stops, ...(routeReturnsToCenter && stops.length ? [MAP_START] : [])];
  const d = stops.length ? points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ") : "";
  document.querySelectorAll("#userRoute path").forEach((path) => path.setAttribute("d", d));
  markUserRoute(null);

  const summary = document.getElementById("routeSummary");
  if (stops.length) {
    // Title on its own line, the stops below it
    const title = document.createElement("strong");
    title.className = "route-summary-title";
    title.textContent = "המסלול שלכם:";
    const route = document.createElement("span");
    route.className = "route-summary-stops";
    route.textContent = points.map((p) => p.label).join(" ← ");
    summary.replaceChildren(title, route);
  } else {
    summary.textContent = `עוד לא נבחרו עצירות. המסלול יתחיל במרכז ההדרכה${routeReturnsToCenter ? " ויחזור אליו בסוף" : ""}.`;
  }
}

/** Turn the last leg back to the training center on or off (map click or button). */
function setReturnToCenter(isOn) {
  routeReturnsToCenter = isOn;
  const button = document.getElementById("returnToCenter");
  button.setAttribute("aria-pressed", String(isOn));
  button.querySelector(".toggle-state").textContent = isOn ? "✓" : "";
  document.getElementById("mapStart").classList.toggle("is-selected", isOn);
  drawUserRoute();
}

/** Colour (and line style) the learner's route by the check result; null clears it. */
function markUserRoute(state) {
  const route = document.getElementById("userRoute");
  ["correct", "partial", "wrong"].forEach((name) => route.classList.toggle(`is-${name}`, name === state));
}

function syncElementUi(id) {
  const isSelected = selectedElements.has(id);
  const marker = document.querySelector(`.map-marker[data-id="${id}"]`);
  const button = document.querySelector(`.element-toggle[data-id="${id}"]`);
  marker.classList.toggle("is-selected", isSelected);
  button.setAttribute("aria-pressed", String(isSelected));
  button.querySelector(".toggle-state").textContent = isSelected ? "✓" : "";
}

/** The suggested route (A / B / C) that most selected elements belong to (no drawing). */
function closestRoute(selection) {
  const counts = { A: 0, B: 0, C: 0 };
  selection.forEach((element) => { counts[element.route] += 1; });
  return Object.keys(counts).reduce((a, b) => (counts[b] > counts[a] ? b : a));
}

/** Display only: the explanations split into three labelled groups (empty groups are skipped). */
function buildGameGroupsHtml(supportingPicks, opposingPicks, missed) {
  const groups = [
    { kind: "supports", icon: "✔", title: "תומך", hint: "בחרתם, ומתאים לאימון", elements: supportingPicks },
    { kind: "consider", icon: "⚠", title: "מחייב לשקול", hint: "בחרתם, אבל לא מתאים היום", elements: opposingPicks },
    { kind: "missed", icon: "✚", title: "פספסתם", hint: "לא בחרתם, אבל היה תומך", elements: missed },
  ].filter((group) => group.elements.length);

  const sections = groups.map((group) => `<section class="game-group game-group-${group.kind}">
      <h4 class="game-group-title"><span aria-hidden="true">${group.icon}</span> ${group.title}
        <span class="game-group-count">(${group.elements.length})</span></h4>
      <p class="game-group-hint">${group.hint}</p>
      <ul class="game-group-list">${group.elements.map((e) => `<li><strong>${escapeHtml(e.label)}</strong><span>${e.why}</span></li>`).join("")}</ul>
    </section>`).join("");
  return `<div class="game-groups">${sections}</div>`;
}

/** Grade the current selection and show explanatory feedback. */
function evaluateSelection() {
  const panel = document.getElementById("gameFeedback");

  if (selectedElements.size === 0) {
    markUserRoute(null);
    showPanel(panel, `<div class="state-wrong"><span class="state-label">⚠ לא נבחרו אלמנטים</span>
      <p class="mb-0">בחרו לפחות אלמנט אחד במפה או ברשימה, ואז לחצו שוב על "בדיקת המסלול".</p></div>`);
    return;
  }

  const selection = MAP_ELEMENTS.filter((element) => selectedElements.has(element.id));
  const supportingPicks = selection.filter((element) => element.supports);
  const opposingPicks = selection.filter((element) => !element.supports);
  const missed = MAP_ELEMENTS.filter((element) => element.supports && !selectedElements.has(element.id));
  const state = gradeSet(supportingPicks.length, missed.length, opposingPicks.length);
  const matchedRoute = closestRoute(selection);
  markUserRoute(state);
  routeWasChecked = true;

  const summaries = {
    correct: "בחרתם בדיוק את האלמנטים שמשרתים את האימון של נובה, וכולם יושבים על מסלול C.",
    partial: "בחרתם חלק מהאלמנטים הנכונים. עברו על ההסברים כדי לראות מה עוד תומך במטרה ומה מחייב לשקול אפשרות אחרת.",
    wrong: "האלמנטים שבחרתם לא משרתים את מטרת האימון בתנאי היום. קראו את ההסברים ונסו שוב.",
  };

  showPanel(panel, `<h3>תוצאת המסלול</h3>
    ${buildFeedbackHtml(state, `${summaries[state]} הבחירה שלכם קרובה ביותר למסלול <strong>${ROUTE_NAMES[matchedRoute]}</strong>. הקו שבניתם במפה נצבע לפי התוצאה.`)}
    ${buildGameGroupsHtml(supportingPicks, opposingPicks, missed)}`);

  // Kept for the printable summary (practice-tools.js)
  lastGameReport = { ids: selection.map((element) => element.id), state };

  // LMS report (scorm.js): G1_map_elements, not graded; the learner is told only if saving failed
  const gameOutcome = reportGameInteraction(selection.map((element) => MAP_ELEMENTS.indexOf(element)), state);
  const gameNote = getGameSaveMessage(gameOutcome);
  if (gameNote) panel.insertAdjacentHTML("beforeend", buildSaveNoteHtml({ text: gameNote, isError: true }));
}

function resetGame() {
  routeWasChecked = false;
  selectedElements.clear();
  MAP_ELEMENTS.forEach((element) => syncElementUi(element.id));
  updateSelectedCount();
  setReturnToCenter(false);   // also redraws the (now empty) route
  const panel = document.getElementById("gameFeedback");
  panel.hidden = true;
  panel.innerHTML = "";
  lastGameReport = null;
  clearSavedPractice("game");   // practice-tools.js (outside the LMS only)
}

function initGame() {
  renderMapElements();
  drawUserRoute();

  // Event delegation: one listener for all buttons, one for all markers
  document.getElementById("elementList").addEventListener("click", (event) => {
    const button = event.target.closest(".element-toggle");
    if (button) pickStation(button.dataset.id);
  });

  document.getElementById("mapMarkers").addEventListener("click", (event) => {
    const marker = event.target.closest(".map-marker");
    if (marker) pickStation(marker.dataset.id);
  });

  // Show which map marker belongs to the focused/hovered button
  ["focusin", "focusout", "mouseover", "mouseout"].forEach((type) => {
    document.getElementById("elementList").addEventListener(type, (event) => {
      const button = event.target.closest(".element-toggle");
      if (!button) return;
      const isActive = type === "focusin" || type === "mouseover";
      document.querySelector(`.map-marker[data-id="${button.dataset.id}"]`).classList.toggle("is-focused", isActive);
    });
  });

  // Training center: on the map and as a button; both toggle the return leg
  const toggleReturn = () => setReturnToCenter(!routeReturnsToCenter);
  document.getElementById("mapStart").addEventListener("click", toggleReturn);
  document.getElementById("returnToCenter").addEventListener("click", toggleReturn);
  document.getElementById("returnToCenter").addEventListener("focusin", () => document.getElementById("mapStart").classList.add("is-focused"));
  document.getElementById("returnToCenter").addEventListener("focusout", () => document.getElementById("mapStart").classList.remove("is-focused"));

  document.getElementById("checkRouteBtn").addEventListener("click", evaluateSelection);
  document.getElementById("resetGameBtn").addEventListener("click", resetGame);
}

/* ---------- 4. Summary quiz ---------- */

const quizForm = document.getElementById("routeQuiz");

// Last graded check / game check, used only by the printable summary (practice-tools.js)
let lastQuizReport = null;
let lastGameReport = null;

// Field configuration: how to read, validate and focus each question
const QUIZ_FIELDS = [
  {
    key: "trainerName",
    label: "שם המאמן/ת",
    focusTarget: () => document.getElementById("trainerName"),
    control: () => document.getElementById("trainerName"),
    validate: () => {
      // Inside the LMS the name comes from cmi.core.student_name and the field is hidden
      if (isNameFieldHidden()) return "";
      const value = document.getElementById("trainerName").value.trim();
      if (!value) return "יש למלא שם.";
      if (!/^[\p{L}\s'"\-]{2,40}$/u.test(value)) return "השם צריך לכלול 2-40 אותיות (ללא ספרות או סימנים).";
      return "";
    },
  },
  {
    key: "q1",
    label: "שאלה 1- בחירת מסלול",
    focusTarget: () => quizForm.querySelector('input[name="q1"]'),
    validate: () => (quizForm.querySelector('input[name="q1"]:checked') ? "" : "יש לבחור מסלול אחד."),
  },
  {
    key: "q2",
    label: "שאלה 2- שיקולים לפני יציאה",
    focusTarget: () => quizForm.querySelector('input[name="q2"]'),
    validate: () => (quizForm.querySelector('input[name="q2"]:checked') ? "" : "יש לסמן לפחות שיקול אחד."),
  },
  {
    key: "q3",
    label: "שאלה 3- הנתון שפוסל את מסלול B",
    focusTarget: () => document.getElementById("q3-select"),
    control: () => document.getElementById("q3-select"),
    validate: () => (document.getElementById("q3-select").value ? "" : "יש לבחור נתון מהרשימה."),
  },
  {
    key: "q4",
    label: "שאלה 4- זמן מתוכנן",
    focusTarget: () => document.getElementById("q4-minutes"),
    control: () => document.getElementById("q4-minutes"),
    validate: () => {
      const raw = document.getElementById("q4-minutes").value.trim();
      if (!raw) return "יש להזין מספר דקות.";
      // Digits only: the number field also accepts forms like "1e2" (= 100) or "+38"
      if (!/^-?\d+(\.\d+)?$/.test(raw)) return "יש להזין מספר בספרות בלבד.";
      const minutes = Number(raw);
      if (!Number.isInteger(minutes)) return "יש להזין מספר שלם, ללא שברים.";
      if (minutes < 1 || minutes > 120) return "המספר צריך להיות בין 1 ל-120.";
      return "";
    },
  },
];

function isNameFieldHidden() {
  return document.getElementById("trainerNameBlock").hidden;
}

/** Show or clear an error message for one field. */
function setFieldState(field, message) {
  const errorEl = document.getElementById(`${field.key}-error`);
  errorEl.textContent = message;
  const control = field.control ? field.control() : null;
  if (control) {
    control.classList.toggle("has-error", Boolean(message));
    control.setAttribute("aria-invalid", String(Boolean(message)));
  }
}

/** Validate all fields once; return [{ field, message }] for the failing ones. */
function validateQuiz() {
  return QUIZ_FIELDS
    .map((field) => {
      const message = field.validate();
      setFieldState(field, message);
      return { field, message };
    })
    .filter(({ message }) => Boolean(message));
}

function renderErrorSummary(invalidFields) {
  const summary = document.getElementById("errorSummary");
  if (!invalidFields.length) {
    summary.hidden = true;
    summary.innerHTML = "";
    return;
  }
  const links = invalidFields
    .map(({ field, message }) => `<li><a href="#${field.focusTarget().id}">${field.label}: ${escapeHtml(message)}</a></li>`)
    .join("");
  summary.innerHTML = `<h3>יש ${invalidFields.length} שדות שצריך להשלים או לתקן</h3><ul>${links}</ul>`;
  summary.hidden = false;
  summary.focus();
}

/* Graders: each returns { state, html } */

/** Shared grader for questions with one correct answer (radio group, select). */
function gradeExactAnswer(question, answer) {
  const state = answer === question.correct ? "correct" : "wrong";
  return { state, html: buildFeedbackHtml(state, question.feedback[answer]) };
}

function gradeSingleChoice() {
  return gradeExactAnswer(QUIZ.q1, quizForm.querySelector('input[name="q1"]:checked').value);
}

function gradeMultiChoice() {
  const picked = [...quizForm.querySelectorAll('input[name="q2"]:checked')].map((input) => input.value);
  const hits = picked.filter((value) => QUIZ.q2.correct.includes(value));
  const falsePicks = picked.filter((value) => !QUIZ.q2.correct.includes(value));
  const misses = QUIZ.q2.correct.filter((value) => !picked.includes(value));
  const state = gradeSet(hits.length, misses.length, falsePicks.length);

  const messages = {
    correct: "זיהיתם את כל ארבעת השיקולים הרלוונטיים, בלי שיקולים שלא קשורים להתאמת המסלול.",
    partial: `זיהיתם ${hits.length} מתוך ${QUIZ.q2.correct.length} שיקולים רלוונטיים.`,
    wrong: "השיקולים שבחרתם לא משפיעים על התאמת המסלול לכלבה.",
  };
  const items = [
    ...falsePicks.map((value) => `<strong>לא רלוונטי:</strong> ${QUIZ.q2.why[value]}`),
    ...misses.map((value) => `<strong>חסר:</strong> ${QUIZ.q2.why[value]}`),
  ];
  return { state, html: buildFeedbackHtml(state, messages[state], items) };
}

function gradeSelect() {
  return gradeExactAnswer(QUIZ.q3, document.getElementById("q3-select").value);
}

function gradeNumber() {
  const minutes = Number(document.getElementById("q4-minutes").value);
  const { min, max, feedback } = QUIZ.q4;
  if (minutes >= min && minutes <= max) return { state: "correct", html: buildFeedbackHtml("correct", feedback.correct) };
  return { state: "wrong", html: buildFeedbackHtml("wrong", minutes < min ? feedback.short : feedback.long) };
}

const GRADERS = { q1: gradeSingleChoice, q2: gradeMultiChoice, q3: gradeSelect, q4: gradeNumber };

/** Raw answers for the LMS report (scorm.js maps them to SCORM letters). */
/** Raw field values as typed (also saved by practice-tools.js); q4 stays a string. */
function readQuizFields() {
  return {
    q1: quizForm.querySelector('input[name="q1"]:checked')?.value || "",
    q2: [...quizForm.querySelectorAll('input[name="q2"]:checked')].map((input) => input.value),
    q3: document.getElementById("q3-select").value,
    q4: document.getElementById("q4-minutes").value,
  };
}

/** Answers for grading (called only after validation passed). */
function collectQuizAnswers() {
  const fields = readQuizFields();
  return { ...fields, q4: Number(fields.q4) };
}
const SCORE_VALUE = { correct: 1, partial: 0.5, wrong: 0 };

function clearQuestionFeedback() {
  Object.keys(GRADERS).forEach((key) => { document.getElementById(`${key}-feedback`).innerHTML = ""; });
}

function handleQuizSubmit(event) {
  event.preventDefault();
  clearQuestionFeedback();
  document.getElementById("quizResult").hidden = true;

  const invalidFields = validateQuiz();
  renderErrorSummary(invalidFields);
  if (invalidFields.length) return;

  // Grade every question and render its feedback
  let score = 0;
  const results = {};
  Object.entries(GRADERS).forEach(([key, grade]) => {
    const result = grade();
    results[key] = result;
    document.getElementById(`${key}-feedback`).innerHTML = result.html;
    score += SCORE_VALUE[result.state];
  });

  const total = Object.keys(GRADERS).length;

  // LMS report (scorm.js): interactions, score, status; the button is locked while writing
  const submitButton = quizForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  let lmsResult;
  try {
    lmsResult = reportQuizAttempt(collectQuizAnswers(), results, score, total);
  } finally {
    submitButton.disabled = false;
  }
  const name = escapeHtml(getLearnerName() || document.getElementById("trainerName").value.trim());
  const closing = score === total
    ? "מעולה! אתם מוכנים להסביר את בחירת המסלול לפני היציאה."
    : "עברו על המשוב שמתחת לכל שאלה, תקנו ושלחו שוב.";

  // Kept for the printable summary (practice-tools.js)
  lastQuizReport = { answers: collectQuizAnswers(), results, score, total, lmsResult, checkedAt: new Date() };

  showPanel(document.getElementById("quizResult"), `
    <h3>${name}, הנה התוצאה שלך</h3>
    ${buildPawScoreHtml(results, score, total)}
    <p>${closing}</p>${buildSaveNoteHtml(getSaveMessage(lmsResult))}
    <button type="button" class="btn btn-outline-primary mt-3" data-action="print-summary" aria-describedby="printSummaryHint">הורדת סיכום (PDF)</button>
    <p class="small-note mt-2 mb-0" id="printSummaryHint">נפתח חלון הדפסה- בחרו "שמירה כ-PDF" כדי לשמור או לשתף את הסיכום.</p>`);
}

/* Result as dog paws: one paw per point- full = correct, half = partial (Q2), empty = wrong.
   Display only: the 0-100 score sent to the LMS (cmi.core.score.raw) is computed in scorm.js. */
const PAW_SHAPE = `<svg class="paw-icon" viewBox="0 0 64 64" focusable="false" aria-hidden="true">
    <ellipse cx="32" cy="43" rx="15" ry="13"/>
    <ellipse cx="12" cy="27" rx="6.5" ry="8.5" transform="rotate(-20 12 27)"/>
    <ellipse cx="24" cy="14" rx="6.5" ry="8.5" transform="rotate(-8 24 14)"/>
    <ellipse cx="40" cy="14" rx="6.5" ry="8.5" transform="rotate(8 40 14)"/>
    <ellipse cx="52" cy="27" rx="6.5" ry="8.5" transform="rotate(20 52 27)"/>
  </svg>`;

/** Fewest points (in half-point steps) that still reach the passing score. */
function minimumPassingPoints(total) {
  let points = 0;
  while (points < total && calculateScore(points, total) < PASSING_SCORE) points += 0.5;
  return points;
}

function buildPawScoreHtml(results, score, total) {
  const percent = calculateScore(score, total);
  const passed = percent >= PASSING_SCORE;
  // In a row, from the reading start: full paws, then the half paw, then empty ones (e.g. 2.5 = full, full, half, empty)
  const states = Object.keys(GRADERS)
    .map((key) => results[key].state)
    .sort((a, b) => SCORE_VALUE[b] - SCORE_VALUE[a]);
  const paws = states
    .map((state) => `<span class="paw paw-${state}">${PAW_SHAPE}<span class="paw-fill">${PAW_SHAPE}</span></span>`)
    .join("");
  const label = `התוצאה: ${score} מתוך ${total} כפות רגליים (${percent} מתוך 100). ${passed ? "עברתם." : "עוד לא עברתם."}`;
  const verdict = passed
    ? `<p class="result-verdict is-pass"><span aria-hidden="true">✔ </span>עברתם!</p>`
    : `<p class="result-verdict is-fail"><span aria-hidden="true">✖ </span>עוד לא עברתם. כדי לעבור צריך לפחות ${minimumPassingPoints(total)} כפות רגליים מלאות.</p>`;
  const legend = ["כף רגל מלאה- תשובה נכונה", "חצי כף רגל- תשובה חלקית", "כף רגל ריקה- תשובה שגויה"]
    .map((text) => `<span>${text}</span>`)
    .join(`<span class="paw-legend-sep" aria-hidden="true">|</span>`);
  return `<div class="paw-score" role="img" aria-label="${label}">${paws}</div>
    ${verdict}
    <p class="small-note paw-legend">${legend}</p>`;
}

/** Save-status line for the result card / game feedback (text from scorm.js). */
function buildSaveNoteHtml({ text, isError }) {
  if (!text) return "";
  return `<p class="lms-save-note${isError ? " is-error" : ""}">${escapeHtml(text)}</p>`;
}

function resetQuiz() {
  quizForm.reset();
  QUIZ_FIELDS.forEach((field) => setFieldState(field, ""));
  clearQuestionFeedback();
  renderErrorSummary([]);
  document.getElementById("quizResult").hidden = true;
  lastQuizReport = null;
  clearSavedPractice("quiz");   // practice-tools.js (outside the LMS only)
  // Focus the first visible field (the name field is hidden inside the LMS)
  const firstField = isNameFieldHidden()
    ? quizForm.querySelector('input[name="q1"]')
    : document.getElementById("trainerName");
  firstField.focus();
}

function initQuiz() {
  quizForm.addEventListener("submit", handleQuizSubmit);
  document.getElementById("resetQuizBtn").addEventListener("click", resetQuiz);

  // Clear a field's error as soon as the user fixes it
  quizForm.addEventListener("change", (event) => {
    const field = QUIZ_FIELDS.find((f) => f.key === event.target.name);
    if (field && !field.validate()) setFieldState(field, "");
  });

  // Error summary links: focus the field itself, not just scroll to it
  document.getElementById("errorSummary").addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    event.preventDefault();
    document.getElementById(link.getAttribute("href").slice(1)).focus();
  });
}

/* ---------- Go / no-go checklist ---------- */

/** Live count of the "yes" answers; all three checked means the route is cleared. */
function initChecklist() {
  const checklist = document.getElementById("goChecklist");
  const status = document.getElementById("goStatus");
  const boxes = checklist.querySelectorAll('input[type="checkbox"]');

  checklist.addEventListener("change", () => {
    const checked = [...boxes].filter((box) => box.checked).length;
    const allYes = checked === boxes.length;
    status.textContent = allYes
      ? "✔ שלושתן קיבלו \"כן\"- אפשר לצאת לדרך!"
      : `סומנו ${checked} מתוך ${boxes.length}`;
    status.classList.toggle("state-correct", allYes);
  });
}

/* ---------- Step 2 illustrations (accordion) ---------- */

/**
 * Animations never start on their own: the first click on the button plays them
 * (paused → running via .is-playing); later clicks re-insert the SVG to replay.
 * Closing an accordion item resets its figure to "not played yet".
 */
function initEnvAnimations() {
  const accordion = document.getElementById("envAccordion");

  accordion.addEventListener("click", (event) => {
    const button = event.target.closest(".env-replay");
    if (!button) return;
    const figure = button.closest(".env-figure");
    if (figure.classList.contains("is-playing")) {
      const art = figure.querySelector(".env-art");
      art.replaceWith(art.cloneNode(true));
    } else {
      figure.classList.add("is-playing");
      button.querySelector(".env-replay-label").textContent = "הפעלה חוזרת";
      button.querySelector(".env-replay-icon").textContent = "↻";
    }
  });

  // Bootstrap event: an item finished closing (its SVG restarts from frame 0 when shown again)
  accordion.addEventListener("hidden.bs.collapse", (event) => {
    event.target.querySelectorAll(".env-figure.is-playing").forEach((figure) => {
      figure.classList.remove("is-playing");
      figure.querySelector(".env-replay-label").textContent = "הפעלת האנימציה";
      figure.querySelector(".env-replay-icon").textContent = "▶";
    });
  });
}

/* ---------- Navigation ---------- */

/** Collapse the mobile menu after choosing a link. */
function initNavigation() {
  const menu = document.getElementById("mainMenu");
  menu.addEventListener("click", (event) => {
    if (event.target.closest(".nav-link") && menu.classList.contains("show")) {
      bootstrap.Collapse.getOrCreateInstance(menu).hide();
    }
  });
  initStickyHeaderOffset();
  initSectionTracking();
}

/** Keep --header-height equal to the sticky header, so in-page links are not hidden under it. */
function initStickyHeaderOffset() {
  const header = document.getElementById("siteHeader");
  const update = () => document.documentElement.style.setProperty("--header-height", `${header.offsetHeight}px`);
  update();
  new ResizeObserver(update).observe(header);
}

/**
 * Mark the menu link of the section being read (aria-current="location").
 * The current section is the last one whose top has passed the bottom of the sticky header;
 * at the very end of the page the last section wins, even if it is short.
 */
function initSectionTracking() {
  const header = document.getElementById("siteHeader");
  const links = [...document.querySelectorAll("#mainMenu .nav-link")];
  const sections = links.map((link) => document.querySelector(link.getAttribute("href")));
  let frame = 0;

  const update = () => {
    frame = 0;
    const line = header.offsetHeight + 24;
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    let current = -1;
    sections.forEach((section, index) => {
      if (section.getBoundingClientRect().top <= line) current = index;
    });
    if (atBottom) current = sections.length - 1;
    links.forEach((link, index) => {
      if (index === current) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  };

  // One update per frame at most while scrolling
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  update();
}

/* ---------- Init ---------- */
document.addEventListener("DOMContentLoaded", () => {
  initLmsConnection();   // scorm.js- must run first (name field, notices)
  initNavigation();
  initChecklist();
  initEnvAnimations();
  initGame();
  initQuiz();
  initPracticeTools();   // practice-tools.js- after game and quiz exist (restore uses them)
});
