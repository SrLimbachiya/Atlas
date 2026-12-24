<div align="center">

<div style="margin: 20px 0;">
  <img src="./frontend/public/icons/icon-512.png" width="128" height="128" alt="Atlas Logo" style="border-radius: 28px;" />
</div>

# Atlas — Enterprise Multimodal AI Knowledge Base

<p>
  <img src="https://readme-typing-svg.herokuapp.com?font=Plus+Jakarta+Sans&weight=600&size=22&duration=3200&pause=1000&color=38BDF8&center=true&vCenter=true&width=640&lines=Private+Multimodal+RAG+%26+Knowledge+Graph;Strict+2-Tier+RBAC+%26+Hard+Space+Isolation;Multilingual+%26+Indic+Omni-Parse+Engine;Dynamic+Rich+Answers+%26+100%25+Local+Sovereignty" alt="Atlas Highlights" />
</p>

<p>
  <a href="https://github.com/SrLimbachiya/Atlas"><img src="https://img.shields.io/badge/GitHub-Atlas-38bdf8?style=for-the-badge&logo=github&logoColor=white&labelColor=0b1021" alt="GitHub Repository" /></a>
  <a href="https://github.com/SrLimbachiya/Atlas/stargazers"><img src="https://img.shields.io/github/stars/SrLimbachiya/Atlas?color=818cf8&style=for-the-badge&logo=star&logoColor=white&labelColor=0b1021" alt="GitHub Stars" /></a>
  <a href="./docs/ATLAS_GUIDE.md"><img src="https://img.shields.io/badge/Docs-Full%20Guide-10b981?style=for-the-badge&logo=readthedocs&logoColor=white&labelColor=0b1021" alt="Documentation" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge&labelColor=0b1021" alt="MIT License" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/Python-3.10%2B-38bdf8?style=for-the-badge&logo=python&logoColor=white&labelColor=0b1021" alt="Python 3.10+" />
  <img src="https://img.shields.io/badge/FastAPI-Backend-009688?style=for-the-badge&logo=fastapi&logoColor=white&labelColor=0b1021" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React%2018-TypeScript-61dafb?style=for-the-badge&logo=react&logoColor=white&labelColor=0b1021" alt="React TypeScript" />
  <img src="https://img.shields.io/badge/shadcn%2Fui-Tailwind-818cf8?style=for-the-badge&logo=tailwindcss&logoColor=white&labelColor=0b1021" alt="shadcn/ui" />
  <img src="https://img.shields.io/badge/PWA-Installable-f59e0b?style=for-the-badge&logo=pwa&logoColor=white&labelColor=0b1021" alt="PWA Ready" />
</p>

<p>
  <a href="#-quick-start">
    <img src="https://img.shields.io/badge/Quick%20Start-Launch%20Atlas-2563eb?style=for-the-badge&logo=rocket&logoColor=white&labelColor=0b1021" alt="Quick Start" />
  </a>
</p>

</div>

---

## 🌟 System Overview

**Atlas** is a self-contained, production-grade **Multimodal Retrieval-Augmented Generation (RAG) & Knowledge Graph platform** engineered for teams and individuals who need verifiable answers, enterprise-grade role isolation, multilingual accuracy, and full operational observability—without managing external databases, containers, or third-party cloud infrastructure.

Every database, vector index, knowledge graph, archived source document, downloaded local model, embedding cache, and conversation thread resides **inside the project directory (`backend/data/`)**. Atlas combines **Atlas Omni-Parse**, embedded **LightRAG**, **ChromaDB** with automatic dimensionality migration, script-aware **BM25 lexical search**, **sigmoid-calibrated multilingual neural reranking**, **2-Tier RBAC**, **runtime security guardrails**, **dynamic rich chat UI**, and a deeply personalizable **Progressive Web App (PWA)**.

### ✨ Highlights at a Glance

- **🔐 Strict 2-Tier RBAC & Hard Space Isolation** — Single locked Admin role (`sagar`) plus configurable, conflict-checked Consumer roles (`employee`, `hr`, `contractor`, or custom) with storage-level isolation across Knowledge Spaces and scoped MCP API keys (`atlas_sk_...`).
- **🧩 Atlas Omni-Parse Universal Ingestion** — Natively ingests digital PDFs, scanned/hybrid PDFs (automatic per-page sparse-text detection → 200 DPI visual rendering), PNG/JPG/WebP screenshots (conversations, code snapshots, dashboards, architectural plans, LaTeX equations), DOCX, XLSX, PPTX, HTML, CSV, Markdown, code, and audio.
- **🌐 Multilingual & Indic Global RAG** — End-to-end Unicode NFC normalization, Indic/CJK/Arabic script-aware BM25 tokenization with cross-script numeral normalization (`२०२६` / `૨૦૨૬` / `২০২৬` → `2026`), recursive multilingual chunking (respecting Purnaviram `।`/`॥` and CJK punctuation), asymmetric E5/BGE/Snowflake query-passage prefixes, and cross-lingual answering.
- **⚡ Non-Blocking Background Processing & Live Activity Chip** — Single files, multi-file uploads, folder indexing, re-embedding, and local model downloads execute asynchronously in background worker threads with real-time stage progress in the top-right **Activity** chip (with per-item dismiss, Clear Finished, startup crash recovery, and automatic history pruning).
- **🧠 Live Multi-Provider Model Router & Local Model Manager** — Connect 20+ cloud and local providers independently for **Chat**, **Embeddings**, **Retrieval/KG**, **Reranker**, and **Vision**; **live-fetch** models directly from provider APIs into searchable comboboxes (in both Settings and Chat) with zero hardcoded guesses. Opt-in Local Model Manager downloads/deletes HuggingFace models with zero automatic background downloads and seamless ChromaDB auto-migration when switching embedding dimensions (`384d` ↔ `768d` ↔ `1024d` ↔ `1536d`).
- **✨ Dynamic Rich Answers, `@document` Mentions & Self-Awareness** — Real-time stage-by-stage Thinking/Retrieval streaming, reasoning-model token budget protection, interactive KPI cards, sortable/filterable data tables with CSV copy, bar & donut charts, remediation timelines, interactive **clarifying questions** when sources conflict or queries are ambiguous, subtle grouped source pills, **`@document` autocomplete mentions**, and live RBAC-scoped Atlas workspace self-awareness.
- **📄 Complete Document Hub** — In-app **Document Viewer** (inline PDFs, images, Markdown, CSV tables, full text, downloads), custom `#tags`, AI **Document Summarizer** (executive brief, key takeaways, auto-tags, suggested questions), **Chunk Inspector**, and **Chat with Single Document**.
- **🎨 Personalization & Appearance Studio** — Per-user saved themes with 6 curated presets, **custom hex brand accent** (auto WCAG contrast), 5 surfaces, 5 font pairings, 4 chat bubble styles, 4 canvas patterns, 3 card finishes, auto-hide hover-peek + pin sidebar, dynamic non-overlapping toasts, high-contrast mode, export/import theme JSON, and an accent-aware cartographic topographic Login screen.
- **🛡️ Enterprise Guardrails & 4-Pillar Command Center** — Prompt-Injection Shield, Strict Grounded mode, optional PII Redaction, immutable Audit Log with CSV export, plus time-windowed (`24h` / `7d` / `30d` / `All`) `p50`/`p95`/`p99` tail latency, USD unit cost, cache hit rates, Knowledge Gaps Queue, and server resource telemetry.

---

## 🏗️ Architecture & Pipeline

```mermaid
flowchart LR
    A["Any Document or Visual\n(PDF, Scans, Screenshots, Office, MD, Code, Audio)"] --> B["Atlas Omni-Parse & Chunker\n(Background Worker Threads + Live Activity Chip)"]
    B --> C["Hard-Isolated Knowledge Spaces\n(backend/data/spaces/<space_id> + Auto-Migrating ChromaDB)"]
    Q["User Query + @Mentions + RBAC Token"] --> G["Runtime Guardrails + Live Workspace Snapshot\n(Injection Shield + PII Redaction + Strict RBAC)"]
    G --> R["Hybrid Retrieval\n(Dense Multilingual Vector + Script-Aware BM25 RRF + LightRAG KG)"]
    C --> R
    R --> K["Intelligent Reranker\n(Sigmoid Calibration + Exact Boost + MMR + Per-Doc Cap)"]
    K --> L["Task-Routed LLM / VLM\n(Live SSE Stages + Reasoning Guard + Dynamic UI Blocks)"]
    L --> O["Rich Interactive Answer + Subtle Citations\n+ Source Drawer + Audit Log + 4-Pillar Telemetry"]
```

### 1. Seven Retrieval Modes (Switchable Per Message)

Users can switch Knowledge Space, `#tag` filter, `@document` mentions, Retrieval Mode, and Chat Model (with live **Re-fetch**) directly below the chat input before any message—even mid-conversation:

| Mode | Engine | How It Works | Best For |
| :--- | :--- | :--- | :--- |
| **ATLAS Mix** *(Default)* | LightRAG + Vector | Combines Knowledge Graph relationships with hybrid vector chunks | Everyday all-round questions across multiple files |
| **Fast Vector** | ChromaDB + BM25 + Reranker | Dense + BM25 RRF fusion → Calibrated Reranker → MMR diversity | Exact numbers, IDs, payroll rows, policy clauses, highest-precision citations |
| **VLM Vision** | LightRAG + Vision Model | Retrieves parsed figures/charts and inspects them visually | Bar charts, diagrams, architecture drawings, scanned tables, screenshots |
| **Local KG** | LightRAG | Zooms in on a specific entity and directly linked facts | Pinpoint lookups about a specific person, policy, or project |
| **Global KG** | LightRAG | Synthesizes high-level themes across the entire graph | Executive summaries, company-wide trends, cross-report insights |
| **Hybrid KG** | LightRAG | Merges Local entity facts with Global high-level themes | Deep research combining details with macro context |
| **Naive RAG** | LightRAG | Direct chunk similarity lookup without graph traversal | Fast, straightforward paragraph matching |

### 2. Multi-Stage Intelligent Re-Ranking

1. **Multilingual Hybrid Fusion (`hybridAlpha`)**: Blends L2-normalized semantic embeddings with Unicode/script-aware BM25 scoring via Reciprocal Rank Fusion so exact codes, filenames, dates, and Indic/CJK terms are never lost.
2. **Calibrated Scoring & Automatic Fallback**: Normalizes raw Cross-Encoder logits with logistic sigmoid into `[0, 1]` probabilities, supports **Local Cross-Encoder**, **Cohere**, **Jina**, and **LLM** rerankers, and degrades gracefully (`Primary API → Local Cross-Encoder → Hybrid RRF`) without blocking queries or auto-downloading weights.
3. **Diversity & Noise Filtering**: Applies greedy **Maximal Marginal Relevance (`diversityLambda`)**, suppresses Jaccard near-duplicates, enforces per-document chunk caps (`maxChunksPerDoc`), and drops low-confidence noise (`minRerankScore`).

### 3. Model Roles, Opt-In Local Models & Single-Provider Simplicity

Atlas **never auto-downloads HuggingFace models** in the background. You can download/delete local models on demand in **Settings → Local Models** or use any supported API provider:

| Task Slot | Requirement | Purpose | Recommended Local Option (Opt-In) |
| :--- | :--- | :--- | :--- |
| **Embedding** | Required for Ingestion | Vectorizes chunks & queries across 100+ languages | `intfloat/multilingual-e5-base` (`768d`, MIT) or `BAAI/bge-m3` (`1024d`, MIT) |
| **Chat** | Required for Chat & Briefs | Synthesizes grounded rich answers & clarifying prompts | `Ollama` / `LM Studio` or any cloud provider key |
| **Retrieval** | Optional (KG / Rewrite / HyDE) | LightRAG entity extraction and query expansion | Shares your Chat provider & key |
| **Reranker** | Optional Precision Boost | Multilingual neural chunk re-ordering + MMR | `jinaai/jina-reranker-v2-base-multilingual` *(CC-BY-NC-4.0)* or `BAAI/bge-reranker-v2-m3` *(MIT, commercial-safe)* |
| **Vision (VLM)** | Optional (Scans & Visuals) | OCR & understanding of scanned PDFs, screenshots & charts | `Ollama` (`qwen2.5vl`) or Vision-capable cloud model |

> **Automatic Dimensionality Migration:** Switching embedding models (for example, `384d` → `768d` → `1024d` → `1536d`) automatically migrates the local ChromaDB collection and re-embeds existing chunks without manual resets.

---

## 🚀 Quick Start

Atlas ships with a self-bootstrapping cross-platform launcher that checks Python/Node prerequisites, repairs virtual environments automatically, installs dependencies on first run, and prints active service URLs on startup.

### 1. Clone the Repository

```bash
git clone https://github.com/SrLimbachiya/Atlas.git
cd Atlas
```

### 2. Launch Atlas

**macOS / Linux:**
```bash
./atlas
```

**Windows (Command Prompt / PowerShell):**
```bat
atlas.bat
```

### 3. Optional: Install Global `atlas` CLI Command

Run once to register `atlas` globally in your shell so you can manage services from any directory:

```bash
./atlas install-cli
```

| Command | Description |
| :--- | :--- |
| `atlas` / `atlas start` | Prepare environment if needed and start backend & frontend services |
| `atlas status` | Show live service status, PIDs, health, and active URLs |
| `atlas restart` | Restart all services cleanly |
| `atlas stop` | Stop running services and release occupied ports |
| `atlas logs` | Tail live service logs |
| `atlas uninstall-cli` | Remove the global CLI shortcut |

### 4. First-Run Initialization

1. Open the web app URL printed by the launcher.
2. Create the sole **Super Admin** account (locked to the `sagar` role).
3. Open **Settings → Model Router** to enter a provider API key and click **Fetch Models** (or download your preferred local embedding/reranker pair in **Settings → Local Models**).
4. Upload documents or folders into any Knowledge Space (`General`, `HR & Payroll`, `Admin Vault`, or custom spaces), track live indexing in the top-right **Activity** chip, and start chatting with `@document` mentions and verifiable citations.

---

## 🛡️ Enterprise Security, Governance & Observability

### 2-Tier RBAC & Conflict Prevention
- **Sole Admin Tier (`sagar`)**: Full access to Command Center, Access Control, Model Router, Guardrails, and Audit Logs. Admin role duplication is blocked at the database and API layers.
- **Consumer Tier**: Unlimited custom consumer roles with per-space `Read`, `Upload`, and `Delete` permissions plus explicit **Role Conflict Rules** (`409 Conflict` when attempting to assign incompatible roles to the same user).
- **Scoped API Keys**: Generate user-bound keys (`atlas_sk_...`) for external integrations and MCP clients that inherit the owner's exact space permissions.

### Runtime Guardrails & Prompt Studio
- **Prompt Injection & RBAC-Bypass Shield**: Intercepts instruction-override and privilege-spoofing attempts before retrieval and logs blocked events.
- **Strict Grounded Mode**: Returns an explicit, customizable fallback response instead of hallucinating when retrieved confidence scores fall below threshold.
- **PII Redaction**: Optional automatic masking of SSNs, payment cards, emails, and phone numbers before calling external cloud LLM APIs (bypassed for local providers).
- **Enterprise Persona Presets**: Switch between *Strict Grounded Analyst*, *Multilingual & Indic Cross-Lingual Expert*, *HR & Policy Assistant*, *Executive Brief*, *Technical Documentation Expert*, or a custom System Prompt.

### 4-Pillar Command Center
- **Performance**: `p50` / `p95` / `p99` end-to-end latency, error rate, daily activity bar chart, and per-stage latency spans (`Embedding`, `KG/Rewrite`, `Reranker`, `Chat`, `Vision`).
- **Financial Governance**: Estimated USD spend per model and per user (`$0.00` for local), cost per query, **Context Inflation Ratio (`Input : Output` tokens)**, and persistent **Embedding Cache Hit Rate**.
- **Retrieval Quality**: Citation coverage %, miss/fallback rate %, mode share, and the **Knowledge Gaps Queue** listing exact unanswered queries so admins know which documents to add next.
- **Operations & Audit**: Live background ingestion/re-embedding jobs, CPU/Memory/Disk health, active session revocation, thumbs-up/down answer quality feedback, and an immutable **Audit Log** with CSV export.

---

## 📁 Project Structure

```text
Atlas/
├── atlas                          # Cross-platform self-bootstrapping CLI (macOS / Linux / Python)
├── atlas.bat                      # Windows launcher wrapper
├── LICENSE                        # MIT License
├── THIRD_PARTY_NOTICES.md         # Open-source attributions & upstream model license notices
├── docs/
│   └── ATLAS_GUIDE.md             # Complete in-app & searchable platform guide
├── backend/
│   ├── main.py                    # FastAPI server, RBAC routes, SSE streaming, background jobs & APIs
│   ├── auth.py                    # 2-Tier RBAC, role conflicts, JWT sessions & scoped API keys
│   ├── governance.py              # Guardrails, PII redaction, prompt studio, feedback & audit logs
│   ├── documents_meta.py          # Document tags, AI summary cache & per-space original file archive
│   ├── conversations.py           # Folder-backed per-user conversation persistence
│   ├── telemetry.py               # Latency percentiles, USD cost estimation, job lifecycle & server health
│   ├── config.py                  # Environment & storage path configuration
│   ├── requirements.txt           # Backend Python dependencies
│   ├── .env.example               # Example environment configuration
│   └── rag/
│       ├── omni_parser.py         # Universal multimodal parser (PDFs, scans, screenshots, Office, code)
│       ├── model_router.py        # 20+ provider router, live model fetch/cache & reasoning-model guard
│       ├── local_models.py        # Opt-in HuggingFace model manager (download, progress, delete/reclaim)
│       ├── workspace_context.py   # Live RBAC-scoped Atlas self-awareness snapshot
│       ├── reranker.py            # Multilingual script-aware BM25, RRF fusion, Cross-Encoder & MMR
│       ├── vector_store.py        # Space- & doc-scoped ChromaDB store with auto dimensionality migration
│       ├── space_manager.py       # Hard-isolated per-space LightRAG pipelines
│       ├── embeddings.py          # Multi-provider embeddings with persistent diskcache stats
│       ├── ingestion.py           # Multilingual recursive chunking & Fast Vector ingestion
│       └── ingestion_enhanced.py  # Multimodal Knowledge Graph & Omni-Parse ingestion pipeline
└── frontend/
    ├── index.html                 # PWA metadata & typography (Inter, Plus Jakarta Sans, Newsreader, JetBrains Mono)
    ├── vite.config.ts             # Vite + Workbox PWA manifest & service worker config
    ├── public/icons/              # Custom Atlas icons (192, 512, maskable, Apple Touch, favicon)
    └── src/
        ├── App.tsx                # Hover-peek/pin desktop sidebar, mobile bottom nav & dynamic toaster
        ├── lib/
        │   ├── appearance.ts      # Personalization engine (presets, custom hex -> HSL, bubbles, backdrops)
        │   ├── api.ts             # Typed API hooks & SSE stream client
        │   └── types.ts           # Shared TypeScript interfaces
        ├── components/
        │   ├── AppearanceStudio.tsx      # Live Appearance & Personalization Studio
        │   ├── AtlasConstellationBg.tsx  # Accent-aware topographic contour & dust canvas
        │   ├── AtlasLogo.tsx
        │   ├── BackgroundJobsChip.tsx    # Top-right portal live activity chip with Clear/Dismiss
        │   ├── DocsGuideButton.tsx       # Top-right searchable Documentation Reader
        │   ├── DocumentViewerSheet.tsx   # In-app PDF/Image/MD/CSV viewer, tags, summarizer & chunks
        │   ├── PwaInstallControls.tsx    # Top-right Install App button & install prompt
        │   ├── RichAnswerRenderer.tsx    # Dynamic KPI cards, sortable tables, charts, steps & clarifications
        │   └── ui/                       # shadcn/ui primitives, ModelCombobox & refined Sonner toaster
        └── pages/
            ├── ChatPage.tsx              # Streaming chat, @mentions, live model picker & subtle citations
            ├── DocumentsPage.tsx         # Space- & tag-filtered document library & background uploads
            ├── AnalyticsPage.tsx         # 4-Pillar Command Center & re-ingestion operations
            ├── AdminPage.tsx             # 2-Tier RBAC users, roles, conflicts, spaces, MCP keys & audit log
            ├── SettingsPage.tsx          # Model Router, Local Models, Smart Retrieval, Guardrails & Appearance
            └── LoginPage.tsx             # Topographic canvas first-run Super Admin setup & sign-in
```

> **Data Privacy Note:** Runtime data inside `backend/data/` (SQLite database, vector embeddings, knowledge graphs, downloaded local models, archived files, and chat histories) and `.env` files are strictly excluded via `.gitignore` and never committed to source control.

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Python 3.10+, FastAPI, Uvicorn, Pydantic v2, SQLite (WAL), ChromaDB, LightRAG, SentenceTransformers, PyPDFium2, PyPDF, DiskCache, Docling *(optional)* |
| **Frontend** | React 18, TypeScript, Vite 5, Tailwind CSS, shadcn/ui (Radix UI), TanStack Query, Zustand, Lucide Icons, Sonner, DOMPurify, Marked, Vite PWA (Workbox) |
| **AI Providers** | OpenAI, Anthropic Claude, Google Gemini, Ollama, LM Studio, NVIDIA NIM, Groq, OpenRouter, DeepSeek, Mistral AI, Together AI, Fireworks AI, xAI Grok, Perplexity, Cerebras, SambaNova, Cohere, Jina AI, Voyage AI, vLLM, Local SentenceTransformers & Cross-Encoder |

---

## 📚 Documentation

Full operational and end-user documentation is maintained in [docs/ATLAS_GUIDE.md](./docs/ATLAS_GUIDE.md) and is readable directly inside the application from the top-right **Docs** button on any screen.

---

## ⚖️ License & Third-Party Notices

Atlas is original open-source software licensed under the **[MIT License](./LICENSE)**.

Third-party library attributions, trademark notices, and upstream model licensing details—including commercial-use guidance for optional HuggingFace models (`intfloat/multilingual-e5-base` & `BAAI/bge-reranker-v2-m3` under **MIT** vs. `jinaai/jina-reranker-v2-base-multilingual` under **CC-BY-NC-4.0**)—are documented in **[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)**.

---

<div align="center">
  <strong>Built by <a href="https://github.com/SrLimbachiya">Sr Limbachiya</a></strong>
</div>
