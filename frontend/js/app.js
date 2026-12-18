import { apiFetch, getToken, setToken, streamAnswerSSE } from "./api.js";
import { AudioCaptureManager } from "./audio.js";
import { renderHighlightedQuestionHtml, renderMarkdown } from "./markdown.js";

const MODE_KEY = "ilc_mode";

const state = {
  user: null,
  authTab: "login",
  activeInterview: null,
  interviewActive: false,
  elapsedSeconds: 0,
  timerHandle: null,
  timerRunning: false,
  isRecording: false,
  currentQuestionNumber: 1,
  ignoreTranscriptUntil: 0,
  isEditingTranscript: false,
  resumeMinimized: true,
  answers: [],
  activeAnswerIndex: -1,
  transcriptSaveTimer: null,
  activeAbortController: null,
<<<<<<< HEAD
  // Strict per-question isolation + full session transcript for Stop download
  archivedTranscript: "",
  lastAnsweredText: "",
  pendingClearOnNextSpeech: false,
  // Single-card pagination state (oldest -> newest; ◀ ▶ arrows navigate)
  answers: [],
  activeAnswerIndex: -1,
  interimCaption: "",
=======
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
};

const els = {
  toastContainer: document.getElementById("toastContainer"),
  loginOverlay: document.getElementById("loginOverlay"),
  loginTitle: document.getElementById("loginTitle"),
  tabSignIn: document.getElementById("tabSignIn"),
  tabRegister: document.getElementById("tabRegister"),
  authForm: document.getElementById("authForm"),
  authUsername: document.getElementById("authUsername"),
  displayNameField: document.getElementById("displayNameField"),
  authDisplayName: document.getElementById("authDisplayName"),
  authPassword: document.getElementById("authPassword"),
  authError: document.getElementById("authError"),
  authSubmitBtn: document.getElementById("authSubmitBtn"),
  demoLoginWrap: document.getElementById("demoLoginWrap"),
  demoLoginBtn: document.getElementById("demoLoginBtn"),

  startInterviewOverlay: document.getElementById("startInterviewOverlay"),
  closeStartModalBtn: document.getElementById("closeStartModalBtn"),
  startInterviewForm: document.getElementById("startInterviewForm"),
  fullNameInput: document.getElementById("fullNameInput"),
  attendedByInput: document.getElementById("attendedByInput"),
  companyInput: document.getElementById("companyInput"),
  roundSelect: document.getElementById("roundSelect"),
  startInterviewError: document.getElementById("startInterviewError"),
  startInterviewSubmitBtn: document.getElementById("startInterviewSubmitBtn"),

  beforeShareOverlay: document.getElementById("beforeShareOverlay"),
  closeShareModalBtn: document.getElementById("closeShareModalBtn"),
  shareNowBtn: document.getElementById("shareNowBtn"),
  cancelShareBtn: document.getElementById("cancelShareBtn"),

  stopConfirmOverlay: document.getElementById("stopConfirmOverlay"),
  closeStopModalBtn: document.getElementById("closeStopModalBtn"),
  confirmStopBtn: document.getElementById("confirmStopBtn"),

  logoutConfirmOverlay: document.getElementById("logoutConfirmOverlay"),
  closeLogoutModalBtn: document.getElementById("closeLogoutModalBtn"),
  confirmLogoutBtn: document.getElementById("confirmLogoutBtn"),

  startTimerBtn: document.getElementById("startTimerBtn"),
  startPlayIcon: document.getElementById("startPlayIcon"),
  startBtnLabel: document.getElementById("startBtnLabel"),
  uploadTriggerBtn: document.getElementById("uploadTriggerBtn"),
  uploadArrowIcon: document.getElementById("uploadArrowIcon"),
  uploadToggleLabel: document.getElementById("uploadToggleLabel"),
  uploadCountBadge: document.getElementById("uploadCountBadge"),
  fileInput: document.getElementById("fileInput"),
  modeSelect: document.getElementById("modeSelect"),
  screenAudioBtn: document.getElementById("screenAudioBtn"),
  logoutBtn: document.getElementById("logoutBtn"),

  extractedResumeWrap: document.getElementById("extractedResumeWrap"),
  extractedResumeTitle: document.getElementById("extractedResumeTitle"),
  extractedResumeText: document.getElementById("extractedResumeText"),
  hideResumeBtn: document.getElementById("hideResumeBtn"),

  toggleEditTranscriptBtn: document.getElementById("toggleEditTranscriptBtn"),
  transcriptDisplay: document.getElementById("transcriptDisplay"),
  transcriptBox: document.getElementById("transcriptBox"),
  transcribingIndicator: document.getElementById("transcribingIndicator"),
  transcribingText: document.getElementById("transcribingText"),
  clearTranscriptBtn: document.getElementById("clearTranscriptBtn"),
  createAnswerBtn: document.getElementById("createAnswerBtn"),
  questionBox: document.getElementById("questionBox"),
  searchQuestionBtn: document.getElementById("searchQuestionBtn"),

  sessionContextPills: document.getElementById("sessionContextPills"),
<<<<<<< HEAD
  answerStage: document.getElementById("answerStage"),
  prevAnswerBtn: document.getElementById("prevAnswerBtn"),
  nextAnswerBtn: document.getElementById("nextAnswerBtn"),
  answerMetaBar: document.getElementById("answerMetaBar"),
  answerStageBody: document.getElementById("answerStageBody"),
=======
  answerPaginationBar: document.getElementById("answerPaginationBar"),
  prevAnswerBtn: document.getElementById("prevAnswerBtn"),
  nextAnswerBtn: document.getElementById("nextAnswerBtn"),
  answerCounter: document.getElementById("answerCounter"),
  answersFeed: document.getElementById("answersFeed"),
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
  openNewInterviewBtn: document.getElementById("openNewInterviewBtn"),
  openHistoryBtn: document.getElementById("openHistoryBtn"),

  historyDrawerBackdrop: document.getElementById("historyDrawerBackdrop"),
  closeHistoryBtn: document.getElementById("closeHistoryBtn"),
  historySearchInput: document.getElementById("historySearchInput"),
  historyList: document.getElementById("historyList"),
};

function showToast(message, isError = false) {
  const toast = document.createElement("div");
  toast.className = `toast${isError ? " error" : ""}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 4200);
}

function formatMMSS(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function escapeText(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// =========================================================
<<<<<<< HEAD
// Full Session Transcript Tracking & Isolation
// =========================================================

function archiveSegment(segment) {
  const clean = (segment || "").trim();
  if (!clean) return;
  if (!state.archivedTranscript) {
    state.archivedTranscript = clean;
    return;
  }
  if (state.archivedTranscript.endsWith(clean)) return;
  state.archivedTranscript = `${state.archivedTranscript}\n\n${clean}`;
}

function buildFullTranscript() {
  const live = els.transcriptBox.value.trim();
  if (!live) return state.archivedTranscript;
  if (!state.archivedTranscript) return live;
  if (state.archivedTranscript.endsWith(live)) return state.archivedTranscript;
  return `${state.archivedTranscript}\n\n${live}`;
}

function archiveCurrentBoxAndPrepareNext() {
  const current = els.transcriptBox.value.trim();
  if (current) {
    archiveSegment(current);
    state.lastAnsweredText = current;
  }
  state.pendingClearOnNextSpeech = true;
}

// =========================================================
// Audio Capture & Fast Whisper Transcription
=======
// Numbered Question Transcript & Display Rendering
// =========================================================

function parseNumberedBlocks(text) {
  const blocks = [];
  const regex = /(?:^|\n)Q(\d+):\s*([\s\S]*?)(?=\nQ\d+:|$)/g;
  let match;
  while ((match = regex.exec(text || "")) !== null) {
    blocks.push({
      number: parseInt(match[1], 10),
      text: match[2].replace(/\s+/g, " ").trim(),
    });
  }
  return blocks;
}

function renderTranscriptDisplay() {
  const raw = els.transcriptBox.value || "";
  const trimmed = raw.trim();
  els.transcriptDisplay.innerHTML = "";

  if (!trimmed) {
    els.transcriptDisplay.classList.add("empty");
    return;
  }
  els.transcriptDisplay.classList.remove("empty");

  const blocks = parseNumberedBlocks(raw);
  if (blocks.length) {
    for (const b of blocks) {
      if (!b.text && blocks.length > 1) {
        // Show trailing empty Q{n}: slot subtly so user knows next question number
        const row = document.createElement("div");
        row.className = "transcript-q-line";
        row.innerHTML = `<span class="transcript-q-num">Q${b.number}:</span><span style="color:#6b7694;">listening...</span>`;
        els.transcriptDisplay.appendChild(row);
        continue;
      }
      const row = document.createElement("div");
      row.className = "transcript-q-line";
      row.innerHTML = `<span class="transcript-q-num">Q${b.number}:</span><span>${escapeText(b.text)}</span>`;
      els.transcriptDisplay.appendChild(row);
    }
  } else {
    const row = document.createElement("div");
    row.className = "transcript-q-line";
    row.innerHTML = `<span class="transcript-q-num">Q${Math.max(1, state.currentQuestionNumber)}:</span><span>${escapeText(trimmed)}</span>`;
    els.transcriptDisplay.appendChild(row);
  }

  els.transcriptDisplay.scrollTop = els.transcriptDisplay.scrollHeight;
}

function setTranscriptEditing(editing) {
  state.isEditingTranscript = editing;
  els.transcriptBox.classList.toggle("hidden", !editing);
  els.transcriptDisplay.classList.toggle("hidden", editing);
  els.toggleEditTranscriptBtn.textContent = editing ? "Done" : "Edit";
  if (editing) {
    els.transcriptBox.focus();
  } else {
    renderTranscriptDisplay();
  }
}

els.toggleEditTranscriptBtn.addEventListener("click", () => {
  setTranscriptEditing(!state.isEditingTranscript);
});

function syncQuestionCounterFromState() {
  const blocks = parseNumberedBlocks(els.transcriptBox.value);
  if (blocks.length) {
    const last = blocks[blocks.length - 1];
    state.currentQuestionNumber = last.number;
  } else {
    state.currentQuestionNumber = Math.max(1, state.answers.length + 1);
  }
}

function appendTranscriptText(text) {
  const clean = (text || "").trim();
  if (!clean) return;

  const current = els.transcriptBox.value;
  if (!current.trim()) {
    const qNum = Math.max(1, state.currentQuestionNumber);
    els.transcriptBox.value = `Q${qNum}: ${clean}`;
  } else if (/(?:^|\n)Q\d+:[ \t]*$/.test(current)) {
    const trimmedRight = current.replace(/[ \t]+$/, "");
    els.transcriptBox.value = `${trimmedRight} ${clean}`;
  } else if (/(?:^|\n)Q\d+:/.test(current)) {
    const sep = current.endsWith(" ") || current.endsWith("\n") ? "" : " ";
    els.transcriptBox.value = `${current}${sep}${clean}`;
  } else {
    const qNum = Math.max(1, state.currentQuestionNumber);
    const sep = current.endsWith(" ") || current.endsWith("\n") ? "" : " ";
    els.transcriptBox.value = `Q${qNum}: ${current.trim()}${sep}${clean}`;
  }

  els.transcriptBox.scrollTop = els.transcriptBox.scrollHeight;
  renderTranscriptDisplay();
  scheduleSessionSync();
}

function captureAndAdvanceTranscriptQuestion() {
  let raw = els.transcriptBox.value;
  if (!raw.trim()) return null;

  if (!/(?:^|\n)Q\d+:/.test(raw)) {
    const qNum = Math.max(1, state.currentQuestionNumber);
    raw = `Q${qNum}: ${raw.trim()}`;
    els.transcriptBox.value = raw;
  }

  const blocks = parseNumberedBlocks(raw);
  let target = null;
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    if (blocks[i].text) {
      target = blocks[i];
      break;
    }
  }
  if (!target) return null;

  const transcriptSnapshot = raw.trimEnd();

  // Display captured question in the question text box
  els.questionBox.value = `Q${target.number}: ${target.text}`;

  // Advance transcript to the next numbered question slot
  const lastBlock = blocks[blocks.length - 1];
  const nextNum = (lastBlock ? lastBlock.number : target.number) + 1;
  if (lastBlock && lastBlock.text) {
    els.transcriptBox.value = `${transcriptSnapshot}\nQ${nextNum}: `;
    state.currentQuestionNumber = nextNum;
    els.transcriptBox.scrollTop = els.transcriptBox.scrollHeight;
  } else if (lastBlock) {
    state.currentQuestionNumber = lastBlock.number;
  }

  // Drop trailing speech chunks from this submitted question for 1s
  state.ignoreTranscriptUntil = Date.now() + 1000;
  renderTranscriptDisplay();
  scheduleSessionSync();

  return {
    number: target.number,
    text: target.text,
    transcriptSnapshot,
  };
}

// =========================================================
// Screen-Share Audio Capture & Transcription
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
// =========================================================

let inFlightTranscriptions = 0;

function updateTranscribingIndicator() {
  const show = inFlightTranscriptions > 0 || Boolean(state.interimCaption);
  els.transcribingIndicator.classList.toggle("hidden", !show);
  if (state.interimCaption) {
    const preview =
      state.interimCaption.length > 52
        ? "..." + state.interimCaption.slice(-49)
        : state.interimCaption;
    els.transcribingText.textContent = preview;
  } else if (inFlightTranscriptions > 0) {
    els.transcribingText.textContent = "Transcribing...";
  }
}

const audioManager = new AudioCaptureManager({
  onInterim: (interim) => {
    state.interimCaption = interim;
    updateTranscribingIndicator();
  },
  onChunk: async (wavBlob) => {
    if (Date.now() < state.ignoreTranscriptUntil) return;
    inFlightTranscriptions += 1;
    updateTranscribingIndicator();
    try {
      const formData = new FormData();
      formData.append("file", wavBlob, "chunk.wav");
      if (state.activeInterview?.id) {
        formData.append("interview_id", state.activeInterview.id);
      }
      const res = await apiFetch("/api/copilot/transcribe", {
        method: "POST",
        body: formData,
      });
      if (Date.now() < state.ignoreTranscriptUntil) return;
      const text = (res?.text || "").trim();
      if (text) {
        appendTranscriptText(text);
      }
    } catch (err) {
      showToast(err.message || "Audio transcription failed", true);
    } finally {
      inFlightTranscriptions = Math.max(0, inFlightTranscriptions - 1);
      updateTranscribingIndicator();
    }
  },
  onStateChange: ({ isRecording, hasScreenAudio }) => {
    state.isRecording = isRecording;
    syncToolbarUI();
  },
  onError: (msg) => showToast(msg, true),
});

<<<<<<< HEAD
function appendTranscriptText(text) {
  if (state.pendingClearOnNextSpeech) {
    archiveSegment(els.transcriptBox.value);
    els.transcriptBox.value = "";
    state.pendingClearOnNextSpeech = false;
  }
  const current = els.transcriptBox.value;
  const separator = current && !current.endsWith("\n") && !current.endsWith(" ") ? " " : "";
  els.transcriptBox.value = current + separator + text;
  els.transcriptBox.scrollTop = els.transcriptBox.scrollHeight;
  scheduleSessionSync();
}

=======
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
function startTimerLoop() {
  if (state.timerHandle) return;
  state.timerHandle = setInterval(() => {
    state.elapsedSeconds += 1;
    if (state.timerRunning) {
      els.startBtnLabel.textContent = formatMMSS(state.elapsedSeconds);
    }
    if (state.elapsedSeconds % 10 === 0) {
      persistSessionState();
    }
  }, 1000);
}

function stopTimerLoop() {
  if (state.timerHandle) {
    clearInterval(state.timerHandle);
    state.timerHandle = null;
  }
}

function syncToolbarUI() {
  if (state.interviewActive && state.timerRunning) {
    els.startTimerBtn.classList.add("recording");
    els.startTimerBtn.title = "Stop Interview";
    els.startPlayIcon.classList.add("hidden");
    els.startBtnLabel.textContent = formatMMSS(state.elapsedSeconds);
    startTimerLoop();
  } else {
    els.startTimerBtn.classList.remove("recording");
    els.startTimerBtn.title = "Start Interview";
    els.startPlayIcon.classList.remove("hidden");
    els.startBtnLabel.textContent = "Start";
    stopTimerLoop();
  }

  const canUseTools = Boolean(state.user && state.interviewActive && state.timerRunning);
  const hasDocs = Boolean(state.activeInterview?.documents?.length);
  els.uploadTriggerBtn.disabled = !canUseTools;
  els.uploadArrowIcon.classList.toggle("hidden", hasDocs);
  els.uploadToggleLabel.classList.toggle("hidden", !hasDocs);
  if (hasDocs) {
    els.uploadToggleLabel.textContent = state.resumeMinimized ? "Show" : "Hide";
    els.uploadTriggerBtn.title = state.resumeMinimized ? "Show Resume" : "Hide Resume";
  } else {
    els.uploadTriggerBtn.title = canUseTools
      ? "Upload Resume"
      : "Click Start and fill interview details first to enable upload";
  }

  els.screenAudioBtn.classList.toggle("locked", !canUseTools && !audioManager.hasScreenAudio);
  els.screenAudioBtn.classList.toggle("active-source", audioManager.hasScreenAudio && state.isRecording);
  els.screenAudioBtn.classList.toggle("paused-source", audioManager.hasScreenAudio && !state.isRecording);

  if (audioManager.hasScreenAudio) {
    els.screenAudioBtn.title = state.isRecording
      ? "Pause audio (screen stays shared)"
      : "Resume audio — no need to share again";
  } else if (!canUseTools) {
    els.screenAudioBtn.title = "Click Start and fill interview details first to enable screen sharing";
  } else {
    els.screenAudioBtn.title = "Start Screen Share";
  }
}

<<<<<<< HEAD
async function waitForInFlightTranscriptions(maxWaitMs = 1500) {
  const deadline = performance.now() + maxWaitMs;
  while (inFlightTranscriptions > 0 && performance.now() < deadline) {
    await new Promise((r) => setTimeout(r, 80));
  }
}

async function downloadCurrentTranscript() {
  const s = state.activeInterview;
  const fullText = buildFullTranscript();
  if (s && getToken()) {
    try {
      await persistSessionState();
      const exportTxt = await apiFetch(`/api/interviews/${s.id}/export`);
      triggerTextDownload(
        exportTxt,
        `transcript_${s.full_name}_${s.company}_${s.interview_round}.txt`
      );
      return;
    } catch {
      // Fallback to local transcript export if offline
    }
  }
  const safeBody = fullText || "(No transcript recorded)";
  const name = s ? `${s.full_name}_${s.company}_${s.interview_round}` : "session";
  triggerTextDownload(safeBody, `transcript_${name}.txt`);
}

function triggerTextDownload(content, rawFilename) {
  const safeName = rawFilename.replace(/[^a-zA-Z0-9._-]+/g, "_");
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
=======
function openBeforeShareModal() {
  els.beforeShareOverlay.classList.remove("hidden");
}

function closeBeforeShareModal() {
  els.beforeShareOverlay.classList.add("hidden");
}

els.closeShareModalBtn.addEventListener("click", closeBeforeShareModal);
els.cancelShareBtn.addEventListener("click", closeBeforeShareModal);
els.beforeShareOverlay.addEventListener("click", (e) => {
  if (e.target === els.beforeShareOverlay) {
    closeBeforeShareModal();
  }
});

els.shareNowBtn.addEventListener("click", async () => {
  closeBeforeShareModal();
  if (!state.user) {
    els.loginOverlay.classList.remove("hidden");
    showToast("Please sign in first.", true);
    return;
  }
  if (!state.interviewActive || !state.timerRunning) {
    showToast("Click Start and submit interview details first.", true);
    openStartInterviewModal();
    return;
  }
  const active = await audioManager.startScreenShare();
  if (active) {
    showToast("Screen audio shared — live transcription started");
  }
});
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9

// =========================================================
// Auth Flow + Logout Confirmation Modal
// =========================================================

function setAuthTab(tab) {
  state.authTab = tab;
  const isReg = tab === "register";
  els.tabSignIn.classList.toggle("active", !isReg);
  els.tabRegister.classList.toggle("active", isReg);
  els.loginTitle.textContent = isReg ? "Create Account" : "Sign In";
  els.authSubmitBtn.textContent = isReg ? "Create Account" : "Sign In";
  els.displayNameField.classList.toggle("hidden", !isReg);
  els.authError.classList.add("hidden");
}

els.tabSignIn.addEventListener("click", () => setAuthTab("login"));
els.tabRegister.addEventListener("click", () => setAuthTab("register"));

els.authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = els.authUsername.value.trim();
  const password = els.authPassword.value;
  const displayName = els.authDisplayName.value.trim();

  if (!username || !password) {
    els.authError.textContent = "Please fill all required fields.";
    els.authError.classList.remove("hidden");
    return;
  }

  els.authError.classList.add("hidden");
  els.authSubmitBtn.disabled = true;
  try {
    const endpoint = state.authTab === "register" ? "/api/auth/register" : "/api/auth/login";
    const body =
      state.authTab === "register"
        ? { username, password, display_name: displayName || username }
        : { username, password };
    const data = await apiFetch(endpoint, { method: "POST", body: JSON.stringify(body) });
    onSignedIn(data);
  } catch (err) {
    els.authError.textContent = err.message;
    els.authError.classList.remove("hidden");
  } finally {
    els.authSubmitBtn.disabled = false;
  }
});

els.demoLoginBtn.addEventListener("click", async () => {
  els.demoLoginBtn.disabled = true;
  try {
    const data = await apiFetch("/api/auth/demo", { method: "POST" });
    onSignedIn(data);
  } catch (err) {
    els.authError.textContent = err.message;
    els.authError.classList.remove("hidden");
  } finally {
    els.demoLoginBtn.disabled = false;
  }
});

function resetWorkspaceView() {
  audioManager.stopAll();
  stopTimerLoop();
  state.activeInterview = null;
  state.elapsedSeconds = 0;
  state.archivedTranscript = "";
  state.lastAnsweredText = "";
  state.pendingClearOnNextSpeech = false;
  state.answers = [];
  state.activeAnswerIndex = -1;
  state.interimCaption = "";

  els.transcriptBox.value = "";
  els.questionBox.value = "";
  els.sessionContextPills.innerHTML = "";
  els.uploadCountBadge.classList.add("hidden");
  els.historyDrawerBackdrop.classList.add("hidden");
  syncTimerUI();
  renderActiveAnswerStage();
}

function onSignedIn(authData) {
  setToken(authData.access_token);
  state.user = authData.user;
  els.loginOverlay.classList.add("hidden");
  els.authPassword.value = "";
<<<<<<< HEAD
  // Always start fresh on login (never auto-load prior session history)
  resetWorkspaceView();
  openStartInterviewModal();
}

els.logoutBtn.addEventListener("click", async () => {
  await persistSessionState();
  setToken("");
  state.user = null;
  resetWorkspaceView();
  els.startInterviewOverlay.classList.add("hidden");
=======

  const savedId = localStorage.getItem(ACTIVE_SESSION_KEY);
  if (savedId) {
    try {
      const detail = await apiFetch(`/api/interviews/${savedId}`);
      applyInterviewSession(detail);
      return;
    } catch {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  }
  resetWorkspaceState();
  openStartInterviewModal();
}

function resetWorkspaceState() {
  audioManager.stopAll();
  state.timerRunning = false;
  state.interviewActive = false;
  state.activeInterview = null;
  state.elapsedSeconds = 0;
  state.currentQuestionNumber = 1;
  state.ignoreTranscriptUntil = 0;
  state.answers = [];
  state.activeAnswerIndex = -1;
  state.resumeMinimized = true;
  stopTimerLoop();

  localStorage.removeItem(ACTIVE_SESSION_KEY);
  els.transcriptBox.value = "";
  renderTranscriptDisplay();
  els.questionBox.value = "";
  els.answersFeed.innerHTML = "";
  els.answerPaginationBar.classList.add("hidden");
  els.sessionContextPills.innerHTML = "";
  els.uploadCountBadge.classList.add("hidden");
  els.extractedResumeWrap.classList.add("hidden");
  els.extractedResumeText.textContent = "";
  syncToolbarUI();
}

els.logoutBtn.addEventListener("click", () => {
  els.logoutConfirmOverlay.classList.remove("hidden");
});

els.closeLogoutModalBtn.addEventListener("click", () => {
  els.logoutConfirmOverlay.classList.add("hidden");
});

els.logoutConfirmOverlay.addEventListener("click", (e) => {
  if (e.target === els.logoutConfirmOverlay) {
    els.logoutConfirmOverlay.classList.add("hidden");
  }
});

els.confirmLogoutBtn.addEventListener("click", async () => {
  els.logoutConfirmOverlay.classList.add("hidden");
  await persistSessionState();
  setToken("");
  state.user = null;
  resetWorkspaceState();
  els.startInterviewOverlay.classList.add("hidden");
  els.beforeShareOverlay.classList.add("hidden");
  els.stopConfirmOverlay.classList.add("hidden");
  els.historyDrawerBackdrop.classList.add("hidden");
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
  els.loginOverlay.classList.remove("hidden");
});

// =========================================================
<<<<<<< HEAD
// Start Interview Modal
=======
// Start Interview & Stop Interview Confirmation Modals
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
// =========================================================

function openStartInterviewModal() {
  els.startInterviewError.classList.add("hidden");
  els.startInterviewOverlay.classList.remove("hidden");
  els.fullNameInput.focus();
}

els.openNewInterviewBtn.addEventListener("click", openStartInterviewModal);

els.closeStartModalBtn.addEventListener("click", () => {
  els.startInterviewOverlay.classList.add("hidden");
});

els.startInterviewForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fullName = els.fullNameInput.value.trim();
  const attendedBy = els.attendedByInput.value.trim();
  const company = els.companyInput.value.trim();
  const round = els.roundSelect.value.trim();

  if (!fullName || !attendedBy || !company || !round) {
    els.startInterviewError.classList.remove("hidden");
    return;
  }

  els.startInterviewError.classList.add("hidden");
  els.startInterviewSubmitBtn.disabled = true;

  try {
    const detail = await apiFetch("/api/interviews", {
      method: "POST",
      body: JSON.stringify({
        full_name: fullName,
        attended_by: attendedBy,
        company,
        interview_round: round,
      }),
    });
    applyInterviewSession(detail, { includeAnswers: false });
    els.startInterviewOverlay.classList.add("hidden");
    els.startInterviewForm.reset();
    showToast(`Interview started: ${detail.full_name} @ ${detail.company} (${detail.interview_round})`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.startInterviewSubmitBtn.disabled = false;
  }
});

<<<<<<< HEAD
async function ensureActiveSession() {
  if (state.activeInterview) return state.activeInterview;
  const fallbackName = state.user?.display_name || "Candidate";
  const detail = await apiFetch("/api/interviews", {
    method: "POST",
    body: JSON.stringify({
      full_name: fallbackName,
      attended_by: fallbackName,
      company: "General",
      interview_round: "L1",
    }),
  });
  applyInterviewSession(detail, { includeAnswers: false });
  return detail;
}

function applyInterviewSession(detail, { includeAnswers = true } = {}) {
=======
els.closeStopModalBtn.addEventListener("click", () => {
  els.stopConfirmOverlay.classList.add("hidden");
});

els.stopConfirmOverlay.addEventListener("click", (e) => {
  if (e.target === els.stopConfirmOverlay) {
    els.stopConfirmOverlay.classList.add("hidden");
  }
});

async function downloadSessionExport(session) {
  if (!session?.id) return;
  try {
    const txt = await apiFetch(`/api/interviews/${session.id}/export`);
    const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = (session.full_name || "Interview").replace(/[^a-zA-Z0-9]/g, "");
    const safeCompany = (session.company || "Company").replace(/[^a-zA-Z0-9]/g, "");
    const safeRound = (session.interview_round || "Round").replace(/[^a-zA-Z0-9]/g, "");
    const datePart = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 8);
    a.href = url;
    a.download = `${safeName}_${safeCompany}_${safeRound}_${datePart}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch {
    // non-fatal
  }
}

els.confirmStopBtn.addEventListener("click", async () => {
  els.stopConfirmOverlay.classList.add("hidden");
  await persistSessionState();
  const completedSession = state.activeInterview;
  await downloadSessionExport(completedSession);
  resetWorkspaceState();
  showToast("Interview stopped and saved to History");
});

function applyInterviewSession(detail) {
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
  audioManager.stopAll();
  stopTimerLoop();
  state.activeInterview = detail;
  state.interviewActive = true;
  state.timerRunning = true;
  state.elapsedSeconds = detail.duration_seconds || 0;
  state.archivedTranscript = detail.transcript || "";
  state.lastAnsweredText = "";
  state.pendingClearOnNextSpeech = false;

  els.transcriptBox.value = detail.transcript || "";
  renderTranscriptDisplay();

  const sorted = [...(detail.answers || [])].sort((a, b) => {
    const ta = new Date(a.created_at || 0).getTime();
    const tb = new Date(b.created_at || 0).getTime();
    if (ta !== tb) return ta - tb;
    return (a.question_number || 0) - (b.question_number || 0);
  });
  state.answers = sorted;
  state.activeAnswerIndex = sorted.length ? sorted.length - 1 : -1;

  syncQuestionCounterFromState();
  syncQuestionBoxFromActiveAnswer();
  syncResumePreview();

  syncToolbarUI();
  renderContextPills();
<<<<<<< HEAD

  if (includeAnswers && Array.isArray(detail.answers) && detail.answers.length) {
    // Backend returns newest-first; store oldest->newest for intuitive ◀ ▶ navigation
    state.answers = [...detail.answers].reverse().map((a) => ({
      question: a.question,
      mode: a.mode,
      modelUsed: a.model_used,
      latencyMs: a.latency_ms,
      reasoningText: a.reasoning_text,
      answerText: a.answer_text,
      streaming: false,
      errorMsg: "",
    }));
    state.activeAnswerIndex = state.answers.length - 1;
  } else {
    state.answers = [];
    state.activeAnswerIndex = -1;
  }
  renderActiveAnswerStage();
=======
  renderActiveAnswer();
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
}

function syncQuestionBoxFromActiveAnswer() {
  if (state.activeAnswerIndex >= 0 && state.answers[state.activeAnswerIndex]) {
    const item = state.answers[state.activeAnswerIndex];
    const num = item.question_number || state.activeAnswerIndex + 1;
    els.questionBox.value = `Q${num}: ${item.question}`;
  } else {
    els.questionBox.value = "";
  }
}

function syncResumePreview() {
  const docs = state.activeInterview?.documents || [];
  if (!docs.length || state.resumeMinimized) {
    els.extractedResumeWrap.classList.add("hidden");
    return;
  }
  const latest = docs[0];
  els.extractedResumeTitle.textContent = `${latest.filename} (${latest.char_count.toLocaleString()} chars)`;
  els.extractedResumeText.textContent = latest.content_text || latest.preview || "";
  els.extractedResumeWrap.classList.remove("hidden");
}

els.hideResumeBtn.addEventListener("click", () => {
  state.resumeMinimized = true;
  syncResumePreview();
  syncToolbarUI();
});

function renderContextPills() {
  const s = state.activeInterview;
  els.sessionContextPills.innerHTML = "";
  if (!s) {
    els.uploadCountBadge.classList.add("hidden");
    return;
  }

  const sessionChip = document.createElement("span");
  sessionChip.className = "ctx-chip";
  sessionChip.textContent = `${s.full_name} • ${s.company} • ${s.interview_round}`;
  els.sessionContextPills.appendChild(sessionChip);

  const docs = s.documents || [];
  els.uploadCountBadge.classList.toggle("hidden", docs.length === 0);

  for (const doc of docs) {
    const chip = document.createElement("span");
    chip.className = "ctx-chip doc-chip";
    const labelBtn = document.createElement("span");
    labelBtn.textContent = doc.filename;
    labelBtn.style.cursor = "pointer";
    labelBtn.title = "Click to toggle preview";
    labelBtn.addEventListener("click", () => {
      state.resumeMinimized = !state.resumeMinimized;
      els.extractedResumeTitle.textContent = `${doc.filename} (${doc.char_count.toLocaleString()} chars)`;
      els.extractedResumeText.textContent = doc.content_text || doc.preview || "";
      els.extractedResumeWrap.classList.toggle("hidden", state.resumeMinimized);
      syncToolbarUI();
    });
    chip.appendChild(labelBtn);

    const rmBtn = document.createElement("button");
    rmBtn.type = "button";
    rmBtn.className = "chip-remove";
    rmBtn.title = "Remove document";
    rmBtn.innerHTML = "&times;";
    rmBtn.addEventListener("click", async () => {
      try {
        await apiFetch(`/api/interviews/${s.id}/documents/${doc.id}`, { method: "DELETE" });
        s.documents = s.documents.filter((d) => d.id !== doc.id);
        renderContextPills();
        syncResumePreview();
        syncToolbarUI();
        showToast(`Removed ${doc.filename}`);
      } catch (err) {
        showToast(err.message, true);
      }
    });
    chip.appendChild(rmBtn);
    els.sessionContextPills.appendChild(chip);
  }
}

// =========================================================
// Transcript & Session Sync
// =========================================================

async function persistSessionState() {
  if (!state.activeInterview || !getToken()) return;
  try {
    await apiFetch(`/api/interviews/${state.activeInterview.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        transcript: buildFullTranscript(),
        duration_seconds: state.elapsedSeconds,
      }),
    });
  } catch {
    // non-blocking autosave
  }
}

function scheduleSessionSync() {
  clearTimeout(state.transcriptSaveTimer);
  state.transcriptSaveTimer = setTimeout(() => {
    persistSessionState();
  }, 900);
}

els.transcriptBox.addEventListener("input", () => {
<<<<<<< HEAD
  if (state.pendingClearOnNextSpeech && state.lastAnsweredText) {
    const val = els.transcriptBox.value;
    if (val.startsWith(state.lastAnsweredText) && val.length > state.lastAnsweredText.length) {
      const added = val.slice(state.lastAnsweredText.length).trimStart();
      if (added) {
        archiveSegment(state.lastAnsweredText);
        els.transcriptBox.value = added;
      }
    }
  }
  state.pendingClearOnNextSpeech = false;
=======
  syncQuestionCounterFromState();
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
  scheduleSessionSync();
});

els.clearTranscriptBtn.addEventListener("click", async () => {
  archiveSegment(els.transcriptBox.value);
  els.transcriptBox.value = "";
<<<<<<< HEAD
  state.lastAnsweredText = "";
  state.pendingClearOnNextSpeech = false;
  await persistSessionState();
});

// =========================================================
// Toolbar Buttons (Start/Stop+Download, Upload, Mode, Screen Audio)
=======
  state.currentQuestionNumber = state.answers.length + 1;
  state.ignoreTranscriptUntil = Date.now() + 1000;
  renderTranscriptDisplay();
  if (state.activeInterview) {
    state.activeInterview.transcript = "";
    await persistSessionState();
  }
});

// =========================================================
// Toolbar Buttons (Start/Stop Timer, Upload, Mode, Screen Share)
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
// =========================================================

els.startTimerBtn.addEventListener("click", () => {
  if (!state.user) {
    els.loginOverlay.classList.remove("hidden");
    showToast("Please sign in first.", true);
    return;
  }
<<<<<<< HEAD
  if (state.isRecording) {
    audioManager.stopRecording();
    await waitForInFlightTranscriptions();
    await downloadCurrentTranscript();
    showToast("Stopped recording — transcript downloaded");
=======
  if (!state.interviewActive) {
    openStartInterviewModal();
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
  } else {
    els.stopConfirmOverlay.classList.remove("hidden");
  }
});

els.screenAudioBtn.addEventListener("click", async () => {
  if (!state.user) {
    els.loginOverlay.classList.remove("hidden");
    showToast("Please sign in first.", true);
    return;
  }
  if (!state.interviewActive || !state.timerRunning) {
    showToast("Click Start and fill interview details first before sharing screen.", true);
    openStartInterviewModal();
    return;
  }

  if (!audioManager.hasScreenAudio) {
    openBeforeShareModal();
  } else if (state.isRecording) {
    audioManager.pauseTranscribing();
    showToast("Audio paused (screen stays shared)");
  } else {
    audioManager.resumeTranscribing();
    showToast("Audio resumed");
  }
});

els.uploadTriggerBtn.addEventListener("click", () => {
  if (!state.interviewActive || !state.timerRunning) {
    showToast("Click Start and fill interview details first.", true);
    return;
  }
  if (state.activeInterview?.documents?.length) {
    state.resumeMinimized = !state.resumeMinimized;
    syncResumePreview();
    syncToolbarUI();
    return;
  }
  els.fileInput.click();
});

els.fileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  els.fileInput.value = "";
  if (!file || !state.activeInterview) return;

  try {
    const formData = new FormData();
    formData.append("file", file);
    showToast(`Uploading ${file.name}...`);
    const doc = await apiFetch(`/api/interviews/${state.activeInterview.id}/documents`, {
      method: "POST",
      body: formData,
    });
    state.activeInterview.documents = [doc, ...(state.activeInterview.documents || [])];
    state.resumeMinimized = false;
    renderContextPills();
    syncResumePreview();
    syncToolbarUI();
    showToast(`Loaded ${doc.filename} (${doc.char_count.toLocaleString()} chars)`);
  } catch (err) {
    showToast(err.message || "File upload failed", true);
  }
});

const savedMode = localStorage.getItem(MODE_KEY);
if (savedMode && ["Ultrafast", "Reasoning", "Research"].includes(savedMode)) {
  els.modeSelect.value = savedMode;
}
els.modeSelect.addEventListener("change", () => {
  localStorage.setItem(MODE_KEY, els.modeSelect.value);
});

// =========================================================
<<<<<<< HEAD
// Single-Card Pagination (◀ ▶) & Answer Stage Rendering
// =========================================================

let renderRafId = null;

function scheduleActiveStageRender() {
  if (renderRafId !== null) return;
  renderRafId = requestAnimationFrame(() => {
    renderRafId = null;
    renderActiveAnswerStage();
  });
}

function renderActiveAnswerStage() {
  const total = state.answers.length;
  if (total === 0 || state.activeAnswerIndex < 0 || state.activeAnswerIndex >= total) {
    els.answerStage.classList.add("hidden");
    els.answerStageBody.innerHTML = "";
    els.answerMetaBar.innerHTML = "";
    return;
=======
// Pagination & AnswerBox Rendering (AnswerBox.js Parity)
// =========================================================

function updatePaginationBar() {
  const total = state.answers.length;
  if (total === 0 || state.activeAnswerIndex < 0) {
    els.answerPaginationBar.classList.add("hidden");
    return;
  }
  els.answerPaginationBar.classList.remove("hidden");
  const currentNum = state.activeAnswerIndex + 1;
  els.answerCounter.textContent = `Answer ${currentNum} of ${total}`;
  els.prevAnswerBtn.disabled = state.activeAnswerIndex <= 0;
  els.nextAnswerBtn.disabled = state.activeAnswerIndex >= total - 1;
}

function renderActiveAnswer() {
  updatePaginationBar();
  els.answersFeed.innerHTML = "";

  if (state.activeAnswerIndex < 0 || !state.answers[state.activeAnswerIndex]) {
    return null;
  }

  const item = state.answers[state.activeAnswerIndex];
  const card = buildAnswerCard({
    question: item.question,
    mode: item.mode,
    modelUsed: item.model_used,
    latencyMs: item.latency_ms ?? null,
    reasoningText: item.reasoning_text || "",
    answerText: item.answer_text || "",
    keywords: item.keywords || [],
    streaming: Boolean(item._streaming),
  });
  els.answersFeed.appendChild(card.root);
  return card;
}

els.prevAnswerBtn.addEventListener("click", () => {
  if (state.activeAnswerIndex > 0) {
    state.activeAnswerIndex -= 1;
    syncQuestionBoxFromActiveAnswer();
    renderActiveAnswer();
  }
});

els.nextAnswerBtn.addEventListener("click", () => {
  if (state.activeAnswerIndex < state.answers.length - 1) {
    state.activeAnswerIndex += 1;
    syncQuestionBoxFromActiveAnswer();
    renderActiveAnswer();
  }
});

function buildAnswerCard({
  question,
  mode,
  modelUsed = "",
  latencyMs = null,
  reasoningText = "",
  answerText = "",
  keywords = [],
  streaming = true,
}) {
  const root = document.createElement("div");
  root.className = "answer-stage-wrap";

  const modeClass = (mode || "Ultrafast").toLowerCase();
  const timeText = typeof latencyMs === "number" ? `Time taken: ${(latencyMs / 1000).toFixed(2)} seconds` : "";

  root.innerHTML = `
    <article class="answer-card">
      <div class="answer-card-header">
        <h3 class="answer-section-label">Question:</h3>
        <div class="answer-meta-row">
          <span class="mode-badge ${modeClass}">${escapeText(mode)}</span>
          <span class="meta-pill model-pill">${escapeText(modelUsed || "OpenAI Platform")}</span>
          <button type="button" class="copy-btn answer-copy-btn">Copy</button>
        </div>
      </div>

      <ul class="answer-question-list">
        <li class="answer-question-item">${escapeText(question)}</li>
      </ul>

      <h3 class="answer-section-label">Answer:</h3>

      <details class="reasoning-details ${reasoningText ? "" : "hidden"}">
        <summary>Reasoning Trace</summary>
        <div class="reasoning-body">${escapeText(reasoningText)}</div>
      </details>

      <div class="answer-markdown ${streaming ? "streaming-cursor" : ""}"></div>
    </article>
    <div class="answer-footer-time ${timeText ? "" : "hidden"}">${escapeText(timeText)}</div>
  `;

  const questionItemEl = root.querySelector(".answer-question-item");
  const modelEl = root.querySelector(".model-pill");
  const reasoningDetails = root.querySelector(".reasoning-details");
  const reasoningBody = root.querySelector(".reasoning-body");
  const markdownEl = root.querySelector(".answer-markdown");
  const copyBtn = root.querySelector(".answer-copy-btn");
  const footerTimeEl = root.querySelector(".answer-footer-time");

  let rawAnswer = answerText;
  let rawReasoning = reasoningText;
  let activeKeywords = Array.isArray(keywords) ? keywords : [];

  const paintAnswer = () => {
    markdownEl.innerHTML = renderMarkdown(rawAnswer, activeKeywords);
    markdownEl.querySelectorAll(".code-copy-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const codeText = btn.closest(".code-block-wrap")?.querySelector("code")?.textContent || "";
        navigator.clipboard.writeText(codeText);
        btn.textContent = "Copied";
        setTimeout(() => {
          btn.textContent = "Copy";
        }, 1400);
      });
    });
  };

  if (rawAnswer) {
    paintAnswer();
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
  }

  els.answerStage.classList.remove("hidden");
  const idx = state.activeAnswerIndex;
  const item = state.answers[idx];

  els.prevAnswerBtn.disabled = idx <= 0;
  els.nextAnswerBtn.disabled = idx >= total - 1;

  // Top-right subtle metadata + Copy
  const modeClass = (item.mode || "Ultrafast").toLowerCase();
  els.answerMetaBar.innerHTML = `
    <span class="meta-pill">${idx + 1} / ${total}</span>
    <span class="mode-badge ${modeClass}">${escapeText(item.mode)}</span>
    ${item.modelUsed ? `<span class="meta-pill">${escapeText(item.modelUsed)}</span>` : ""}
    ${item.latencyMs !== null && item.latencyMs !== undefined ? `<span class="meta-pill">${item.latencyMs} ms</span>` : ""}
    <button type="button" id="stageCopyBtn" class="copy-btn">Copy</button>
  `;

  const copyBtn = document.getElementById("stageCopyBtn");
  copyBtn?.addEventListener("click", () => {
    navigator.clipboard.writeText(item.answerText || "");
    copyBtn.textContent = "Copied";
    setTimeout(() => {
      copyBtn.textContent = "Copy";
    }, 1400);
  });

<<<<<<< HEAD
  // Body matching Question: / Answer: screenshot format
  const reasoningBlock = item.reasoningText
    ? `<details class="reasoning-details">
         <summary>Reasoning Trace</summary>
         <div class="reasoning-body">${escapeText(item.reasoningText)}</div>
       </details>`
    : "";

  let answerHtml = "";
  if (item.errorMsg) {
    answerHtml = `<p style="color:#ff8a90;">${escapeText(item.errorMsg)}</p>`;
  } else if (item.answerText) {
    answerHtml = renderMarkdown(item.answerText);
  } else if (item.streaming) {
    answerHtml = `<p style="color:#8f9bb8;">Generating answer...</p>`;
  }

  els.answerStageBody.innerHTML = `
    <h2 class="qa-section-heading">Question:</h2>
    <ul class="qa-question-list">
      <li>${renderHighlightedQuestionHtml(item.question)}</li>
    </ul>
    <h2 class="qa-section-heading">Answer:</h2>
    ${reasoningBlock}
    <div class="answer-markdown ${item.streaming ? "streaming-cursor" : ""}">${answerHtml}</div>
  `;

  els.answerStageBody.querySelectorAll(".code-copy-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const codeText = btn.closest(".code-block-wrap")?.querySelector("code")?.textContent || "";
      navigator.clipboard.writeText(codeText);
      btn.textContent = "Copied";
      setTimeout(() => {
        btn.textContent = "Copy";
      }, 1400);
    });
  });
}

els.prevAnswerBtn.addEventListener("click", () => {
  if (state.activeAnswerIndex > 0) {
    state.activeAnswerIndex -= 1;
    renderActiveAnswerStage();
  }
});

els.nextAnswerBtn.addEventListener("click", () => {
  if (state.activeAnswerIndex < state.answers.length - 1) {
    state.activeAnswerIndex += 1;
    renderActiveAnswerStage();
  }
});

// =========================================================
// Streaming Answer Generation (Isolated Per Question)
// =========================================================

async function generateAnswer(source) {
  const questionInput = els.questionBox.value.trim();
  const boxTranscript = els.transcriptBox.value.trim();

  let currentTranscriptSegment = "";
  if (source === "question") {
    if (!questionInput && !boxTranscript) {
      showToast("Type or paste a question first.", true);
      els.questionBox.focus();
      return;
    }
    currentTranscriptSegment = boxTranscript;
  } else {
    currentTranscriptSegment = boxTranscript || state.lastAnsweredText;
    if (!currentTranscriptSegment && !questionInput) {
      showToast("Speak, capture audio, or type a question before creating an answer.", true);
      return;
    }
    if (boxTranscript) {
      archiveCurrentBoxAndPrepareNext();
    }
=======
  return {
    root,
    setMeta({ question: q, model, keywords: kws }) {
      if (q) questionItemEl.textContent = q;
      if (model) modelEl.textContent = model;
      if (Array.isArray(kws) && kws.length) {
        activeKeywords = kws;
      }
    },
    appendReasoning(txt) {
      rawReasoning += txt;
      reasoningDetails.classList.remove("hidden");
      reasoningBody.textContent = rawReasoning;
    },
    appendAnswer(txt) {
      rawAnswer += txt;
      paintAnswer();
    },
    finish({ latencyMs: ms, answerText: finalAnswer, keywords: finalKws }) {
      markdownEl.classList.remove("streaming-cursor");
      if (Array.isArray(finalKws) && finalKws.length) {
        activeKeywords = finalKws;
      }
      if (finalAnswer) {
        rawAnswer = finalAnswer;
      }
      paintAnswer();
      if (typeof ms === "number") {
        footerTimeEl.textContent = `Time taken: ${(ms / 1000).toFixed(2)} seconds`;
        footerTimeEl.classList.remove("hidden");
      }
    },
    fail(errMsg) {
      markdownEl.classList.remove("streaming-cursor");
      markdownEl.innerHTML = `<p style="color:#ff8a90;">${escapeText(errMsg)}</p>`;
    },
  };
}

// =========================================================
// Answer Generation & SSE Streaming
// =========================================================

async function generateAnswer(source) {
  if (!state.user) {
    els.loginOverlay.classList.remove("hidden");
    showToast("Please sign in first.", true);
    return;
  }
  if (!state.interviewActive || !state.activeInterview) {
    showToast("Click Start and fill interview details first.", true);
    openStartInterviewModal();
    return;
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
  }

  let payloadTranscript = els.transcriptBox.value;
  let payloadQuestion = "";
  let payloadQuestionNumber = null;

  if (source === "transcript") {
    const captured = captureAndAdvanceTranscriptQuestion();
    if (!captured) {
      const typedFallback = els.questionBox.value.trim();
      if (!typedFallback) {
        showToast("Share screen audio or type a question before creating an answer.", true);
        return;
      }
      const qMatch = typedFallback.match(/^Q(\d+):\s*([\s\S]*)$/);
      payloadQuestion = qMatch ? qMatch[2].trim() : typedFallback;
      payloadQuestionNumber = qMatch ? parseInt(qMatch[1], 10) : state.answers.length + 1;
    } else {
      payloadTranscript = captured.transcriptSnapshot;
      payloadQuestion = captured.text;
      payloadQuestionNumber = captured.number;
    }
  } else {
    const typed = els.questionBox.value.trim();
    if (!typed && !payloadTranscript.trim()) {
      showToast("Type or paste a question first.", true);
      els.questionBox.focus();
      return;
    }
    const qMatch = typed.match(/^Q(\d+):\s*([\s\S]*)$/);
    if (qMatch) {
      payloadQuestionNumber = parseInt(qMatch[1], 10);
      payloadQuestion = qMatch[2].trim();
    } else {
      payloadQuestionNumber = state.answers.length + 1;
      payloadQuestion = typed;
    }
  }

  if (state.activeAbortController) {
    state.activeAbortController.abort();
  }
  const abortController = new AbortController();
  state.activeAbortController = abortController;

  const session = state.activeInterview;
  const mode = els.modeSelect.value || "Ultrafast";
<<<<<<< HEAD
  const initialLabel = questionInput || currentTranscriptSegment || "Live Interview Question";

  const answerEntry = {
=======
  const initialLabel = payloadQuestion || "Analyzing live interview transcript...";

  const draftEntry = {
    id: `draft-${Date.now()}`,
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
    question: initialLabel,
    question_number: payloadQuestionNumber || state.answers.length + 1,
    mode,
<<<<<<< HEAD
    modelUsed: "",
    latencyMs: null,
    reasoningText: "",
    answerText: "",
    streaming: true,
    errorMsg: "",
  };
  state.answers.push(answerEntry);
  state.activeAnswerIndex = state.answers.length - 1;
  renderActiveAnswerStage();
=======
    model_used: "OpenAI Platform",
    reasoning_text: "",
    answer_text: "",
    keywords: [],
    latency_ms: null,
    _streaming: true,
  };

  state.answers.push(draftEntry);
  state.activeAnswerIndex = state.answers.length - 1;
  const activeIdx = state.activeAnswerIndex;
  const card = renderActiveAnswer();
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9

  els.createAnswerBtn.disabled = true;
  els.searchQuestionBtn.disabled = true;

  try {
    await streamAnswerSSE(
      {
        interview_id: session.id,
        mode,
<<<<<<< HEAD
        transcript: currentTranscriptSegment,
        full_transcript: buildFullTranscript(),
        question: questionInput,
=======
        transcript: payloadTranscript,
        question: payloadQuestion,
        question_number: draftEntry.question_number,
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
        source,
      },
      {
        onMeta: (meta) => {
<<<<<<< HEAD
          if (meta.question) answerEntry.question = meta.question;
          if (meta.model) answerEntry.modelUsed = meta.model;
          scheduleActiveStageRender();
        },
        onReasoning: ({ text }) => {
          answerEntry.reasoningText += text;
          scheduleActiveStageRender();
        },
        onDelta: ({ text }) => {
          answerEntry.answerText += text;
          scheduleActiveStageRender();
        },
        onSaved: (saved) => {
          answerEntry.streaming = false;
          answerEntry.latencyMs = saved.latency_ms;
          answerEntry.answerText = saved.answer_text;
          answerEntry.modelUsed = saved.model_used;
          answerEntry.question = saved.question;
          renderActiveAnswerStage();
=======
          draftEntry.model_used = meta.model || draftEntry.model_used;
          draftEntry.question = meta.question || draftEntry.question;
          draftEntry.question_number = meta.question_number || draftEntry.question_number;
          draftEntry.keywords = meta.keywords || [];
          if (state.activeAnswerIndex === activeIdx && card) {
            card.setMeta(meta);
          }
        },
        onReasoning: ({ text }) => {
          draftEntry.reasoning_text += text;
          if (state.activeAnswerIndex === activeIdx && card) {
            card.appendReasoning(text);
          }
        },
        onDelta: ({ text }) => {
          draftEntry.answer_text += text;
          if (state.activeAnswerIndex === activeIdx && card) {
            card.appendAnswer(text);
          }
        },
        onSaved: (saved) => {
          state.answers[activeIdx] = { ...saved, _streaming: false };
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
          if (state.activeInterview) {
            state.activeInterview.answers = [saved, ...(state.activeInterview.answers || [])];
          }
          if (state.activeAnswerIndex === activeIdx && card) {
            card.finish({
              latencyMs: saved.latency_ms,
              answerText: saved.answer_text,
              keywords: saved.keywords || [],
            });
          }
          updatePaginationBar();
        },
        onError: ({ detail }) => {
<<<<<<< HEAD
          answerEntry.streaming = false;
          answerEntry.errorMsg = detail || "Answer generation failed.";
          renderActiveAnswerStage();
          showToast(answerEntry.errorMsg, true);
=======
          draftEntry._streaming = false;
          if (state.activeAnswerIndex === activeIdx && card) {
            card.fail(detail || "Answer generation failed.");
          }
          showToast(detail || "Answer generation failed.", true);
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
        },
      },
      abortController.signal
    );
  } catch (err) {
    if (err.name !== "AbortError") {
<<<<<<< HEAD
      answerEntry.streaming = false;
      answerEntry.errorMsg = err.message || "Connection interrupted.";
      renderActiveAnswerStage();
      showToast(answerEntry.errorMsg, true);
=======
      draftEntry._streaming = false;
      if (state.activeAnswerIndex === activeIdx && card) {
        card.fail(err.message || "Connection interrupted.");
      }
      showToast(err.message || "Failed to generate answer.", true);
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
    }
  } finally {
    if (state.activeAbortController === abortController) {
      state.activeAbortController = null;
    }
    answerEntry.streaming = false;
    els.createAnswerBtn.disabled = false;
    els.searchQuestionBtn.disabled = false;
  }
}

els.createAnswerBtn.addEventListener("click", () => generateAnswer("transcript"));
els.searchQuestionBtn.addEventListener("click", () => generateAnswer("question"));
els.questionBox.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && els.questionBox.value.trim().length >= 2) {
    e.preventDefault();
    generateAnswer("question");
  }
});

// =========================================================
// Saved Session History Drawer (On-Demand Only)
// =========================================================

async function loadHistoryList(query = "") {
  els.historyList.innerHTML = `<p style="color:#8f9bb8;font-size:13px;">Loading sessions...</p>`;
  try {
    const qs = query ? `?q=${encodeURIComponent(query)}` : "";
    const items = await apiFetch(`/api/interviews${qs}`);
    els.historyList.innerHTML = "";

    if (!items.length) {
      els.historyList.innerHTML = `<p style="color:#8f9bb8;font-size:13px;">No saved interview sessions yet.</p>`;
      return;
    }

    for (const item of items) {
      const card = document.createElement("div");
      const isCurrent = state.activeInterview?.id === item.id;
      card.className = `history-item${isCurrent ? " active" : ""}`;
      const dateLabel = new Date(item.updated_at).toLocaleString();

      card.innerHTML = `
        <div class="history-item-top">
          <span class="history-item-title">${escapeText(item.full_name)} • ${escapeText(item.company)}</span>
          <span class="mode-badge ultrafast">${escapeText(item.interview_round)}</span>
        </div>
        <div class="history-item-meta">
          Attended by ${escapeText(item.attended_by)} • ${formatMMSS(item.duration_seconds)} • ${item.answer_count} answers • ${dateLabel}
        </div>
        ${
          item.transcript_preview
            ? `<div class="history-item-preview">${escapeText(item.transcript_preview)}</div>`
            : ""
        }
        <div class="history-item-actions">
          <button type="button" class="history-btn open-btn">${isCurrent ? "Active" : "Open"}</button>
          <button type="button" class="history-btn export-btn">Export .txt</button>
          <button type="button" class="history-btn danger delete-btn">Delete</button>
        </div>
      `;

      card.querySelector(".open-btn").addEventListener("click", async () => {
        try {
          const detail = await apiFetch(`/api/interviews/${item.id}`);
          applyInterviewSession(detail, { includeAnswers: true });
          els.historyDrawerBackdrop.classList.add("hidden");
        } catch (err) {
          showToast(err.message, true);
        }
      });

      card.querySelector(".export-btn").addEventListener("click", async () => {
<<<<<<< HEAD
        try {
          const txt = await apiFetch(`/api/interviews/${item.id}/export`);
          triggerTextDownload(txt, `interview_${item.full_name}_${item.company}_${item.interview_round}.txt`);
        } catch (err) {
          showToast(err.message, true);
        }
=======
        await downloadSessionExport(item);
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
      });

      card.querySelector(".delete-btn").addEventListener("click", async () => {
        try {
          await apiFetch(`/api/interviews/${item.id}`, { method: "DELETE" });
          if (state.activeInterview?.id === item.id) {
<<<<<<< HEAD
            resetWorkspaceView();
=======
            resetWorkspaceState();
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
          }
          await loadHistoryList(els.historySearchInput.value.trim());
          showToast("Session deleted");
        } catch (err) {
          showToast(err.message, true);
        }
      });

      els.historyList.appendChild(card);
    }
  } catch (err) {
    els.historyList.innerHTML = `<p style="color:#ff8a90;font-size:13px;">${escapeText(err.message)}</p>`;
  }
}

els.openHistoryBtn.addEventListener("click", () => {
  els.historyDrawerBackdrop.classList.remove("hidden");
  loadHistoryList(els.historySearchInput.value.trim());
});

els.closeHistoryBtn.addEventListener("click", () => {
  els.historyDrawerBackdrop.classList.add("hidden");
});

els.historyDrawerBackdrop.addEventListener("click", (e) => {
  if (e.target === els.historyDrawerBackdrop) {
    els.historyDrawerBackdrop.classList.add("hidden");
  }
});

let historySearchTimeout = null;
els.historySearchInput.addEventListener("input", () => {
  clearTimeout(historySearchTimeout);
  historySearchTimeout = setTimeout(() => {
    loadHistoryList(els.historySearchInput.value.trim());
  }, 220);
});

// =========================================================
// Bootstrap
// =========================================================

async function initApp() {
  syncToolbarUI();
  renderTranscriptDisplay();
  try {
    const cfg = await apiFetch("/api/auth/config");
    els.demoLoginWrap.classList.toggle("hidden", !cfg?.allow_demo_login);
  } catch {
    // ignore
  }

  if (!getToken()) {
    els.loginOverlay.classList.remove("hidden");
    return;
  }

  try {
    state.user = await apiFetch("/api/auth/me");
    // Always open cleanly into Start Interview without reloading prior history
    resetWorkspaceView();
    openStartInterviewModal();
  } catch {
    setToken("");
    els.loginOverlay.classList.remove("hidden");
  }
}

initApp();
