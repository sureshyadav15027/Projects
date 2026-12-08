# Interview Live Copilot

Real-time AI Interview Copilot built with **FastAPI**, **Groq Cloud (Ultrafast / Reasoning / Research + Whisper STT)**, **SQLite**, and a clean dark-navy single-page web UI.

## Features

- **Authentication & Session Isolation**: Sign In / Create Account (plus optional Local Operator quick sign-in) with PBKDF2-SHA256 password hashing and HS256 JWT tokens.
- **Start Interview Modal**: Collects `Full Name*`, `Attended By*`, `Company*`, and `Interview Round*` (`L1`, `L2`, `L3`, `L4`, `HR`) with field validation.
- **Live Audio Transcription (`Start` & Monitor Audio)**:
  - `Start` toggles live `MM:SS` recording timer and captures microphone audio with silence-gated 16kHz mono PCM WAV encoding sent to Groq Whisper (`whisper-large-v3-turbo`).
  - **Screen / Tab Audio button** captures Zoom / Google Meet / Teams browser tab audio via `getDisplayMedia`.
- **Context Upload (Dashed Upload Icon)**: Upload `.pdf`, `.docx`, `.txt`, or `.md` resumes and job descriptions to personalize AI answers.
- **Three Groq Copilot Modes**:
  - `Ultrafast`: Concise, low-latency speakable talking points.
  - `Reasoning`: Deep technical/architectural or STAR breakdown with collapsible reasoning trace.
  - `Research`: Comprehensive answer with company/round alignment and built-in search support when available.
- **Live Streaming & History**: SSE token streaming into the right pane, `Clear Transcript`, `Create Answer`, optional question box with search button (`🔍`), and a Session History drawer with search, `.txt` export, and delete.

## Quick Start

1. Configure `.env` (already initialized if copied from existing config):
   ```env
   GROQ_API_KEY=gsk_...
   ```
2. Install dependencies if needed:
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
