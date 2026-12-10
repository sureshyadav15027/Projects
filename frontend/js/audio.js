/**
 * Web Audio capture manager for System/Screen audio (getDisplayMedia).
 * Supports pause/resume without re-opening the browser share picker by
 * keeping the underlying MediaStream alive and disabling the video track.
 * Buffers speech segments using an RMS silence gate, downsamples to 16kHz mono PCM WAV,
 * and invokes onChunk(wavBlob) for Whisper transcription.
 */

const TARGET_SAMPLE_RATE = 16000;
const RMS_SPEECH_THRESHOLD = 0.008;
const SILENCE_FLUSH_MS = 650;
const MIN_SPEECH_MS = 750;
const MAX_CHUNK_MS = 5000;

function downsampleTo16k(floatSamples, sourceRate) {
  if (sourceRate === TARGET_SAMPLE_RATE) {
    return floatSamples;
  }
  const ratio = sourceRate / TARGET_SAMPLE_RATE;
  const outLength = Math.max(1, Math.round(floatSamples.length / ratio));
  const result = new Float32Array(outLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < floatSamples.length; i++) {
      accum += floatSamples[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function encodeWav16kMono(samples) {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export class AudioCaptureManager {
  constructor({ onChunk, onStateChange, onError }) {
    this.onChunk = onChunk;
    this.onStateChange = onStateChange;
    this.onError = onError;

    this.audioCtx = null;
    this.processor = null;
    this.silentGain = null;
    this.screenStream = null;
    this.screenSource = null;

    this.isRecording = false;
    this.buffers = [];
    this.totalSamples = 0;
    this.hasSpeech = false;
    this.lastSpeechAt = 0;
    this.chunkStartedAt = 0;
  }

  get hasScreenAudio() {
    return Boolean(this.screenStream);
  }

  _connectGraph() {
    if (!this.screenStream) return;
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new Ctx();
      this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
      this.silentGain = this.audioCtx.createGain();
      this.silentGain.gain.value = 0;

      this.processor.onaudioprocess = (event) => this._handleAudioFrame(event);
      this.processor.connect(this.silentGain);
      this.silentGain.connect(this.audioCtx.destination);

      const audioTracks = this.screenStream.getAudioTracks();
      const audioOnlyStream = new MediaStream(audioTracks);
      this.screenSource = this.audioCtx.createMediaStreamSource(audioOnlyStream);
      this.screenSource.connect(this.processor);
    }
    if (this.audioCtx.state === "suspended") {
      this.audioCtx.resume();
    }
  }

  _disconnectGraph() {
    if (this.screenSource) {
      try {
        this.screenSource.disconnect();
      } catch {
        // ignore
      }
      this.screenSource = null;
    }
    if (this.processor) {
      try {
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // ignore
      }
      this.silentGain = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  _handleAudioFrame(event) {
    if (!this.isRecording || !this.screenStream) return;

    const input = event.inputBuffer.getChannelData(0);
    let sumSquares = 0;
    for (let i = 0; i < input.length; i++) {
      sumSquares += input[i] * input[i];
    }
    const rms = Math.sqrt(sumSquares / input.length);
    const now = performance.now();

    if (this.buffers.length === 0) {
      this.chunkStartedAt = now;
    }

    this.buffers.push(new Float32Array(input));
    this.totalSamples += input.length;

    if (rms >= RMS_SPEECH_THRESHOLD) {
      this.hasSpeech = true;
      this.lastSpeechAt = now;
    }

    const elapsedChunk = now - this.chunkStartedAt;
    const silenceDuration = this.hasSpeech ? now - this.lastSpeechAt : 0;

    if (this.hasSpeech && elapsedChunk >= MIN_SPEECH_MS && silenceDuration >= SILENCE_FLUSH_MS) {
      this._flushChunk();
    } else if (elapsedChunk >= MAX_CHUNK_MS) {
      this._flushChunk();
    }
  }

  _flushChunk() {
    if (!this.buffers.length || !this.audioCtx) {
      this._resetBuffer();
      return;
    }

    if (!this.hasSpeech) {
      this._resetBuffer();
      return;
    }

    const merged = new Float32Array(this.totalSamples);
    let offset = 0;
    for (const chunk of this.buffers) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const sourceRate = this.audioCtx.sampleRate;
    this._resetBuffer();

    const resampled = downsampleTo16k(merged, sourceRate);
    if (resampled.length < TARGET_SAMPLE_RATE * 0.35) {
      return;
    }

    const wavBlob = encodeWav16kMono(resampled);
    if (this.onChunk) {
      this.onChunk(wavBlob);
    }
  }

  _resetBuffer() {
    this.buffers = [];
    this.totalSamples = 0;
    this.hasSpeech = false;
    this.lastSpeechAt = 0;
    this.chunkStartedAt = 0;
  }

  resumeTranscribing() {
    if (!this.screenStream) return false;
    this._connectGraph();
    this._resetBuffer();
    this.isRecording = true;
    this._notify();
    return true;
  }

  pauseTranscribing() {
    if (this.isRecording) {
      this._flushChunk();
    }
    this.isRecording = false;
    // Disconnect audio graph while keeping screenStream alive so resume needs no picker
    this._disconnectGraph();
    this._resetBuffer();
    this._notify();
  }

  async startScreenShare() {
    if (this.screenStream) {
      return this.resumeTranscribing();
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      if (this.onError) this.onError("Screen/System audio capture is not supported in this browser.");
      return false;
    }

    let stream = null;
    try {
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: "monitor" },
          audio: true,
          systemAudio: "include",
          selfBrowserSurface: "exclude",
        });
      } catch (constraintErr) {
        if (constraintErr?.name === "NotAllowedError") {
          throw constraintErr;
        }
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
      }

      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) {
        let surface = "monitor";
        try {
          const vt = stream.getVideoTracks()[0];
          surface = (vt && vt.getSettings && vt.getSettings().displaySurface) || "monitor";
        } catch {
          // default monitor hint
        }
        stream.getTracks().forEach((t) => t.stop());
        const checkbox = surface === "browser" ? '"Share tab audio"' : '"Also share system audio"';
        if (this.onError) {
          this.onError(`No audio shared — please re-share and tick ${checkbox} (bottom-left) before pressing Share.`);
        }
        return false;
      }

      // Keep video track alive (for persistent OS share) but disabled so frames aren't processed
      try {
        stream.getVideoTracks().forEach((t) => {
          t.enabled = false;
        });
      } catch {
        // ignore
      }

      this.screenStream = stream;
      const handleEnded = () => {
        this.stopScreenShare();
      };
      stream.getTracks().forEach((track) => {
        track.addEventListener("ended", handleEnded);
      });

      this._connectGraph();
      this._resetBuffer();
      this.isRecording = true;
      this._notify();
      return true;
    } catch (err) {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (err?.name !== "NotAllowedError" && this.onError) {
        this.onError("Unable to capture screen/system audio.");
      }
      return false;
    }
  }

  stopScreenShare() {
    if (this.isRecording) {
      this._flushChunk();
    }
    this.isRecording = false;
    this._disconnectGraph();
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => t.stop());
      this.screenStream = null;
    }
    this._resetBuffer();
    this._notify();
  }

  stopAll() {
    this.stopScreenShare();
  }

  _notify() {
    if (this.onStateChange) {
      this.onStateChange({
        isRecording: this.isRecording,
        hasScreenAudio: this.hasScreenAudio,
      });
    }
  }
}
