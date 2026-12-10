/**
 * Lightweight, XSS-safe Markdown renderer with fenced code blocks,
 * inline formatting, and yellow hybrid-retrieval keyword highlighting.
 */

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatInline(raw) {
  let text = escapeHtml(raw);
  // Inline code first
  text = text.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
  // Bold
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // Italic
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return text;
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

    const hr = trimmed.match(/^(-{3,}|\*{3,})$/);
    if (hr) {
      closeLists();
      out.push("<hr />");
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
    // Short lead-in lines ending with ":" act as section headings (AnswerBox.js parity)
    if (
      trimmed.endsWith(":") &&
      trimmed.length <= 120 &&
      !trimmed.startsWith("Question:") &&
      !trimmed.startsWith("Answer:")
    ) {
      out.push(`<p class="lead-in-heading">${formatInline(trimmed)}</p>`);
      continue;
    }
    out.push(`<p>${formatInline(trimmed)}</p>`);
  }

  closeLists();
  return out.join("");
}

function buildKeywordRegex(keywords) {
  const cleaned = [];
  const seen = new Set();
  for (const raw of keywords || []) {
    const kw = String(raw || "").trim();
    if (kw.length < 2) continue;
    const low = kw.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    cleaned.push(kw);
  }
  if (!cleaned.length) return null;

  cleaned.sort((a, b) => b.length - a.length);
  const pattern = cleaned.map((kw) => escapeRegExp(kw)).join("|");
  try {
    return new RegExp(`(?<![A-Za-z0-9])(${pattern})(?![A-Za-z0-9])`, "gi");
  } catch {
    return new RegExp(`(${pattern})`, "gi");
  }
}

function applyKeywordHighlights(html, keywords) {
  const regex = buildKeywordRegex(keywords);
  if (!regex || typeof document === "undefined") return html;

  const container = document.createElement("div");
  container.innerHTML = html;

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent) continue;
    if (parent.closest("pre, code, mark, button")) continue;
    if (!node.nodeValue || !node.nodeValue.trim()) continue;
    textNodes.push(node);
  }

  for (const textNode of textNodes) {
    const value = textNode.nodeValue;
    regex.lastIndex = 0;
    if (!regex.test(value)) continue;

    regex.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0;
    let match;
    while ((match = regex.exec(value)) !== null) {
      if (match.index > last) {
        frag.appendChild(document.createTextNode(value.slice(last, match.index)));
      }
      const mark = document.createElement("mark");
      mark.className = "kw-highlight";
      mark.textContent = match[0];
      frag.appendChild(mark);
      last = regex.lastIndex;
    }
    if (last < value.length) {
      frag.appendChild(document.createTextNode(value.slice(last)));
    }
    textNode.parentNode.replaceChild(frag, textNode);
  }

  return container.innerHTML;
}

export function renderMarkdown(markdownText, keywords = []) {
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

  return applyKeywordHighlights(parts.join(""), keywords);
}
