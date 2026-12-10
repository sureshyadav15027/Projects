# Interview Live Copilot

Real-time AI Interview Copilot built with **FastAPI**, **Groq Cloud (Ultrafast / Reasoning / Research + Whisper STT)**, **SQLite**, and a dark-navy single-page web UI.

## Features

- **Authentication & Session Isolation**: Sign In / Create Account (plus optional Local Operator quick sign-in) with PBKDF2-SHA256 password hashing and HS256 JWT tokens.
- **Start Interview & Timer Gating**: Clicking `Start` opens the interview modal (`Full Name*`, `Attended By*`, `Company*`, `Interview Round*`: `L1`, `L2`, `L3`, `L4`, `HR`) and starts the live `MM:SS` timer before unlocking upload and screen sharing.
- **Live Screen-Audio Transcription**:
  - **Screen / Tab Audio button** opens the "Before you share" guide and captures system/meeting audio via `getDisplayMedia`, encoding silence-gated 16kHz mono PCM WAV chunks sent to Groq Whisper (`whisper-large-v3-turbo`).
  - Supports pause/resume without re-opening the share picker.
- **Context Upload & Hybrid Retrieval**: Upload `.pdf`, `.docx`, `.txt`, or `.md` resumes and job descriptions with a `Show` / `Hide` full-text preview toggle; hybrid retrieval (BM25 + char/word n-gram TF-IDF cosine with RRF, 1000-char chunks / 200-char overlap) surfaces relevant context and highlights key terms in yellow.
- **Three Groq Copilot Modes**:
  - `Ultrafast`: Concise, low-latency speakable talking points.
  - `Reasoning`: Deep technical/architectural or STAR breakdown with collapsible reasoning trace.
  - `Research`: Comprehensive answer with company/round alignment and built-in search support when available.
- **Numbered Q&A, Pagination & History**: Numbered transcript (`Q1:`, `Q2:`, ...), SSE token streaming, `◀` / `▶` answer pagination (`Answer X of Y`), and a Session History drawer with search, `.txt` export, and delete.

## Quick Start

1. Configure `.env` (copy from `.env.example`):
   ```env
   GROQ_API_KEY=gsk_...
   ```
2. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
3. Run the application:
   ```bash
   python run.py
   ```
4. Open `http://127.0.0.1:8000` in your browser.

## Running Tests

```bash
pytest -v
```
