"""Hybrid retrieval (BM25 + char/word n-gram cosine with RRF) and keyword extraction."""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass
from typing import Iterable


_STOPWORDS = {
    "a", "about", "above", "after", "again", "against", "all", "am", "an", "and",
    "any", "are", "as", "at", "be", "because", "been", "before", "being", "below",
    "between", "both", "but", "by", "can", "could", "did", "do", "does", "doing",
    "down", "during", "each", "few", "for", "from", "further", "had", "has", "have",
    "having", "he", "her", "here", "hers", "herself", "him", "himself", "his", "how",
    "i", "if", "in", "into", "is", "it", "its", "itself", "just", "me", "more",
    "most", "my", "myself", "no", "nor", "not", "now", "of", "off", "on", "once",
    "only", "or", "other", "our", "ours", "ourselves", "out", "over", "own", "same",
    "she", "should", "so", "some", "such", "than", "that", "the", "their", "theirs",
    "them", "themselves", "then", "there", "these", "they", "this", "those", "through",
    "to", "too", "under", "until", "up", "very", "was", "we", "were", "what", "when",
    "where", "which", "while", "who", "whom", "why", "will", "with", "would", "you",
    "your", "yours", "yourself", "yourselves", "able", "going", "particular",
    "actually", "basically", "really", "thing", "things", "something", "anything",
    "tell", "explain", "describe", "question", "answer", "provide", "response",
    "using", "used", "use", "make", "take", "get", "give", "know", "think", "want",
    "need", "needed", "present", "relevant", "recruiter", "asked", "interviewer",
    "candidate", "approach", "simple", "example", "please", "like", "also", "well",
    "even", "still", "much", "many", "way", "right", "first", "next", "last",
}

_ORDINAL_MAP = {
    "first": "1st",
    "second": "2nd",
    "third": "3rd",
    "fourth": "4th",
    "fifth": "5th",
    "sixth": "6th",
    "seventh": "7th",
    "eighth": "8th",
    "ninth": "9th",
    "tenth": "10th",
    "twentieth": "20th",
    "thirtieth": "30th",
    "fortieth": "40th",
    "fiftieth": "50th",
    "sixtieth": "60th",
    "seventieth": "70th",
    "eightieth": "80th",
    "ninetieth": "90th",
    "hundredth": "100th",
}

_TOKEN_RE = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_+#.-]*")
_Q_BLOCK_RE = re.compile(r"(?:^|\n)(Q\d+:\s*[\s\S]*?)(?=\nQ\d+:|$)")


@dataclass
class RetrievalChunk:
    """A retrievable unit from uploaded documents, transcript turns, or prior Q&A."""

    source: str
    text: str
    kind: str  # document | memory | transcript


@dataclass
class RetrievedResult:
    """Ranked retrieval result with hybrid fusion score and matched terms."""

    source: str
    text: str
    kind: str
    score: float
    matched_terms: list[str]


@dataclass
class HybridRetrievalOutput:
    """Retrieved context chunks and salient keywords for prompt grounding and UI highlighting."""

    chunks: list[RetrievedResult]
    keywords: list[str]


def _normalize_token(tok: str) -> str:
    low = tok.lower().strip(".,:;!?()[]{}\"'`")
    return _ORDINAL_MAP.get(low, low)


def tokenize(text: str, *, remove_stopwords: bool = True) -> list[str]:
    """Extract normalized alphanumeric/technical tokens from text."""
    out: list[str] = []
    for raw in _TOKEN_RE.findall(text or ""):
        norm = _normalize_token(raw)
        if not norm or len(norm) <= 1:
            continue
        if remove_stopwords and norm in _STOPWORDS:
            continue
        out.append(norm)
    return out


def _char_ngrams(text: str, n_min: int = 3, n_max: int = 4) -> list[str]:
    cleaned = re.sub(r"\s+", " ", (text or "").lower()).strip()
    if len(cleaned) < n_min:
        return [cleaned] if cleaned else []
    grams: list[str] = []
    for n in range(n_min, n_max + 1):
        for i in range(0, len(cleaned) - n + 1):
            gram = cleaned[i : i + n]
            if gram.strip():
                grams.append(f"c_{gram}")
    return grams


DEFAULT_CHUNK_SIZE = 1000
DEFAULT_CHUNK_OVERLAP = 200


def _chunk_text(
    text: str,
    source: str,
    kind: str,
    chunk_chars: int = DEFAULT_CHUNK_SIZE,
    overlap: int = DEFAULT_CHUNK_OVERLAP,
) -> list[RetrievalChunk]:
    clean = (text or "").strip()
    if not clean:
        return []
    if len(clean) <= chunk_chars:
        return [RetrievalChunk(source=source, text=clean, kind=kind)]

    chunks: list[RetrievalChunk] = []
    start = 0
    while start < len(clean):
        end = min(len(clean), start + chunk_chars)
        if end < len(clean):
            split_at = max(clean.rfind("\n", start, end), clean.rfind(". ", start, end))
            if split_at > start + chunk_chars // 2:
                end = split_at + 1
        piece = clean[start:end].strip()
        if piece:
            chunks.append(RetrievalChunk(source=source, text=piece, kind=kind))
        if end >= len(clean):
            break
        start = max(end - overlap, start + 1)
    return chunks


def build_corpus_chunks(
    *,
    documents: Iterable[tuple[str, str]],
    recent_qa: Iterable[tuple[str, str]],
    transcript: str,
) -> list[RetrievalChunk]:
    """Build unified chunks across uploaded documents, conversational Q&A memory, and transcript turns."""
    corpus: list[RetrievalChunk] = []

    for filename, content in documents:
        corpus.extend(_chunk_text(content, source=f"Document: {filename}", kind="document"))

    for idx, (prev_q, prev_a) in enumerate(recent_qa, start=1):
        q_clean = (prev_q or "").strip()
        a_clean = (prev_a or "").strip()
        if q_clean or a_clean:
            combined = f"Q: {q_clean}\nA: {a_clean}"
            corpus.extend(_chunk_text(combined, source=f"Memory Turn {idx}", kind="memory"))

    for match in _Q_BLOCK_RE.finditer(transcript or ""):
        block = match.group(1).strip()
        if block:
            label = block.split(":", 1)[0].strip()
            corpus.extend(_chunk_text(block, source=f"Transcript {label}", kind="transcript"))

    return corpus


def _bm25_scores(query_tokens: list[str], docs_tokens: list[list[str]]) -> list[float]:
    if not docs_tokens or not query_tokens:
        return [0.0] * len(docs_tokens)

    n_docs = len(docs_tokens)
    avgdl = sum(len(d) for d in docs_tokens) / max(1, n_docs)
    k1 = 1.5
    b = 0.75

    df: Counter[str] = Counter()
    for doc in docs_tokens:
        for tok in set(doc):
            df[tok] += 1

    scores: list[float] = []
    q_unique = list(dict.fromkeys(query_tokens))
    for doc in docs_tokens:
        dl = len(doc)
        tf_map = Counter(doc)
        score = 0.0
        for qt in q_unique:
            tf = tf_map.get(qt, 0)
            if tf == 0:
                continue
            n_q = df.get(qt, 0)
            idf = math.log(1.0 + (n_docs - n_q + 0.5) / (n_q + 0.5))
            denom = tf + k1 * (1.0 - b + b * (dl / max(1.0, avgdl)))
            score += idf * (tf * (k1 + 1.0)) / max(1e-9, denom)
        scores.append(score)
    return scores


def _tfidf_cosine_scores(query_text: str, docs_texts: list[str]) -> list[float]:
    if not docs_texts:
        return []

    def featurize(txt: str) -> Counter[str]:
        words = tokenize(txt, remove_stopwords=True)
        bigrams = [f"{words[i]}_{words[i + 1]}" for i in range(len(words) - 1)]
        cgrams = _char_ngrams(txt, 3, 4)
        return Counter(words + bigrams + cgrams)

    doc_vecs = [featurize(t) for t in docs_texts]
    q_vec = featurize(query_text)
    if not q_vec:
        return [0.0] * len(docs_texts)

    n_docs = len(doc_vecs) + 1
    df: Counter[str] = Counter(q_vec.keys())
    for dv in doc_vecs:
        for term in dv.keys():
            df[term] += 1

    def to_weighted(vec: Counter[str]) -> dict[str, float]:
        weighted: dict[str, float] = {}
        for term, cnt in vec.items():
            idf = math.log((n_docs + 1.0) / (df[term] + 1.0)) + 1.0
            weighted[term] = (1.0 + math.log(cnt)) * idf
        return weighted

    def norm(w: dict[str, float]) -> float:
        return math.sqrt(sum(v * v for v in w.values())) or 1.0

    qw = to_weighted(q_vec)
    qn = norm(qw)
    scores: list[float] = []
    for dv in doc_vecs:
        dw = to_weighted(dv)
        dn = norm(dw)
        dot = sum(qw[t] * dw[t] for t in qw if t in dw)
        scores.append(dot / (qn * dn))
    return scores


_SEMANTIC_CONCEPTS: dict[str, tuple[str, ...]] = {
    "caching": ("redis", "memcached", "cache", "cache-aside", "ttl", "in-memory"),
    "database": ("sql", "postgres", "postgresql", "mysql", "sqlite", "nosql", "mongodb", "dynamodb", "orm", "sqlalchemy"),
    "auth": ("authentication", "authorization", "jwt", "oauth", "sso", "rbac", "session", "token", "login"),
    "scaling": ("scalability", "load", "balancer", "sharding", "partitioning", "horizontal", "microservices", "distributed"),
    "containers": ("docker", "kubernetes", "k8s", "helm", "container", "pod", "orchestration"),
    "cicd": ("ci/cd", "pipeline", "deployment", "github", "actions", "jenkins", "terraform", "devops"),
    "api": ("rest", "restful", "graphql", "grpc", "endpoint", "http", "fastapi", "webhook"),
    "async": ("asynchronous", "concurrency", "asyncio", "threading", "multiprocessing", "queue", "kafka", "rabbitmq", "celery"),
    "ai_ml": ("llm", "rag", "embeddings", "vector", "semantic", "transformer", "attention", "nlp", "machine", "learning"),
    "performance": ("latency", "throughput", "optimization", "profiling", "bottleneck", "p99", "p95"),
    "testing": ("pytest", "unit", "integration", "e2e", "mock", "tdd", "coverage"),
    "cloud": ("aws", "gcp", "azure", "s3", "ec2", "lambda", "serverless", "cloud"),
}

_TERM_TO_CONCEPTS: dict[str, set[str]] = {}
for _concept, _terms in _SEMANTIC_CONCEPTS.items():
    for _t in _terms:
        _TERM_TO_CONCEPTS.setdefault(_t, set()).add(_concept)

_EMBED_MODEL = None
_EMBED_MODEL_CHECKED = False


def _get_embedding_model():
    """Lazily load sentence-transformers if installed; return None otherwise."""
    global _EMBED_MODEL, _EMBED_MODEL_CHECKED
    if _EMBED_MODEL_CHECKED:
        return _EMBED_MODEL
    _EMBED_MODEL_CHECKED = True
    try:
        from sentence_transformers import SentenceTransformer  # type: ignore

        _EMBED_MODEL = SentenceTransformer("all-MiniLM-L6-v2")
    except Exception:
        _EMBED_MODEL = None
    return _EMBED_MODEL


def _concept_vector(text: str) -> Counter[str]:
    """Map tokens in text to semantic concept buckets for zero-dependency semantic matching."""
    vec: Counter[str] = Counter()
    for tok in tokenize(text, remove_stopwords=True):
        if tok in _TERM_TO_CONCEPTS:
            for concept in _TERM_TO_CONCEPTS[tok]:
                vec[concept] += 1.0
        for concept, terms in _SEMANTIC_CONCEPTS.items():
            if any(t in tok or tok in t for t in terms if len(t) >= 4):
                vec[concept] += 0.5
    return vec


def _semantic_scores(query_text: str, docs_texts: list[str]) -> list[float]:
    """Compute dense embedding cosine similarity if available, else concept-vector semantic similarity."""
    if not docs_texts or not (query_text or "").strip():
        return [0.0] * len(docs_texts)

    model = _get_embedding_model()
    if model is not None:
        try:
            q_emb = model.encode([query_text], normalize_embeddings=True)[0]
            d_embs = model.encode(docs_texts, normalize_embeddings=True)
            scores: list[float] = []
            for d_emb in d_embs:
                sim = float(sum(float(a) * float(b) for a, b in zip(q_emb, d_emb)))
                scores.append(max(0.0, sim))
            return scores
        except Exception:
            pass

    q_vec = _concept_vector(query_text)
    if not q_vec:
        return [0.0] * len(docs_texts)
    q_norm = math.sqrt(sum(v * v for v in q_vec.values()))
    scores = []
    for doc in docs_texts:
        d_vec = _concept_vector(doc)
        if not d_vec:
            scores.append(0.0)
            continue
        d_norm = math.sqrt(sum(v * v for v in d_vec.values()))
        dot = sum(q_vec[k] * d_vec[k] for k in q_vec if k in d_vec)
        scores.append(dot / (q_norm * d_norm) if q_norm > 0 and d_norm > 0 else 0.0)
    return scores


def extract_query_keywords(
    query: str,
    retrieved_chunks: list[RetrievedResult],
    *,
    limit: int = 12,
) -> list[str]:
    """Extract salient technical/domain keywords and key phrases for prompt & yellow UI highlighting."""
    candidates: list[str] = []
    seen_lower: set[str] = set()

    def add_kw(phrase: str) -> None:
        cleaned = re.sub(r"\s+", " ", (phrase or "").strip(".,:;!?()[]{}\"'` "))
        if not cleaned or len(cleaned) < 2:
            return
        low = cleaned.lower()
        if low in _STOPWORDS or low in seen_lower:
            return
        seen_lower.add(low)
        candidates.append(cleaned)

    raw_text = query or ""

    # 1. Preserve capitalized acronyms / CamelCase / technical symbols (e.g. LLM, RAG, FastAPI, SQL)
    for match in re.findall(r"\b(?:[A-Z]{2,}[A-Za-z0-9]*|[A-Z][a-z]+[A-Z][A-Za-z0-9]*)\b", raw_text):
        add_kw(match)

    # 2. Normalized ordinal+noun phrases (e.g. "fiftieth position" -> "50th position", "50th token")
    norm_words: list[str] = []
    for raw in _TOKEN_RE.findall(raw_text):
        norm_words.append(_normalize_token(raw))

    for i, tok in enumerate(norm_words):
        if re.fullmatch(r"\d+(?:st|nd|rd|th)", tok):
            if i + 1 < len(norm_words) and norm_words[i + 1] not in _STOPWORDS:
                add_kw(f"{tok} {norm_words[i + 1]}")
            add_kw(tok)

    # 3. Technical bigrams & tokens from the query
    q_tokens = tokenize(raw_text, remove_stopwords=True)
    for i in range(len(q_tokens) - 1):
        if len(q_tokens[i]) >= 3 and len(q_tokens[i + 1]) >= 3:
            add_kw(f"{q_tokens[i]} {q_tokens[i + 1]}")
    for tok in q_tokens:
        add_kw(tok)

    # 4. Matched terms & salient acronyms from top hybrid-retrieved chunks
    for chunk in retrieved_chunks[:3]:
        for mt in chunk.matched_terms:
            add_kw(mt)
        for acr in re.findall(r"\b[A-Z]{2,}[A-Za-z0-9]*\b", chunk.text):
            add_kw(acr)

    # Prefer longer, more specific phrases first when highlighting
    return candidates[:limit]


def extract_answer_keywords(
    *,
    query: str,
    retrieved_keywords: list[str],
    answer_text: str,
    limit: int = 16,
) -> list[str]:
    """Combine hybrid-retrieved keywords with salient technical terms/phrases present in the generated answer."""
    merged: list[str] = []
    seen: set[str] = set()

    def push(kw: str) -> None:
        clean = re.sub(r"\s+", " ", (kw or "").strip(".,:;!?()[]{}\"'`* "))
        if not clean or len(clean) < 2:
            return
        low = clean.lower()
        if low in _STOPWORDS or low in seen:
            return
        seen.add(low)
        merged.append(clean)

    # Keep hybrid-retrieved keywords that actually appear (or whose normalized forms appear) in answer_text
    ans_low = (answer_text or "").lower()
    for kw in retrieved_keywords:
        if kw.lower() in ans_low or any(part in ans_low for part in kw.lower().split() if len(part) > 3):
            push(kw)

    # Also capture bolded short phrases (**...**) and ordinal/numeric technical phrases in the answer
    for bold in re.findall(r"\*\*([^*\n]{2,36})\*\*", answer_text or ""):
        words = bold.strip().split()
        if 1 <= len(words) <= 3:
            push(bold)

    for ord_phrase in re.findall(r"\b\d+(?:st|nd|rd|th)\s+[a-zA-Z][a-zA-Z0-9_-]{2,20}\b", answer_text or ""):
        push(ord_phrase)

    for acr in re.findall(r"\b[A-Z]{2,}[A-Za-z0-9-]*\b", answer_text or ""):
        push(acr)

    # Ensure query keywords not yet added are preserved if in answer
    for qt in tokenize(query, remove_stopwords=True):
        if qt in ans_low:
            push(qt)

    merged.sort(key=lambda s: (-len(s), s.lower()))
    return merged[:limit]


def hybrid_retrieve(
    *,
    query: str,
    documents: Iterable[tuple[str, str]],
    recent_qa: Iterable[tuple[str, str]],
    transcript: str,
    top_k: int = 5,
) -> HybridRetrievalOutput:
    """Run hybrid retrieval (BM25 + TF-IDF char/word cosine fused via RRF) before answer generation."""
    effective_query = (query or "").strip() or (transcript or "")[-500:].strip()
    corpus = build_corpus_chunks(documents=documents, recent_qa=recent_qa, transcript=transcript)

    if not corpus or not effective_query:
        kws = extract_query_keywords(effective_query, [])
        return HybridRetrievalOutput(chunks=[], keywords=kws)

    query_tokens = tokenize(effective_query, remove_stopwords=True)
    docs_tokens = [tokenize(c.text, remove_stopwords=True) for c in corpus]
    docs_texts = [c.text for c in corpus]

    bm25 = _bm25_scores(query_tokens, docs_tokens)
    cosine = _tfidf_cosine_scores(effective_query, docs_texts)
    semantic = _semantic_scores(effective_query, docs_texts)

    bm25_order = sorted(range(len(corpus)), key=lambda i: bm25[i], reverse=True)
    cos_order = sorted(range(len(corpus)), key=lambda i: cosine[i], reverse=True)
    sem_order = sorted(range(len(corpus)), key=lambda i: semantic[i], reverse=True)

    bm25_rank = {idx: rank + 1 for rank, idx in enumerate(bm25_order)}
    cos_rank = {idx: rank + 1 for rank, idx in enumerate(cos_order)}
    sem_rank = {idx: rank + 1 for rank, idx in enumerate(sem_order)}

    q_set = set(query_tokens)
    q_norm = re.sub(r"\s+", " ", effective_query.lower()).strip()
    scored: list[RetrievedResult] = []
    for i, chunk in enumerate(corpus):
        # Skip chunks that merely echo the current query itself
        if chunk.kind == "transcript":
            chunk_body = re.sub(r"^Q\d+:\s*", "", chunk.text, flags=re.IGNORECASE).strip().lower()
            chunk_body = re.sub(r"\s+", " ", chunk_body)
            if chunk_body == q_norm or q_norm in chunk_body:
                continue

        matched = sorted(set(docs_tokens[i]).intersection(q_set))
        # Require either shared content tokens, strong char/bigram similarity, or semantic similarity
        if not matched and cosine[i] < 0.08 and semantic[i] < 0.15:
            continue
        if bm25[i] <= 0.0 and cosine[i] < 0.08 and semantic[i] < 0.15:
            continue

        rrf = (1.0 / (60 + bm25_rank[i])) + (1.0 / (60 + cos_rank[i])) + (1.0 / (60 + sem_rank[i]))
        if chunk.kind == "document":
            rrf *= 1.25
        scored.append(
            RetrievedResult(
                source=chunk.source,
                text=chunk.text,
                kind=chunk.kind,
                score=round(rrf, 5),
                matched_terms=matched,
            )
        )

    scored.sort(key=lambda r: r.score, reverse=True)
    top_chunks = scored[:top_k]
    keywords = extract_query_keywords(effective_query, top_chunks)
    return HybridRetrievalOutput(chunks=top_chunks, keywords=keywords)


def evaluate_groundedness(
    *,
    answer_text: str,
    retrieved_chunks: list[RetrievedResult],
) -> dict[str, object]:
    """Compute a lightweight groundedness score (0.0-1.0) measuring resume/context overlap in the answer."""
    ans_tokens = set(tokenize(answer_text, remove_stopwords=True))
    if not ans_tokens or not retrieved_chunks:
        return {"grounded_score": 0.0, "matched_context_terms": [], "word_count": len((answer_text or "").split())}

    ctx_tokens: set[str] = set()
    for chunk in retrieved_chunks:
        ctx_tokens.update(tokenize(chunk.text, remove_stopwords=True))

    matched = sorted(ans_tokens.intersection(ctx_tokens))
    # Ratio of answer content tokens that are grounded in retrieved context
    score = round(min(1.0, len(matched) / max(1, min(len(ans_tokens), 12))), 3)
    return {
        "grounded_score": score,
        "matched_context_terms": matched[:15],
        "word_count": len((answer_text or "").split()),
    }
