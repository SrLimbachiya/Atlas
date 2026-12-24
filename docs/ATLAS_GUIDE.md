# Atlas — Complete Platform Documentation

**Atlas** is a local-first, role-based Multimodal AI Knowledge Base and Retrieval-Augmented Generation (RAG) platform. Every database, vector index, knowledge graph, uploaded document archive, and conversation history lives **100% inside your project folder (`backend/data/`)** with zero external infrastructure (no Docker, PostgreSQL, Redis, or external graph server required).

---

## 1. Core Architecture & Storage Layout

Atlas runs as two lightweight local services managed by a single cross-platform CLI (`./atlas` on macOS/Linux, `atlas.bat` on Windows):

- **Backend API (`http://localhost:8000`)**: FastAPI server running the embedded **Atlas Multimodal & Knowledge Graph Engine**, **ChromaDB** (vector + Unicode multilingual BM25 hybrid index), **Local Multilingual Re-arranger**, and **SQLite** (`backend/data/atlas.db`).
- **Frontend PWA (`http://localhost:5173`)**: Mobile-first React + TypeScript + shadcn/ui Progressive Web App installable on macOS, Windows, Linux, iOS, and Android.

All persistent data stays inside `backend/data/`:
- `backend/data/atlas.db` — Users, 2-Tier RBAC roles, conflict rules, API keys, model router settings, guardrails, audit logs, feedback, and document metadata (tags & summaries).
- `backend/data/chroma_db/` — Space-isolated vector embeddings and chunk text.
- `backend/data/spaces/<space_id>/` — Hard-isolated LightRAG Knowledge Graph storage and archived original files (`originals/`).
- `backend/data/conversations/<user_id>/<conv_id>/conversation.json` — Private folder-backed chat history per user.
- `backend/data/embedding_cache/` — Persistent local disk cache that eliminates duplicate embedding API calls.

---

## 2. Launching & Managing Atlas (`./atlas` CLI)

The self-bootstrapping `./atlas` launcher detects missing Python/Node prerequisites, repairs relocated virtual environments, clears macOS Gatekeeper quarantine flags automatically, and installs dependencies on first run.

Common commands:
- `./atlas` or `./atlas start` — Start both Backend and Frontend and print live URLs.
- `./atlas stop` — Stop services cleanly and free occupied ports.
- `./atlas restart` — Restart Backend and Frontend.
- `./atlas status` — Check running PIDs, health, and service URLs.
- `./atlas install-cli` — Register a global `atlas` command in your shell/PATH so you can launch Atlas from any directory.

---

## 3. Security: 2-Tier RBAC & Knowledge Space Isolation

Atlas enforces strict **2-Tier Role-Based Access Control (RBAC)** backed by hard storage-level isolation:

1. **Single Admin Role (`sagar`)**:
   - Created once during initial setup. No second admin role or duplicate admin account can be created.
   - Manages Users, Consumer Roles, Role Conflicts, Knowledge Spaces, Model Routing, Guardrails, Audit Logs, and Command Center Analytics.
2. **Configurable Consumer Roles (`employee`, `hr`, `contractor`, or custom)**:
   - Each role defines granular per-space permissions: **Read**, **Upload**, and **Delete**.
   - **Conflict Prevention**: Admins can define mutually exclusive role pairs (e.g., `contractor` vs. `hr`). Atlas enforces these rules both in the UI and at the API layer (`409 Conflict`), ensuring conflicting roles—or Admin + Consumer roles—can never be combined on the same user.
3. **Hard Knowledge Space Isolation**:
   - Built-in spaces include `general`, `hr-payroll`, and `admin-only`, and admins can create custom spaces at any time.
   - Every ChromaDB vector search, BM25 lexical search, LightRAG Knowledge Graph query, Document Viewer request, Chunk Inspector request, and MCP API key (`atlas_sk_...`) is strictly filtered to the caller's authorized spaces. A user without `hr-payroll` read access can never retrieve, summarize, download, or view payroll documents.

---

## 4. Model Router & Single-Provider Setup Guide

Atlas lets you mix different providers per task—or keep everything dead simple with **just one provider and one API key** (or **100% free local models**).

### What Each Model Is Actually Used For

| Task Slot | Required For | What It Does | Can Run Free / Local? |
| :--- | :--- | :--- | :--- |
| **Embedding Model** | **Document Ingestion (Required)** & Search | Converts uploaded document chunks and search queries into numerical vectors (100+ languages). | **Yes** — `Local SentenceTransformers` (default `intfloat/multilingual-e5-base` 768d, or `BAAI/bge-m3`) or `Ollama` require **zero API keys**. |
| **Chat Model** | **Answering Questions (Required)** & AI Summarizer | Reads retrieved chunks and writes grounded, cited answers and document summaries. | **Yes** — `Ollama` (`llama3.2`, `qwen2.5:7b`) or any 1 cloud key (`OpenAI`, `Gemini`, `Anthropic`, `OpenRouter`). |
| **Retrieval Model** | **Optional** — Knowledge Graph Ingestion, Query Rewrite & HyDE | Extracts entities/relationships during ATLAS KG ingestion and optionally expands queries. | **Yes** — Can reuse the exact same provider & key as your Chat model. |
| **Reranker Model** | **Optional (Built-In Local Default)** | Re-orders retrieved chunks for maximum precision before sending context to the Chat model. | **Yes (Default)** — Runs locally with `jinaai/jina-reranker-v2-base-multilingual` + Unicode BM25 for free. |
| **Vision (VLM) Model** | **Optional** — Charts, Diagrams & Image Attachments | Visually reads charts, scanned tables, and uploaded images in `VLM Vision` mode. | **Yes** — `Ollama` (`qwen2.5vl`) or your OpenAI / Gemini / Anthropic key. |

### Have Only One Provider / One API Key?
Open **Models → Model Router** and use the **Single-Provider Quick Setup** box at the top:
- **OpenAI key only**: Sets `gpt-4o-mini` (Chat/Retrieval), `text-embedding-3-small` (Embedding), `gpt-4o-mini` (Vision), and keeps `Local Cross-Encoder` (free Reranker).
- **Google Gemini key only**: Sets `gemini-2.5-flash` (Chat/Retrieval/Vision), `text-embedding-004` (Embedding), and keeps `Local Cross-Encoder`.
- **Anthropic Claude key only**: Sets `claude-3-5-sonnet-latest` (Chat/Vision), `claude-3-5-haiku-latest` (Retrieval), and automatically pairs **`Local SentenceTransformers`** for Embeddings (since Anthropic does not offer an embeddings API) + `Local Cross-Encoder` for Reranking.
- **100% Offline / Free (Ollama)**: Uses `Ollama` locally (`llama3.2`, `nomic-embed-text`, `qwen2.5vl`) + `Local Cross-Encoder` with **$0.00 API cost**.

> **Important Note on Changing Embeddings:** If you switch your **Embedding Model** later (for example from OpenAI 1536-dim to Local 384-dim), go to **Command Center** and click **Re-ingest / Re-embed** so existing vector chunks are refreshed with the new model.

---

## 5. Document Management, Viewer, Tags & AI Summarizer

Atlas turns uploaded files into an interactive, searchable knowledge library:

- **Supported Formats**: PDF, Office (`DOCX`, `PPTX`, `XLSX`), Markdown/Text (`MD`, `TXT`), Data/Code (`CSV`, `JSON`, `PY`, `TS`, `YAML`), Images (`PNG`, `JPG`, `WEBP`), Audio, and Video.
- **Two Ingestion Engines**:
  - **Fast Vector (ChromaDB)**: Needs **only** the Embedding model. Fastest upload, powers Hybrid BM25 + Intelligent Reranking and exact chunk citations.
  - **Atlas Knowledge Graph & Multimodal Pipeline**: Uses Embedding + Retrieval models (plus Vision if enabled) to extract entities, relationships, tables, equations, and figures.
- **In-App Document Viewer**: Every uploaded file is archived inside its Space so authorized users can view PDFs inline, zoom images, read formatted Markdown or CSV tables, inspect every indexed chunk, and download originals.
- **Custom Document Tags**: Tag files during upload or inline inside the Document Viewer (e.g., `#policy`, `#payroll`, `#q4-2026`). Filter both the **Documents** library and **Chat** search scope by tag.
- **One-Click AI Document Summarizer**: Generates and caches an **Executive Summary**, **Key Takeaways**, **Auto-Tags**, and clickable **Suggested Questions** for any document (with a deterministic local extractive fallback when offline).
- **Chat with Single Document**: Click **Chat with Doc** on any document card or inside the Document Viewer to focus Atlas strictly on that single file.

---

## 6. Choosing the Right Retrieval Mode in Chat

Users can switch the **Knowledge Space**, **Tag filter**, **Retrieval Method**, and **Chat Model** right below the chat input before any message—even mid-conversation:

| Mode | How It Works | Best Used For |
| :--- | :--- | :--- |
| **ATLAS Mix** *(Default)* | Combines Knowledge Graph relationships with vector search. | Best all-rounder for everyday questions across multiple documents. |
| **Fast Vector** | Runs **Hybrid Search (Dense Vector + BM25 RRF)** → **Calibrated Reranker** → **MMR Diversity**. | Exact numbers, IDs, payroll rows, policies, and highest-precision clickable citations. |
| **VLM Vision** | Retrieves parsed charts/images and sends them to the Vision model. | Questions about graphs, diagrams, screenshots, and scanned tables. |
| **Local KG** | Focuses on specific entities and their directly connected facts. | Pinpoint questions about a specific person, project, or policy rule. |
| **Global KG** | Synthesizes high-level themes across the entire Knowledge Graph. | Executive summaries, company-wide trends, and broad comparisons. |
| **Hybrid KG** | Merges Local KG details with Global KG context. | Deep research combining specific facts with big-picture themes. |
| **Naive RAG** | Direct chunk search inside LightRAG without graph traversal. | Fast, straightforward paragraph lookups. |

Every response provides clickable inline `[1]`, `[2]` citations. Clicking any citation opens the **Source Preview Drawer** (showing Match %, Rerank %, Vec %, BM25 score, and surrounding chunks) with a one-click **Open Doc** button to inspect the full file.

---

## 7. Intelligent Hybrid Re-Ranking Pipeline

Under **Models → Smart Retrieval**, admins can tune Atlas's multi-stage ranking engine and test queries live using the **Before vs. After Rerank Inspector**:

1. **Hybrid Search (Dense + BM25 RRF)**: Blends semantic embeddings with pure-Python BM25 lexical matching using Reciprocal Rank Fusion (`hybridAlpha` slider). Rescues exact codes, IDs, filenames, and dates that pure vectors can miss.
2. **Sigmoid-Calibrated Reranking & Exact-Match Boost**: Normalizes raw Cross-Encoder logits into clean `0–100%` probabilities, supports Local Cross-Encoder, Cohere, Jina, and LLM rerankers, and automatically falls back (`Primary API → Local Cross-Encoder → Hybrid RRF`) so retrieval never crashes.
3. **MMR Diversity, Near-Duplicate Suppression & Per-Doc Cap**: Applies Maximal Marginal Relevance (`diversityLambda`), suppresses overlapping near-duplicates, caps repeated chunks from a single file (`maxChunksPerDoc`), and filters low-confidence noise (`minRerankScore`).

---

## 8. Enterprise Guardrails, Audit Log & Command Center

- **Guardrails & Prompt Studio (`Models → Guardrails`)**:
  - **Prompt Injection & RBAC-Bypass Shield**: Blocks adversarial override attempts (*"ignore previous instructions"*, *"act as admin"*) and records them in the Audit Log.
  - **Strict Grounded Mode**: Returns an honest fallback answer instead of hallucinating whenever retrieval confidence falls below threshold.
  - **PII Redaction**: Optionally masks SSNs, credit cards, emails, and phone numbers before sending prompts to external cloud LLMs (automatically skipped for local Ollama).
  - **Persona Presets**: Switch between *Strict Grounded Analyst*, *HR & Policy Assistant*, *Executive Brief*, *Technical Documentation Expert*, or a custom System Prompt.
- **Immutable Security & Query Audit Log (`Access → Audit Log`)**: Tracks queries, guardrail blocks, access denials, deletes, tag updates, and role changes with search, status filters, and one-click **CSV Export**.
- **Command Center (`Command`)**: Tracks the 4 pillars of production RAG observability over `24h / 7d / 30d / All`:
  1. **Tail Latency (p50 / p95 / p99)** & per-stage latency breakdown (`Embedding`, `Retrieval`, `Reranker`, `Chat`, `Vision`).
  2. **Unit Economics**: Estimated USD spend by model and user (\$0.00 for local), cost per query, Context Inflation (`Input:Output` ratio), and Embedding Cache Hit Rate.
  3. **Retrieval Health & Knowledge Gaps Queue**: Citation coverage %, miss/fallback rate %, and the exact unanswered queries so admins know which missing documents to upload next.
  4. **User Feedback & Infrastructure**: Thumbs-up/down satisfaction rate, issue tags, CPU/RAM/Disk gauges, active session management, and one-click **Re-ingest / Re-embed**.

---

## 9. Installing Atlas as a Desktop or Mobile App (PWA)

Click the **Install App** button in the top-right corner of any screen (or accept the floating install prompt) to install **Atlas** directly onto your macOS Dock, Windows Desktop, Linux launcher, or iOS/Android Home Screen for one-click launch and a distraction-free workspace.
