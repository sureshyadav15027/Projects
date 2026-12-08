import { apiFetch, getToken, setToken, streamAnswerSSE } from "./api.js";
import { AudioCaptureManager } from "./audio.js";
import { renderMarkdown } from "./markdown.js";

const ACTIVE_SESSION_KEY = "ilc_active_interview_id";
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
  pendingUploads: 0,
};

// DOM References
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
  clearTranscriptBtn: document.getElementById("clearTranscriptBtn"),
  createAnswerBtn: document.getElementById("createAnswerBtn"),
  questionBox: document.getElementById("questionBox"),
  searchQuestionBtn: document.getElementById("searchQuestionBtn"),

  sessionContextPills: document.getElementById("sessionContextPills"),
  answersFeed: document.getElementById("answersFeed"),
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
  setTimeout(() => {
    toast.remove();
  }, 4200);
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
    .replace(/>/g, "&gt;");
}

// =========================================================
// Audio Capture & Transcription
// =========================================================

let inFlightTranscriptions = 0;

function updateTranscribingIndicator() {
  els.transcribingIndicator.classList.toggle("hidden", inFlightTranscriptions <= 0);
}

const audioManager = new AudioCaptureManager({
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

async function onSignedIn(authData) {
  setToken(authData.access_token);
  state.user = authData.user;
  els.loginOverlay.classList.add("hidden");
  els.authPassword.value = "";

  // Open Start Interview modal right after login unless resuming saved session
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
  openStartInterviewModal();
}

els.logoutBtn.addEventListener("click", async () => {
  await persistSessionState();
  audioManager.stopAll();
  stopTimerLoop();
  setToken("");
  localStorage.removeItem(ACTIVE_SESSION_KEY);
  state.user = null;
  state.activeInterview = null;
  state.elapsedSeconds = 0;
  els.transcriptBox.value = "";
  els.questionBox.value = "";
  els.answersFeed.innerHTML = "";
  els.sessionContextPills.innerHTML = "";
  els.uploadCountBadge.classList.add("hidden");
  els.startInterviewOverlay.classList.add("hidden");
  els.historyDrawerBackdrop.classList.add("hidden");
  syncTimerUI();
  els.loginOverlay.classList.remove("hidden");
});

// =========================================================
// Start Interview Modal (Images 1 & 3)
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
    applyInterviewSession(detail);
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
  applyInterviewSession(detail);
  return detail;
}

function applyInterviewSession(detail) {
  audioManager.stopAll();
  stopTimerLoop();
  state.activeInterview = detail;
  state.elapsedSeconds = detail.duration_seconds || 0;
  localStorage.setItem(ACTIVE_SESSION_KEY, detail.id);

  els.transcriptBox.value = detail.transcript || "";
  els.questionBox.value = "";
  syncTimerUI();
  renderContextPills();
  renderSavedAnswers(detail.answers || []);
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
        transcript: els.transcriptBox.value,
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

els.transcriptBox.addEventListener("input", scheduleSessionSync);

els.clearTranscriptBtn.addEventListener("click", async () => {
  els.transcriptBox.value = "";
  if (state.activeInterview) {
    state.activeInterview.transcript = "";
    await persistSessionState();
  }
});

// =========================================================
// Toolbar Buttons (Start/Timer, Upload, Mode, Screen Audio)
// =========================================================

els.startTimerBtn.addEventListener("click", async () => {
  if (!state.activeInterview) {
    await ensureActiveSession();
  }
  if (state.isRecording) {
    audioManager.stopRecording();
    await persistSessionState();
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
// Answer Generation & Streaming Cards
// =========================================================

function renderSavedAnswers(answers) {
  els.answersFeed.innerHTML = "";
  for (const ans of answers) {
    const card = buildAnswerCard({
      question: ans.question,
      mode: ans.mode,
      modelUsed: ans.model_used,
      latencyMs: ans.latency_ms,
      reasoningText: ans.reasoning_text,
      answerText: ans.answer_text,
      streaming: false,
    });
    els.answersFeed.appendChild(card.root);
  }
}

function buildAnswerCard({
  question,
  mode,
  modelUsed = "",
  latencyMs = null,
  reasoningText = "",
  answerText = "",
  streaming = true,
}) {
  const root = document.createElement("article");
  root.className = "answer-card";

  const modeClass = mode.toLowerCase();
  root.innerHTML = `
    <div class="answer-card-header">
      <h3 class="answer-question-title">${escapeText(question)}</h3>
      <div class="answer-meta-row">
        <span class="mode-badge ${modeClass}">${escapeText(mode)}</span>
        <span class="meta-pill model-pill">${escapeText(modelUsed || "Groq")}</span>
        <span class="meta-pill latency-pill ${latencyMs === null ? "hidden" : ""}">${latencyMs ?? 0} ms</span>
        <button type="button" class="copy-btn answer-copy-btn">Copy</button>
      </div>
    </div>
    <details class="reasoning-details ${reasoningText ? "" : "hidden"}">
      <summary>Reasoning Trace</summary>
      <div class="reasoning-body">${escapeText(reasoningText)}</div>
    </details>
    <div class="answer-markdown ${streaming ? "streaming-cursor" : ""}"></div>
  `;

  const titleEl = root.querySelector(".answer-question-title");
  const modelEl = root.querySelector(".model-pill");
  const latencyEl = root.querySelector(".latency-pill");
  const reasoningDetails = root.querySelector(".reasoning-details");
  const reasoningBody = root.querySelector(".reasoning-body");
  const markdownEl = root.querySelector(".answer-markdown");
  const copyBtn = root.querySelector(".answer-copy-btn");

  let rawAnswer = answerText;
  let rawReasoning = reasoningText;

  const paintAnswer = () => {
    markdownEl.innerHTML = renderMarkdown(rawAnswer);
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
  }

  copyBtn.addEventListener("click", () => {
    navigator.clipboard.writeText(rawAnswer);
    copyBtn.textContent = "Copied";
    setTimeout(() => {
      copyBtn.textContent = "Copy";
    }, 1400);
  });

  return {
    root,
    setMeta({ question: q, model }) {
      if (q) titleEl.textContent = q;
      if (model) modelEl.textContent = model;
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
    finish({ latencyMs: ms, answerText: finalAnswer }) {
      markdownEl.classList.remove("streaming-cursor");
      if (finalAnswer) {
        rawAnswer = finalAnswer;
        paintAnswer();
      }
      if (typeof ms === "number") {
        latencyEl.textContent = `${ms} ms`;
        latencyEl.classList.remove("hidden");
      }
    },
    fail(errMsg) {
      markdownEl.classList.remove("streaming-cursor");
      markdownEl.innerHTML = `<p style="color:#ff8a90;">${escapeText(errMsg)}</p>`;
    },
  };
}

async function generateAnswer(source) {
  const transcript = els.transcriptBox.value.trim();
  const question = els.questionBox.value.trim();

  if (source === "question" && !question && !transcript) {
    showToast("Type or paste a question first.", true);
    els.questionBox.focus();
    return;
  }
  if (!transcript && !question) {
    showToast("Speak, capture audio, or type a question before creating an answer.", true);
    return;
  }

  if (state.activeAbortController) {
    state.activeAbortController.abort();
  }
  const abortController = new AbortController();
  state.activeAbortController = abortController;

  const session = await ensureActiveSession();
  const mode = els.modeSelect.value || "Ultrafast";
  const initialLabel = question || "Analyzing live interview transcript...";

  const card = buildAnswerCard({
    question: initialLabel,
    mode,
    streaming: true,
  });
  els.answersFeed.prepend(card.root);

  els.createAnswerBtn.disabled = true;
  els.searchQuestionBtn.disabled = true;

  try {
    await streamAnswerSSE(
      {
        interview_id: session.id,
        mode,
        transcript: els.transcriptBox.value,
        question: els.questionBox.value,
        source,
      },
      {
        onMeta: (meta) => card.setMeta(meta),
        onReasoning: ({ text }) => card.appendReasoning(text),
        onDelta: ({ text }) => card.appendAnswer(text),
        onSaved: (saved) => {
          card.finish({ latencyMs: saved.latency_ms, answerText: saved.answer_text });
          if (state.activeInterview) {
            state.activeInterview.answers = [saved, ...(state.activeInterview.answers || [])];
          }
        },
        onError: ({ detail }) => {
          card.fail(detail || "Answer generation failed.");
          showToast(detail || "Answer generation failed.", true);
        },
      },
      abortController.signal
    );
  } catch (err) {
    if (err.name !== "AbortError") {
      card.fail(err.message || "Connection interrupted.");
      showToast(err.message || "Failed to generate answer.", true);
    }
  } finally {
    if (state.activeAbortController === abortController) {
      state.activeAbortController = null;
    }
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
// Saved Session History Drawer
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
          applyInterviewSession(detail);
          els.historyDrawerBackdrop.classList.add("hidden");
        } catch (err) {
          showToast(err.message, true);
        }
      });

      card.querySelector(".export-btn").addEventListener("click", async () => {
        try {
          const txt = await apiFetch(`/api/interviews/${item.id}/export`);
          const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `interview_${item.full_name}_${item.company}_${item.interview_round}.txt`;
          a.click();
          URL.revokeObjectURL(url);
        } catch (err) {
          showToast(err.message, true);
        }
      });

      card.querySelector(".delete-btn").addEventListener("click", async () => {
        try {
          await apiFetch(`/api/interviews/${item.id}`, { method: "DELETE" });
          if (state.activeInterview?.id === item.id) {
            state.activeInterview = null;
            localStorage.removeItem(ACTIVE_SESSION_KEY);
            els.transcriptBox.value = "";
            els.answersFeed.innerHTML = "";
            renderContextPills();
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
    openStartInterviewModal();
  } catch {
    setToken("");
    els.loginOverlay.classList.remove("hidden");
  }
}

initApp();
