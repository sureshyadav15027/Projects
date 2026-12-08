import { apiFetch, getToken, setToken, streamAnswerSSE } from "./api.js";
import { AudioCaptureManager } from "./audio.js";
import { renderHighlightedQuestionHtml, renderMarkdown } from "./markdown.js";

const MODE_KEY = "ilc_mode";

const state = {
  user: null,
  authTab: "login",
  activeInterview: null,
  elapsedSeconds: 0,
  timerHandle: null,
  isRecording: false,
  transcriptSaveTimer: null,
  activeAbortController: null,
  // Strict per-question isolation + full session transcript for Stop download
  archivedTranscript: "",
  lastAnsweredText: "",
  pendingClearOnNextSpeech: false,
  // Single-card pagination state (oldest -> newest; ◀ ▶ arrows navigate)
  answers: [],
  activeAnswerIndex: -1,
  interimCaption: "",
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

  startTimerBtn: document.getElementById("startTimerBtn"),
  startPlayIcon: document.getElementById("startPlayIcon"),
  startBtnLabel: document.getElementById("startBtnLabel"),
  uploadTriggerBtn: document.getElementById("uploadTriggerBtn"),
  uploadCountBadge: document.getElementById("uploadCountBadge"),
  fileInput: document.getElementById("fileInput"),
  modeSelect: document.getElementById("modeSelect"),
  screenAudioBtn: document.getElementById("screenAudioBtn"),
  logoutBtn: document.getElementById("logoutBtn"),

  transcriptBox: document.getElementById("transcriptBox"),
  transcribingIndicator: document.getElementById("transcribingIndicator"),
  transcribingText: document.getElementById("transcribingText"),
  clearTranscriptBtn: document.getElementById("clearTranscriptBtn"),
  createAnswerBtn: document.getElementById("createAnswerBtn"),
  questionBox: document.getElementById("questionBox"),
  searchQuestionBtn: document.getElementById("searchQuestionBtn"),

  sessionContextPills: document.getElementById("sessionContextPills"),
  answerStage: document.getElementById("answerStage"),
  prevAnswerBtn: document.getElementById("prevAnswerBtn"),
  nextAnswerBtn: document.getElementById("nextAnswerBtn"),
  answerMetaBar: document.getElementById("answerMetaBar"),
  answerStageBody: document.getElementById("answerStageBody"),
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
  const mins = Math.floor(s / 60);
  const secs = s % 60;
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
    syncTimerUI();
    els.screenAudioBtn.classList.toggle("active-source", hasScreenAudio);
  },
  onError: (msg) => showToast(msg, true),
});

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

function startTimerLoop() {
  if (state.timerHandle) return;
  state.timerHandle = setInterval(() => {
    state.elapsedSeconds += 1;
    if (state.isRecording) {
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

function syncTimerUI() {
  if (state.isRecording) {
    els.startTimerBtn.classList.add("recording");
    els.startPlayIcon.classList.add("hidden");
    els.startBtnLabel.textContent = formatMMSS(state.elapsedSeconds);
    startTimerLoop();
  } else {
    els.startTimerBtn.classList.remove("recording");
    els.startPlayIcon.classList.remove("hidden");
    els.startBtnLabel.textContent = "Start";
    stopTimerLoop();
  }
}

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

// =========================================================
// Auth Flow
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
  els.loginOverlay.classList.remove("hidden");
});

// =========================================================
// Start Interview Modal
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
    showToast(`Session started: ${detail.full_name} @ ${detail.company} (${detail.interview_round})`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.startInterviewSubmitBtn.disabled = false;
  }
});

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
  audioManager.stopAll();
  stopTimerLoop();
  state.activeInterview = detail;
  state.elapsedSeconds = detail.duration_seconds || 0;
  state.archivedTranscript = detail.transcript || "";
  state.lastAnsweredText = "";
  state.pendingClearOnNextSpeech = false;

  els.transcriptBox.value = detail.transcript || "";
  els.questionBox.value = "";
  syncTimerUI();
  renderContextPills();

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
}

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
  els.uploadTriggerBtn.title = docs.length
    ? `Uploaded: ${docs.map((d) => d.filename).join(", ")}`
    : "Upload Resume / Job Description (PDF, DOCX, TXT, MD)";

  for (const doc of docs) {
    const chip = document.createElement("span");
    chip.className = "ctx-chip doc-chip";
    chip.innerHTML = `<span>${escapeText(doc.filename)}</span>`;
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
  scheduleSessionSync();
});

els.clearTranscriptBtn.addEventListener("click", async () => {
  archiveSegment(els.transcriptBox.value);
  els.transcriptBox.value = "";
  state.lastAnsweredText = "";
  state.pendingClearOnNextSpeech = false;
  await persistSessionState();
});

// =========================================================
// Toolbar Buttons (Start/Stop+Download, Upload, Mode, Screen Audio)
// =========================================================

els.startTimerBtn.addEventListener("click", async () => {
  if (!state.activeInterview) {
    await ensureActiveSession();
  }
  if (state.isRecording) {
    audioManager.stopRecording();
    await waitForInFlightTranscriptions();
    await downloadCurrentTranscript();
    showToast("Stopped recording — transcript downloaded");
  } else {
    await audioManager.startRecording();
  }
});

els.screenAudioBtn.addEventListener("click", async () => {
  if (!state.activeInterview) {
    await ensureActiveSession();
  }
  const active = await audioManager.toggleScreenAudio();
  if (active) {
    showToast("Meeting tab / system audio connected");
  }
});

els.uploadTriggerBtn.addEventListener("click", () => {
  els.fileInput.click();
});

els.fileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  els.fileInput.value = "";
  if (!file) return;

  try {
    const session = await ensureActiveSession();
    const formData = new FormData();
    formData.append("file", file);
    showToast(`Uploading ${file.name}...`);
    const doc = await apiFetch(`/api/interviews/${session.id}/documents`, {
      method: "POST",
      body: formData,
    });
    session.documents = [doc, ...(session.documents || [])];
    renderContextPills();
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
  }

  if (state.activeAbortController) {
    state.activeAbortController.abort();
  }
  const abortController = new AbortController();
  state.activeAbortController = abortController;

  const session = await ensureActiveSession();
  const mode = els.modeSelect.value || "Ultrafast";
  const initialLabel = questionInput || currentTranscriptSegment || "Live Interview Question";

  const answerEntry = {
    question: initialLabel,
    mode,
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

  els.createAnswerBtn.disabled = true;
  els.searchQuestionBtn.disabled = true;

  try {
    await streamAnswerSSE(
      {
        interview_id: session.id,
        mode,
        transcript: currentTranscriptSegment,
        full_transcript: buildFullTranscript(),
        question: questionInput,
        source,
      },
      {
        onMeta: (meta) => {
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
          if (state.activeInterview) {
            state.activeInterview.answers = [saved, ...(state.activeInterview.answers || [])];
          }
        },
        onError: ({ detail }) => {
          answerEntry.streaming = false;
          answerEntry.errorMsg = detail || "Answer generation failed.";
          renderActiveAnswerStage();
          showToast(answerEntry.errorMsg, true);
        },
      },
      abortController.signal
    );
  } catch (err) {
    if (err.name !== "AbortError") {
      answerEntry.streaming = false;
      answerEntry.errorMsg = err.message || "Connection interrupted.";
      renderActiveAnswerStage();
      showToast(answerEntry.errorMsg, true);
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
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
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
        try {
          const txt = await apiFetch(`/api/interviews/${item.id}/export`);
          triggerTextDownload(txt, `interview_${item.full_name}_${item.company}_${item.interview_round}.txt`);
        } catch (err) {
          showToast(err.message, true);
        }
      });

      card.querySelector(".delete-btn").addEventListener("click", async () => {
        try {
          await apiFetch(`/api/interviews/${item.id}`, { method: "DELETE" });
          if (state.activeInterview?.id === item.id) {
            resetWorkspaceView();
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
