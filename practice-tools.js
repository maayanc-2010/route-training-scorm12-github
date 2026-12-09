/* =========================================================
   Practice tools- client feedback, stage 3 (SCORM_SPEC section 6)
   1. Local save / restore of answers (outside the LMS only)
   2. Printable summary for the training coordinator (PDF via print)
   3. High-contrast "sunlight" view
   4. Route comparison panel (built from the route cards)
   Nothing here talks to the LMS API. Uses script.js / scorm.js globals:
   quizForm, readQuizFields, selectedElements, toggleElement, MAP_ELEMENTS, QUIZ,
   isLmsConnected, isLmsReviewMode, getLearnerName, calculateScore, PASSING_SCORE.
   ========================================================= */
"use strict";

const PRACTICE_STORAGE_KEY = "routeTraining.practice.v1";
const CONTRAST_STORAGE_KEY = "routeTraining.contrast";

const STATE_TEXT = { correct: "נכון", partial: "חלקי", wrong: "שגוי" };

/* ---------- Safe storage (blocked / full storage never breaks the page) ---------- */

function readStorage(key) {
  try { return window.localStorage.getItem(key); } catch (error) { return null; }
}

function writeStorage(key, value) {
  try { window.localStorage.setItem(key, value); return true; } catch (error) { return false; }
}

function removeStorage(key) {
  try { window.localStorage.removeItem(key); } catch (error) { /* storage unavailable */ }
}

/* ---------- 1. Local save / restore (outside the LMS only) ---------- */

/** Inside Moodle (including review/browse (preview)) answers are never kept locally. */
function canKeepPracticeState() {
  return !isLmsConnected();
}

function collectPracticeState() {
  return {
    quiz: { trainerName: document.getElementById("trainerName").value, ...readQuizFields() },
    game: [...selectedElements],
    gameReturn: routeReturnsToCenter,
    checklist: [...document.querySelectorAll('#goChecklist input[type="checkbox"]:checked')].map((box) => box.id),
    savedAt: new Date().toISOString(),
  };
}

function savePracticeState() {
  if (!canKeepPracticeState()) return;
  writeStorage(PRACTICE_STORAGE_KEY, JSON.stringify(collectPracticeState()));
}

/** Saved state, or null inside the LMS / when nothing valid is saved. */
function loadPracticeState() {
  if (!canKeepPracticeState()) return null;
  const raw = readStorage(PRACTICE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const state = JSON.parse(raw);
    return state && typeof state === "object" ? state : null;
  } catch (error) {
    return null;   // corrupted value: ignore it
  }
}

/** Clear one part ("quiz" or "game") of the saved state; called by the reset buttons. */
function clearSavedPractice(part) {
  const state = loadPracticeState();
  if (!state) return;
  if (part === "quiz") state.quiz = {};
  if (part === "game") { state.game = []; state.gameReturn = false; }
  const isEmpty = !Object.values(state.quiz || {}).some((value) => (Array.isArray(value) ? value.length : value))
    && !(state.game || []).length && !(state.checklist || []).length;
  if (isEmpty) removeStorage(PRACTICE_STORAGE_KEY);
  else writeStorage(PRACTICE_STORAGE_KEY, JSON.stringify(state));
}

/** The radio / checkbox of a group with this value, or undefined. */
function findGroupInput(name, value) {
  return [...quizForm.querySelectorAll(`input[name="${name}"]`)].find((item) => item.value === value);
}

/** Check one input of a group by its value; returns true if it exists. */
function checkInputByValue(name, value) {
  const input = findGroupInput(name, value);
  if (input) input.checked = true;
  return Boolean(input);
}

/** Put saved answers back into the page. Never grades automatically. */
function restorePracticeState() {
  const state = loadPracticeState();
  if (!state) return;
  let restored = false;

  const quiz = state.quiz || {};
  if (typeof quiz.trainerName === "string" && quiz.trainerName) {
    document.getElementById("trainerName").value = quiz.trainerName;
    restored = true;
  }
  if (quiz.q1) restored = checkInputByValue("q1", quiz.q1) || restored;
  (Array.isArray(quiz.q2) ? quiz.q2 : []).forEach((value) => { restored = checkInputByValue("q2", value) || restored; });
  const select = document.getElementById("q3-select");
  if (quiz.q3 && [...select.options].some((option) => option.value === quiz.q3)) {
    select.value = quiz.q3;
    restored = true;
  }
  if (typeof quiz.q4 === "string" && quiz.q4) {
    document.getElementById("q4-minutes").value = quiz.q4;
    restored = true;
  }

  // Mini-game: reuse the existing toggle so map, list and counter stay in sync
  (Array.isArray(state.game) ? state.game : []).forEach((id) => {
    if (MAP_ELEMENTS.some((element) => element.id === id) && !selectedElements.has(id)) {
      toggleElement(id);
      restored = true;
    }
  });

  if (state.gameReturn === true) setReturnToCenter(true);

  const checklist = document.getElementById("goChecklist");
  const boxes = (Array.isArray(state.checklist) ? state.checklist : [])
    .map((id) => document.getElementById(id))
    .filter((box) => box && checklist.contains(box) && box.type === "checkbox");
  boxes.forEach((box) => { box.checked = true; });
  if (boxes.length) {
    checklist.dispatchEvent(new Event("change", { bubbles: true }));   // updates the "X of 3 checked" counter
    restored = true;
  }

  if (restored) {
    const status = document.getElementById("practiceStatus");
    status.textContent = "שחזרנו את התשובות שסימנת לפני הרענון.";
    status.hidden = false;
  }
}

function initPracticeStorage() {
  restorePracticeState();
  if (!canKeepPracticeState()) return;
  // Save on every change; game listeners run after script.js toggled the element
  ["input", "change"].forEach((type) => {
    quizForm.addEventListener(type, savePracticeState);
    document.getElementById("goChecklist").addEventListener(type, savePracticeState);
  });
  document.getElementById("elementList").addEventListener("click", savePracticeState);
  document.getElementById("mapMarkers").addEventListener("click", savePracticeState);
  document.getElementById("returnToCenter").addEventListener("click", savePracticeState);
  document.getElementById("mapStart").addEventListener("click", savePracticeState);
}

/* ---------- 2. Printable summary (PDF via the browser's print dialog) ---------- */

/** Visible text of a question title, without the decorative "*". */
function questionTitle(element) {
  const copy = element.cloneNode(true);
  copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
  return copy.textContent.replace(/\s+/g, " ").trim();
}

function radioLabel(name, value) {
  const input = findGroupInput(name, value);
  return input ? document.querySelector(`label[for="${input.id}"]`).textContent.trim() : value;
}

function selectOptionText(value) {
  const option = [...document.getElementById("q3-select").options].find((item) => item.value === value);
  return option ? option.textContent.trim() : value;
}

/** Rows for the summary table: question, chosen answer, result, correct answer. */
function buildSummaryRows(report) {
  const { answers, results } = report;
  return [
    {
      question: questionTitle(document.querySelector("#q1 legend")),
      chosen: radioLabel("q1", answers.q1),
      state: results.q1.state,
      correct: radioLabel("q1", QUIZ.q1.correct),
    },
    {
      question: questionTitle(document.querySelector("#q2 legend")),
      chosen: answers.q2.map((value) => radioLabel("q2", value)).join(" · "),
      state: results.q2.state,
      correct: QUIZ.q2.correct.map((value) => radioLabel("q2", value)).join(" · "),
    },
    {
      question: questionTitle(document.querySelector('label[for="q3-select"]')),
      chosen: selectOptionText(answers.q3),
      state: results.q3.state,
      correct: selectOptionText(QUIZ.q3.correct),
    },
    {
      question: questionTitle(document.querySelector('label[for="q4-minutes"]')),
      chosen: `${answers.q4} דקות`,
      state: results.q4.state,
      correct: `${QUIZ.q4.min}-${QUIZ.q4.max} דקות`,
    },
  ];
}

/** Where the result went: LMS saved / review / practice. */
function describeSaveState(lmsResult) {
  if (!isLmsConnected()) return "מצב תרגול- הציון לא הועבר למערכת הלמידה";
  if (isLmsReviewMode()) return "מצב צפייה- התשובות לא נשמרו במערכת הלמידה";
  switch (lmsResult?.outcome) {
    case "saved": return "נשמר במערכת הלמידה";
    case "kept-best": return `נשמר במערכת הלמידה; הציון השמור הגבוה ביותר: ${lmsResult.bestScore}`;
    case "failed": return "השמירה במערכת הלמידה נכשלה";
    default: return "לא נשמר במערכת הלמידה";
  }
}

/** Small DOM helper: element with text (textContent, never HTML). */
function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function makeTable(caption, headers, rows) {
  const table = makeElement("table", undefined, "summary-table");
  table.appendChild(makeElement("caption", caption));
  const head = table.createTHead().insertRow();
  headers.forEach((header) => {
    const th = makeElement("th", header);
    th.scope = "col";
    head.appendChild(th);
  });
  const body = table.createTBody();
  rows.forEach((cells) => {
    const row = body.insertRow();
    cells.forEach((cell) => row.appendChild(makeElement("td", cell)));
  });
  return table;
}

function learnerDisplayName() {
  return getLearnerName() || document.getElementById("trainerName").value.trim() || "-";
}

/** Fill #printSummary from the last check (texts are read from the page, not duplicated). */
function buildPrintSummary() {
  const report = lastQuizReport;
  const container = document.getElementById("printSummary");
  container.replaceChildren();
  if (!report) return false;

  const percent = calculateScore(report.score, report.total);
  const passed = percent >= PASSING_SCORE;
  const checkedAt = report.checkedAt.toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });

  const header = makeElement("header", undefined, "summary-header");
  const logo = document.createElement("img");
  logo.src = "assets/logo.jpeg";
  logo.alt = "המרכז הישראלי לכלבי נחייה";
  header.append(logo, makeElement("h1", "סיכום תרגול: בוחרים מסלול לאימון יומי"));
  container.appendChild(header);

  const facts = makeElement("dl", undefined, "summary-facts");
  [
    ["שם", learnerDisplayName()],
    ["תאריך ושעת הבדיקה", checkedAt],
    ["ציון", `${report.score} מתוך ${report.total} (${percent} מתוך 100)`],
    ["סטטוס", passed ? `עבר (ציון מעבר ${PASSING_SCORE})` : `לא עבר (ציון מעבר ${PASSING_SCORE})`],
    ["מערכת הלמידה", describeSaveState(report.lmsResult)],
  ].forEach(([term, value]) => {
    const wrapper = document.createElement("div");
    wrapper.append(makeElement("dt", term), makeElement("dd", value));
    facts.appendChild(wrapper);
  });
  container.appendChild(facts);

  container.appendChild(makeTable(
    "תשובות בטופס המסכם",
    ["שאלה", "התשובה שנבחרה", "תוצאה", "התשובה הנכונה"],
    buildSummaryRows(report).map((row) => [row.question, row.chosen, STATE_TEXT[row.state], row.correct]),
  ));

  const game = lastGameReport;
  const gameText = game
    ? `${game.ids.map((id) => MAP_ELEMENTS.find((element) => element.id === id).label).join(" · ")}- ${STATE_TEXT[game.state]}`
    : "לא בוצעה בדיקת מסלול במשחקון.";
  container.appendChild(makeElement("h2", "משחקון המפה"));
  container.appendChild(makeElement("p", gameText));

  container.appendChild(makeTable(
    "שלוש שאלות לפני יציאה (צ'ק-ליסט)",
    ["שאלה", "סומן \"כן\"?"],
    [...document.querySelectorAll("#goChecklist .form-check")].map((item) => [
      item.querySelector("label").textContent.trim(),
      item.querySelector("input").checked ? "כן" : "לא",
    ]),
  ));

  container.appendChild(makeElement("p", "הופק מיחידת הלמידה של המרכז הישראלי לכלבי נחייה.", "summary-footer"));
  return true;
}

/** Open the print dialog with only the summary; the title becomes the PDF file name. */
function printSummary() {
  if (!buildPrintSummary()) return;
  const originalTitle = document.title;
  const date = lastQuizReport.checkedAt.toLocaleDateString("he-IL");
  document.title = `סיכום- בוחרים מסלול- ${learnerDisplayName()}- ${date}`;
  window.addEventListener("afterprint", () => { document.title = originalTitle; }, { once: true });
  window.print();
}

/* ---------- 3. High-contrast "sunlight" view ---------- */

function applyContrast(isOn) {
  document.documentElement.classList.toggle("high-contrast", isOn);
  document.getElementById("contrastToggle").setAttribute("aria-pressed", String(isOn));
}

function initContrastToggle() {
  const saved = readStorage(CONTRAST_STORAGE_KEY);
  const prefersMore = window.matchMedia && window.matchMedia("(prefers-contrast: more)").matches;
  applyContrast(saved ? saved === "on" : prefersMore);

  document.getElementById("contrastToggle").addEventListener("click", () => {
    const isOn = !document.documentElement.classList.contains("high-contrast");
    applyContrast(isOn);
    writeStorage(CONTRAST_STORAGE_KEY, isOn ? "on" : "off");   // display preference only
  });
}

/* ---------- 4. Route comparison panel ---------- */

/** Build the comparison table once from the three route cards (single source of truth). */
function renderRouteComparison() {
  const cards = [...document.querySelectorAll("#case .route-card")];
  const facts = [...cards[0].querySelectorAll(".route-data dt")].map((dt) => dt.textContent.trim());
  const headers = ["מאפיין", ...cards.map((card) =>
    `${card.querySelector(".route-letter").textContent.trim()}- ${card.querySelector(".card-title").textContent.trim()}`)];
  const rows = facts.map((fact, index) => [fact, ...cards.map((card) =>
    card.querySelectorAll(".route-data dd")[index].textContent.trim())]);

  const table = makeTable("שלושת המסלולים לפי המאפיינים שבכרטיסים", headers, rows);
  table.classList.add("table", "table-bordered", "compare-table");
  table.querySelectorAll("tbody tr").forEach((row) => {
    const first = row.cells[0];
    const th = makeElement("th", first.textContent);
    th.scope = "row";
    row.replaceChild(th, first);
  });

  // Today's case: one fact per line (easier to read than one long sentence)
  const caseList = makeElement("ul", undefined, "compare-case-facts");
  document.querySelectorAll("#case .case-fact").forEach((item) => {
    const line = document.createElement("li");
    line.append(makeElement("strong", `${item.querySelector("dt").textContent.trim()}: `), item.querySelector("dd").textContent.trim());
    caseList.appendChild(line);
  });
  const target = document.getElementById("routeCompareTable");
  target.replaceChildren(caseList, table);
}

/* ---------- Init (called from script.js after the game and quiz are ready) ---------- */

function initPracticeTools() {
  initContrastToggle();
  renderRouteComparison();
  initPracticeStorage();
  document.getElementById("quizResult").addEventListener("click", (event) => {
    if (event.target.closest('[data-action="print-summary"]')) printSummary();
  });
}
