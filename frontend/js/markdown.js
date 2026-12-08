/**
 * XSS-safe Markdown renderer with yellow keyword highlighting, subheadings,
 * ordered list continuation, and fenced code blocks.
 */

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInline(raw) {
  let text = escapeHtml(raw);
  text = text.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return text;
}

/**
 * Highlight technical terms, metrics, acronyms, and key phrases inside a plain question string
 * so the Question bullet visually pops in warm yellow just like the reference screenshot.
 */
export function renderHighlightedQuestionHtml(questionText) {
  const clean = String(questionText || "").trim();
  if (!clean) return "";

  if (clean.includes("**")) {
    return formatInline(clean);
  }

  const escaped = escapeHtml(clean);
  const stopWords = new Set([
    "what", "when", "where", "which", "would", "could", "should", "about", "explain",
    "describe", "tell", "please", "with", "from", "your", "have", "that", "this",
    "also", "they", "them", "then", "into", "were", "been", "does", "interviewer",
    "candidate", "question", "scenario", "suppose", "imagine", "how", "why",
  ]);

  // Highlight quoted phrases, numbers/units, CamelCase/acronyms, or hyphenated/tech tokens
  return escaped.replace(
    /(`[^`]+`|"[^"]+"|\b(?:[A-Z][a-zA-Z0-9.+#/-]{1,}|[A-Z]{2,}[0-9]*|\d+(?:ms|s|x|%|k|m|gb|mb)?|[a-z]+-[a-z0-9-]+)\b)/g,
    (match) => {
      const lower = match.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!lower || stopWords.has(lower) || match.length <= 1) {
        return match;
      }
      return `<strong>${match}</strong>`;
    }
  );
}

function renderTextSegment(segment) {
  const lines = segment.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      out.push("</ul>");
      inUl = false;
    }
    if (inOl) {
      out.push("</ol>");
      inOl = false;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeLists();
      continue;
    }

    const hr = trimmed.match(/^(-{3,}|\*{3,})$/);
    if (hr) {
      closeLists();
      out.push("<hr />");
      continue;
    }

    const h3 = trimmed.match(/^###\s+(.+)$/);
    if (h3) {
      closeLists();
      out.push(`<h3>${formatInline(h3[1])}</h3>`);
      continue;
    }
    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      closeLists();
      out.push(`<h2>${formatInline(h2[1])}</h2>`);
      continue;
    }
    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      closeLists();
      out.push(`<h1>${formatInline(h1[1])}</h1>`);
      continue;
    }

    const ul = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ul) {
      if (inOl) {
        out.push("</ol>");
        inOl = false;
      }
      if (!inUl) {
        out.push("<ul>");
        inUl = true;
      }
      out.push(`<li>${formatInline(ul[1])}</li>`);
      continue;
    }

    const ol = trimmed.match(/^(\d+)\.\s+(.+)$/);
    if (ol) {
      if (inUl) {
        out.push("</ul>");
        inUl = false;
      }
      if (!inOl) {
        const startNum = parseInt(ol[1], 10);
        out.push(startNum > 1 ? `<ol start="${startNum}">` : "<ol>");
        inOl = true;
      }
      out.push(`<li>${formatInline(ol[2])}</li>`);
      continue;
    }

    closeLists();
    // Standalone bold line becomes a crisp yellow spoken subheading
    if (/^\*\*[^*]+\*\*[:.]?$/.test(trimmed)) {
      out.push(`<p class="spoken-subheading">${formatInline(trimmed)}</p>`);
    } else {
      out.push(`<p>${formatInline(trimmed)}</p>`);
    }
  }

  closeLists();
  return out.join("");
}

export function renderMarkdown(markdownText) {
  const source = String(markdownText || "").replace(/【\d+†[^】]*】/g, "");
  if (!source.trim()) return "";

  const fenceRegex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  const parts = [];
  let lastIndex = 0;
  let match;

  while ((match = fenceRegex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      parts.push(renderTextSegment(source.slice(lastIndex, match.index)));
    }
    const lang = escapeHtml(match[1] || "code");
    const code = escapeHtml(match[2].replace(/\n$/, ""));
    parts.push(
      `<div class="code-block-wrap">` +
        `<div class="code-block-bar"><span>${lang}</span><button type="button" class="copy-btn code-copy-btn">Copy</button></div>` +
        `<pre><code>${code}</code></pre>` +
      `</div>`
    );
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < source.length) {
    parts.push(renderTextSegment(source.slice(lastIndex)));
  }

  return parts.join("");
}
