/* =========================================================
   LMS connection (SCORM 1.2)
   Milestone 1: open the session, learner name, launch mode, notices.
   Milestone 2: report each quiz question and the mini-game as
                cmi.interactions (see SCORM_SPEC section 4).
   Milestone 3: score, lesson status, save messages and exit
                (session_time + quit, see SCORM_SPEC sections 5 and 7).
   Uses the pipwerks wrapper (SCORM_API_wrapper.js, unmodified).
   Every API call is guarded so the site works without an LMS.
   ========================================================= */
"use strict";

// Launch modes in which nothing may be sent to the LMS
const NO_SEND_MODES = ["review", "browse"];   // SCORM 1.2 lesson_mode values with no tracking (Moodle preview = "browse")

const LMS_NOTICES = {
  standalone: "מצב תרגול: היחידה פתוחה מחוץ למערכת הלמידה, והציון לא מועבר אליה. התשובות נשמרות רק בדפדפן הזה, כדי שלא יימחקו ברענון.",
  quizPractice: "מצב תרגול- הציון לא מועבר למערכת הלמידה.",
  review: "מצב צפייה: אפשר לתרגל, אבל התשובות לא יישמרו.",
};

/* Interaction mapping (SCORM_SPEC section 4 + letter key in section 9).
   No fixed indexes: every row is appended at cmi.interactions._count,
   so earlier attempts are never overwritten (lecturer's instruction). */
const QUIZ_INTERACTIONS = [
  { key: "q1", id: "Q1_route_choice", type: "choice", weighting: 1, pattern: "c",
    letters: { A: "a", B: "b", C: "c" } },
  { key: "q2", id: "Q2_departure_factors", type: "choice", weighting: 1, pattern: "a,c,d,f",
    letters: { heat: "a", exam: "b", crossings: "c", time: "d", morning: "e", energy: "f" } },
  { key: "q3", id: "Q3_route_b_disqualifier", type: "choice", weighting: 1, pattern: "b",
    letters: { crossings: "a", time: "b", center: "c" } },
  // Correct answer is a range (35-40); SCORM 1.2 numeric patterns are single values, so no pattern
  { key: "q4", id: "Q4_planned_minutes", type: "numeric", weighting: 1, pattern: null },
];

const GAME_INTERACTION = {
  id: "G1_map_elements", type: "choice", weighting: 0, pattern: "a,b,c,d,e",
  letters: "abcdefghij",   // MAP_ELEMENTS order in script.js
};

// Score and status rules (SCORM_SPEC section 5)
const SCORE_MIN = 0;
const SCORE_MAX = 100;
const PASSING_SCORE = 75;

// Result-card lines (SCORM_SPEC sections 5 and 6)
const SAVE_MESSAGES = {
  saved: "הציון נשמר במערכת הקורס.",
  keptBest: (best) => `הציון הגבוה שלך (${best}) כבר שמור, והבדיקה הזו לא שינתה אותו.`,
  failed: "לא הצלחנו לשמור את הציון במערכת הקורס. נסו לבדוק שוב.",
  notSaved: "מצב תרגול- הציון לא הועבר למערכת הלמידה.",
  reviewNotSaved: "מצב צפייה- התשובות והציון לא נשמרים במערכת הלמידה.",
  gameFailed: "לא הצלחנו לשמור את תוצאת המשחקון במערכת הקורס.",
};

// Session state filled by initLmsConnection() and updated after each save
const lmsState = {
  isConnected: false,
  isTerminated: false,       // true after quit(): no API calls from then on
  lessonMode: "",
  learnerName: "",
  lessonStatus: "",          // cmi.core.lesson_status as last read/written
  bestScore: null,           // highest saved score (0-100), null = none yet
  sessionStart: Date.now(),  // for cmi.core.session_time
  interactionCount: 0,       // local fallback for cmi.interactions._count
  lastQuizSignature: "",     // answers of the last quiz check that was sent
  lastQuizResult: null,      // its result, reused when the same answers are checked again
  checkCount: 0,             // quiz checks sent in this attempt (ids get _checkN)
  playCount: 0,              // mini-game checks sent in this attempt (ids get _playN)
  failedQuizSend: null,      // { signature, checkNumber, startIndex } of a failed quiz send, for its retry
};

/**
 * Check LMSGetLastError after an API call and log a failure.
 * The wrapper's own debug output is off, so this is the only trace of a bad call
 * (e.g. a field that does not exist in SCORM 1.2 returns "" with error 401).
 * Returns true when the last call succeeded.
 */
function checkLmsError(action, field) {
  try {
    const code = pipwerks.SCORM.debug.getCode();
    if (!code) return true;
    const description = pipwerks.SCORM.debug.getInfo(code);
    console.warn(`SCORM ${action} failed: ${field}- error ${code}: ${description}`);
  } catch (error) {
    console.warn(`SCORM ${action} failed: ${field}- error code unavailable`, error);
  }
  return false;
}

/** Read one CMI field; returns "" when there is no connection or on failure. */
function readLmsValue(field) {
  if (!lmsState.isConnected || lmsState.isTerminated) return "";
  try {
    const value = pipwerks.SCORM.get(field);
    if (!checkLmsError("get", field)) return "";
    return typeof value === "string" ? value : "";
  } catch (error) {
    console.warn(`SCORM get failed: ${field}`, error);
    return "";
  }
}

/** Write one CMI field; returns true on success. */
function writeLmsValue(field, value) {
  try {
    pipwerks.SCORM.set(field, String(value));
    return checkLmsError("set", field);
  } catch (error) {
    console.warn(`SCORM set failed: ${field}`, error);
    return false;
  }
}

/** LMSCommit; returns true on success. */
function commitLms() {
  try {
    pipwerks.SCORM.save();
    return checkLmsError("commit", "LMSCommit");
  } catch (error) {
    console.warn("SCORM commit failed", error);
    return false;
  }
}

/** Sending is allowed only inside the LMS, before quit, and not in review/browse (preview) mode. */
function canSendToLms() {
  return lmsState.isConnected && !lmsState.isTerminated && !isLmsReviewMode();
}

/** Parse a numeric CMI value; returns null when empty or invalid. */
function parseLmsNumber(raw) {
  if (raw === "") return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
}

/* ---------- Interactions (milestone 2) ---------- */

/** Local time of day as HH:MM:SS (SCORM 1.2 CMITime, used by cmi.interactions.n.time). */
function currentLmsTime() {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/** Map form values to letters, sorted in form order (e.g. ["time","heat"] → "a,d"). */
function toLetters(values, letters) {
  return values.map((value) => letters[value]).filter(Boolean).sort().join(",");
}

/** SCORM 1.2 has no "partial": anything not fully correct is reported as wrong. */
function toLmsResult(state) {
  return state === "correct" ? "correct" : "wrong";
}

/**
 * Next free interaction index = cmi.interactions._count, read from the LMS before
 * every send. Falls back to the local counter if the read fails; never goes below
 * it, so a row written in this session cannot be overwritten.
 */
function nextInteractionIndex() {
  const lmsCount = parseLmsNumber(readLmsValue("cmi.interactions._count"));
  return Math.max(lmsCount ?? 0, lmsState.interactionCount);
}

/**
 * Build interactionsBatch for the quiz from the learner's answers and the
 * existing grader results ({ q1: { state }, ... }), without re-grading.
 */
function buildQuizInteractions(answers, results, checkNumber) {
  const time = currentLmsTime();
  return QUIZ_INTERACTIONS.map((question) => {
    const answer = answers[question.key];
    const response = question.type === "numeric"
      ? String(answer)
      : toLetters([].concat(answer), question.letters);
    return {
      id: `${question.id}_check${checkNumber}`,   // e.g. Q1_route_choice_check2
      type: question.type,
      studentResponse: response,
      pattern: question.pattern,
      result: toLmsResult(results[question.key].state),
      weighting: question.weighting,
      time,
    };
  });
}

/** Write the 7 fields of one interaction row (id first); returns true if all succeeded. */
function writeInteraction(index, item) {
  const prefix = `cmi.interactions.${index}`;
  const fields = [
    ["id", item.id],
    ["type", item.type],
    ["student_response", item.studentResponse],
    ["correct_responses.0.pattern", item.pattern],
    ["result", item.result],
    ["weighting", item.weighting],
    ["time", item.time],
  ].filter(([, value]) => value !== null);

  // Write every field even after a failure, so one bad value does not hide the rest
  const allWritten = fields
    .map(([name, value]) => writeLmsValue(`${prefix}.${name}`, value))
    .every(Boolean);
  lmsState.interactionCount = Math.max(lmsState.interactionCount, index + 1);
  return allWritten;
}

/**
 * Write rows from index `start` (default: the next free index; no commit).
 * A retry passes the index of its own failed rows. Returns true if every field was written.
 */
function appendInteractions(batch, start = nextInteractionIndex()) {
  return batch.map((item, offset) => writeInteraction(start + offset, item)).every(Boolean);
}

/* ---------- Score, status and exit (milestone 3) ---------- */

/** Score 0-100, same as on screen: points / questions × 100, rounded. */
function calculateScore(points, total) {
  return Math.round((points / total) * SCORE_MAX);
}

/** passed / failed by the passing score; an existing "passed" is never downgraded. */
function decideLessonStatus(score) {
  if (lmsState.lessonStatus === "passed") return "passed";
  return score >= PASSING_SCORE ? "passed" : "failed";
}

/**
 * Write score (raw/min/max), then lesson status- the status only after the score
 * was written, so the LMS never shows passed/failed without its score.
 * Returns true if all were written.
 */
function writeScoreAndStatus(score) {
  const status = decideLessonStatus(score);
  const scoreWritten = [
    writeLmsValue("cmi.core.score.raw", score),
    writeLmsValue("cmi.core.score.min", SCORE_MIN),
    writeLmsValue("cmi.core.score.max", SCORE_MAX),
  ].every(Boolean);
  const written = scoreWritten && writeLmsValue("cmi.core.lesson_status", status);
  if (written) {
    lmsState.bestScore = score;
    lmsState.lessonStatus = status;
  }
  return written;
}

/**
 * Report a validated quiz check (SCORM_SPEC sections 4-5):
 * Q1-Q4 are always appended as new rows; score and status are written only when
 * the score is equal to or higher than the saved one; then one commit.
 * The same answers as the last check sent are not sent again (double click).
 * A failed send keeps its check number and row index: retrying it with the same
 * answers rewrites those rows instead of adding a copy with the same _checkN.
 * Returns { outcome, score, bestScore }, outcome = "saved" | "kept-best" | "failed" | "not-sent".
 */
function reportQuizAttempt(answers, results, points, total) {
  const score = calculateScore(points, total);
  if (!canSendToLms()) return { outcome: "not-sent", score, bestScore: lmsState.bestScore };

  // The signature ignores the check number, so identical answers are detected
  const signature = buildQuizInteractions(answers, results, 0).map((item) => item.studentResponse).join("|");
  if (signature === lmsState.lastQuizSignature && lmsState.lastQuizResult) return lmsState.lastQuizResult;

  const failed = lmsState.failedQuizSend;
  const isRetry = Boolean(failed) && failed.signature === signature;
  const checkNumber = isRetry ? failed.checkNumber : lmsState.checkCount + 1;
  const start = isRetry ? failed.startIndex : nextInteractionIndex();
  const batch = buildQuizInteractions(answers, results, checkNumber);

  const isBest = lmsState.bestScore === null || score >= lmsState.bestScore;
  let ok = appendInteractions(batch, start);
  if (isBest) ok = writeScoreAndStatus(score) && ok;
  ok = writeCheckCounters(Math.max(checkNumber, lmsState.checkCount), lmsState.playCount) && ok;
  ok = commitLms() && ok;
  // The number is used even when the send failed (its rows may already be in the report)
  lmsState.checkCount = Math.max(checkNumber, lmsState.checkCount);
  lmsState.failedQuizSend = ok ? null : { signature, checkNumber, startIndex: start };

  const result = {
    outcome: !ok ? "failed" : isBest ? "saved" : "kept-best",
    score,
    bestScore: lmsState.bestScore,
  };
  if (ok) {   // a failed send may be retried with the same answers
    lmsState.lastQuizSignature = signature;
    lmsState.lastQuizResult = result;
  }
  return result;
}

/** The line shown in the result card for a reportQuizAttempt() result. */
function getSaveMessage(result) {
  switch (result.outcome) {
    case "saved": return { text: SAVE_MESSAGES.saved, isError: false };
    case "kept-best": return { text: SAVE_MESSAGES.keptBest(result.bestScore), isError: false };
    case "failed": return { text: SAVE_MESSAGES.failed, isError: true };
    default: return { text: lmsState.isConnected ? SAVE_MESSAGES.reviewNotSaved : SAVE_MESSAGES.notSaved, isError: false };
  }
}

/** Line for the mini-game feedback; only a failed save is reported to the learner. */
function getGameSaveMessage(outcome) {
  return outcome === "failed" ? SAVE_MESSAGES.gameFailed : "";
}

/** Milliseconds → SCORM 1.2 CMITimespan HH:MM:SS (hours 2-4 digits). */
function formatSessionTime(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.min(9999, Math.floor(totalSeconds / 3600));
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

/**
 * Close the session once: session_time, then quit(). The wrapper itself sets
 * cmi.core.exit (suspend / logout) and commits inside quit(), so we do neither.
 * In review/browse (preview) nothing is written: exit handling is switched off, only LMSFinish.
 * After this no API call is made (canSendToLms / readLmsValue check isTerminated).
 */
function terminateLmsSession() {
  if (!lmsState.isConnected || lmsState.isTerminated) return;
  lmsState.isTerminated = true;
  try {
    if (isLmsReviewMode()) {
      pipwerks.SCORM.handleExitMode = false;
    } else {
      writeLmsValue("cmi.core.session_time", formatSessionTime(Date.now() - lmsState.sessionStart));
    }
    if (!pipwerks.SCORM.quit()) console.warn("SCORM quit failed: LMSFinish");
  } catch (error) {
    console.warn("SCORM quit failed", error);
  }
}

/** Report a mini-game check (selectedIndexes = positions in MAP_ELEMENTS) as a new row. */
function reportGameInteraction(selectedIndexes, state) {
  if (!canSendToLms() || !selectedIndexes.length) return "not-sent";

  const playNumber = lmsState.playCount + 1;
  const item = {
    id: `${GAME_INTERACTION.id}_play${playNumber}`,   // e.g. G1_map_elements_play2
    type: GAME_INTERACTION.type,
    studentResponse: selectedIndexes.map((i) => GAME_INTERACTION.letters[i]).sort().join(","),
    pattern: GAME_INTERACTION.pattern,
    result: toLmsResult(state),
    weighting: GAME_INTERACTION.weighting,
    time: currentLmsTime(),
  };

  const ok = appendInteractions([item])
    && writeCheckCounters(lmsState.checkCount, playNumber)
    && commitLms();
  // The number is used even when the send failed: its row may already be in the report,
  // and the next play must not get the same _playN
  lmsState.playCount = playNumber;
  return ok ? "saved" : "failed";
}

/* ---------- Check counters in cmi.suspend_data ---------- */

/** "checks=2;plays=1" → { checks: 2, plays: 1 }; empty or invalid → zeros. */
function parseCheckCounters(raw) {
  const read = (name) => {
    const match = new RegExp(`(?:^|;)${name}=(\\d+)(?:;|$)`).exec(raw || "");
    return match ? Number(match[1]) : 0;
  };
  return { checks: read("checks"), plays: read("plays") };
}

/** Store both counters (no answers) so numbering continues when the attempt is resumed. */
function writeCheckCounters(checks, plays) {
  return writeLmsValue("cmi.suspend_data", `checks=${checks};plays=${plays}`);
}

/** Convert the LMS format "Last, First" to "First Last"; tidy extra spaces. */
function formatLearnerName(raw) {
  const clean = (text) => text.replace(/\s+/g, " ").trim();
  const name = clean(raw || "");
  const commaIndex = name.indexOf(",");
  if (commaIndex === -1) return name;
  const last = clean(name.slice(0, commaIndex));
  const first = clean(name.slice(commaIndex + 1));
  return clean(`${first} ${last}`);
}

/** Open the LMS session (SCORM 1.2 only). Never throws. */
function connectToLms() {
  if (!window.pipwerks || !pipwerks.SCORM) return false;
  pipwerks.debug.isActive = false;   // keep the console clean outside the LMS
  pipwerks.SCORM.version = "1.2";    // never auto-detect SCORM 2004
  try {
    // On first launch the wrapper also sets lesson_status "not attempted" → "incomplete" and commits
    const connected = pipwerks.SCORM.init() === true;
    // API found but LMSInitialize failed: a real LMS problem, not "standalone"
    if (!connected && pipwerks.SCORM.API.isFound && checkLmsError("LMSInitialize", "connection")) {
      console.warn("SCORM LMSInitialize failed: connection- no error code reported by the LMS");
    }
    return connected;
  } catch (error) {
    // e.g. a cross-origin parent frame blocks the API search
    return false;
  }
}

/** Greeting with the LMS name; the typed-name field is hidden while a name exists. */
function applyLearnerName() {
  const greeting = document.getElementById("learnerGreeting");
  const nameBlock = document.getElementById("trainerNameBlock");
  const name = lmsState.learnerName;

  greeting.hidden = !name;
  nameBlock.hidden = Boolean(name);
  if (name) greeting.textContent = `שלום ${name}!`;
}

/** Banner under the header: outside the LMS, or in review/browse (preview) mode. */
function renderLmsNotice() {
  const notice = document.getElementById("lmsNotice");
  let message = "";
  if (!lmsState.isConnected) message = LMS_NOTICES.standalone;
  else if (isLmsReviewMode()) message = LMS_NOTICES.review;

  notice.querySelector(".lms-notice-text").textContent = message;
  notice.hidden = !message;

  // A second, permanent reminder above the quiz (the banner scrolls away)- outside the LMS only
  const quizNote = document.getElementById("quizPracticeNote");
  quizNote.textContent = LMS_NOTICES.quizPractice;
  quizNote.hidden = lmsState.isConnected;
}

/** Entry point, called once on page load (before the quiz is initialised). */
function initLmsConnection() {
  lmsState.isConnected = connectToLms();
  lmsState.lessonMode = readLmsValue("cmi.core.lesson_mode");
  lmsState.learnerName = formatLearnerName(readLmsValue("cmi.core.student_name"));
  lmsState.lessonStatus = readLmsValue("cmi.core.lesson_status");
  lmsState.bestScore = parseLmsNumber(readLmsValue("cmi.core.score.raw"));
  const counters = parseCheckCounters(readLmsValue("cmi.suspend_data"));
  lmsState.checkCount = counters.checks;
  lmsState.playCount = counters.plays;

  if (lmsState.isConnected) {
    // pagehide is the reliable exit event (also on mobile); beforeunload is a fallback
    window.addEventListener("pagehide", terminateLmsSession);
    window.addEventListener("beforeunload", terminateLmsSession);
  }

  const apiFound = Boolean(window.pipwerks && pipwerks.SCORM.API.isFound);
  if (!lmsState.isConnected && !apiFound) console.info("SCORM: no LMS found- running standalone (nothing is saved).");

  applyLearnerName();
  renderLmsNotice();
}

/* ---------- Read-only accessors used by script.js ---------- */

function isLmsConnected() {
  return lmsState.isConnected;
}

function isLmsReviewMode() {
  return NO_SEND_MODES.includes(lmsState.lessonMode);
}

/** Display name from the LMS, or "" when there is none. */
function getLearnerName() {
  return lmsState.learnerName;
}
