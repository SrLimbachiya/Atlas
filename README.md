<div align="center">

<div style="margin: 20px 0;">
  <img src="./frontend/public/icons/icon-512.png" width="128" height="128" alt="Atlas Logo" style="border-radius: 28px;" />
</div>

# Atlas — Enterprise Multimodal AI Knowledge Base

<p>
  <img src="https://readme-typing-svg.herokuapp.com?font=Plus+Jakarta+Sans&weight=600&size=22&duration=3200&pause=1000&color=38BDF8&center=true&vCenter=true&width=640&lines=Private+Multimodal+RAG+%26+Knowledge+Graph;Strict+2-Tier+RBAC+%26+Hard+Space+Isolation;Hybrid+BM25+%2B+Calibrated+Reranking+%2B+MMR;100%25+Self-Contained+with+Zero+External+Services" alt="Atlas Highlights" />
</p>

<p>
  <a href="https://github.com/SrLimbachiya/Atlas"><img src="https://img.shields.io/badge/GitHub-Atlas-38bdf8?style=for-the-badge&logo=github&logoColor=white&labelColor=0b1021" alt="GitHub Repository" /></a>
  <a href="https://github.com/SrLimbachiya/Atlas/stargazers"><img src="https://img.shields.io/github/stars/SrLimbachiya/Atlas?color=818cf8&style=for-the-badge&logo=star&logoColor=white&labelColor=0b1021" alt="GitHub Stars" /></a>
  <a href="./docs/ATLAS_GUIDE.md"><img src="https://img.shields.io/badge/Docs-Full%20Guide-10b981?style=for-the-badge&logo=readthedocs&logoColor=white&labelColor=0b1021" alt="Documentation" /></a>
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

**Atlas** is a self-contained, production-grade **Multimodal Retrieval-Augmented Generation (RAG) & Knowledge Graph platform** engineered for teams and individuals who need verifiable answers, enterprise-grade role isolation, and full operational observability—without managing external databases, containers, or third-party cloud infrastructure.

Every database, vector index, knowledge graph, archived source document, embedding cache, and conversation thread resides **inside the project directory (`backend/data/`)**. Atlas combines embedded **LightRAG / RAG-Anything**, **ChromaDB**, pure-Python **BM25 lexical search**, **sigmoid-calibrated neural reranking**, **2-Tier RBAC**, **runtime security guardrails**, and an installable **Progressive Web App (PWA)** interface into one unified system.

### ✨ Highlights at a Glance

- **🔐 Strict 2-Tier RBAC & Hard Space Isolation** — Single locked Admin role (`sagar`) plus configurable, conflict-checked Consumer roles (`employee`, `hr`, `contractor`, or custom) with storage-level isolation across Knowledge Spaces and MCP API keys (`atlas_sk_...`).
- **🎯 Hybrid Retrieval & Intelligent Re-Ranking** — Fuses dense semantic embeddings with BM25 lexical matching via Reciprocal Rank Fusion (RRF), applies sigmoid-calibrated Cross-Encoder / Cohere / Jina / LLM reranking, exact-match precision boosting, Jaccard near-duplicate suppression, per-document chunk caps, and MMR diversity—with a live **Before vs. After Rerank Inspector**.
- **🧠 Multi-Provider Task Model Router (+ Single-Provider Mode)** — Mix different providers independently for **Chat**, **Embeddings**, **Retrieval/KG**, **Reranker**, and **Vision** (`OpenAI`, `Anthropic`, `Google Gemini`, `Ollama`, `OpenRouter`, `Cohere`, `Jina`, `Local SentenceTransformers`), or configure every task with **one provider and one API key** in a single click.
- **📄 Complete Document Hub** — In-app **Document Viewer** (inline PDFs, images, Markdown, CSV tables, full text, downloads), custom `#tags`, **NotebookLM-style AI Document Summarizer** (executive brief, key takeaways, auto-tags, suggested questions), **RAGFlow-style Chunk Inspector**, and **Chat with Single Document**.
- **🔎 Verifiable Citations Across All 7 Retrieval Modes** — Clickable inline `[1]`/`[2]` references open a right-side **Source Preview Drawer** with Match/Rerank/Vector/BM25 scores, surrounding chunk context, and one-click jump to the exact passage in the Document Viewer.
- **🛡️ Enterprise Guardrails & Immutable Audit Trail** — Prompt-Injection & RBAC-Bypass Shield, Strict Grounded *"I Don't Know"* gate, optional PII Redaction before cloud LLMs, Persona Prompt Studio, and a searchable Audit Log with CSV export.
- **📊 4-Pillar Command Center** — Time-windowed (`24h` / `7d` / `30d` / `All`) **p50/p95/p99 tail latency**, per-stage pipeline spans, **USD unit cost & Context Inflation ratio**, **Embedding Cache hit rate**, **Knowledge Gaps Queue** (unanswered/fallback queries), thumbs-up/down satisfaction telemetry, server resource gauges, and live re-ingestion jobs.
- **📱 Installable Cross-Platform PWA & One-Command CLI** — Self-bootstrapping `./atlas` launcher (macOS, Linux, Windows) and installable desktop/mobile web app with built-in searchable documentation.

---

## 🏗️ Architecture & Pipeline

```mermaid
flowchart LR
    A["Documents\n(PDF, Office, MD, CSV, Images, Audio/Video)"] --> B["Multimodal Parser & Chunker\n(RAG-Anything / LightRAG + Vector)"]
    B --> C["Hard-Isolated Knowledge Spaces\n(backend/data/spaces/<space_id> + ChromaDB)"]
    Q["User Query + RBAC Token"] --> G["Runtime Guardrails\n(Injection Shield + PII Redaction)"]
    G --> R["Hybrid Retrieval\n(Dense Vector + BM25 RRF + LightRAG KG)"]
    C --> R
    R --> K["Intelligent Reranker\n(Sigmoid Calibration + Exact Boost + MMR + Cap)"]
    K --> L["Task-Routed LLM / VLM\n(Strict Grounded Mode + Persona Prompt)"]
    L --> O["Cited Answer + Source Drawer\n+ Audit Log + 4-Pillar Telemetry"]
```

### 1. Seven Retrieval Modes (Switchable Per Message)

Users can switch Knowledge Space, `#tag` scope, Retrieval Mode, and Chat Model directly below the chat input before any message—even mid-conversation:

| Mode | Engine | How It Works | Best For |
| :--- | :--- | :--- | :--- |
| **ATLAS Mix** *(Default)* | LightRAG + Vector | Combines Knowledge Graph relationships with vector chunks | Everyday all-round questions across multiple files |
| **Fast Vector** | ChromaDB + BM25 + Reranker | Dense + BM25 RRF fusion → Calibrated Reranker → MMR diversity | Exact numbers, IDs, payroll rows, policy clauses, highest-precision citations |
| **VLM Vision** | LightRAG + Vision Model | Retrieves parsed figures/charts and inspects them visually | Bar charts, diagrams, architecture drawings, scanned tables |
| **Local KG** | LightRAG | Zooms in on a specific entity and directly linked facts | Pinpoint lookups about a specific person, policy, or project |
| **Global KG** | LightRAG | Synthesizes high-level themes across the entire graph | Executive summaries, company-wide trends, cross-report insights |
| **Hybrid KG** | LightRAG | Merges Local entity facts with Global high-level themes | Deep research combining details with macro context |
| **Naive RAG** | LightRAG | Direct chunk similarity lookup without graph traversal | Fast, straightforward paragraph matching |

### 2. Multi-Stage Intelligent Re-Ranking

1. **Hybrid Fusion (`hybridAlpha`)**: Blends semantic vector recall with exact-keyword BM25 scoring via Reciprocal Rank Fusion so exact codes, filenames, and dates are never lost.
2. **Calibrated Scoring & Automatic Fallback**: Normalizes raw Cross-Encoder logits with logistic sigmoid into `[0, 1]` confidence probabilities, supports **Local Cross-Encoder**, **Cohere**, **Jina**, and **LLM** rerankers, and degrades gracefully (`Primary API → Local Cross-Encoder → Hybrid RRF`) without ever breaking retrieval.
3. **Diversity & Noise Filtering**: Applies greedy **Maximal Marginal Relevance (`diversityLambda`)**, suppresses Jaccard near-duplicates, enforces per-document chunk caps (`maxChunksPerDoc`), and drops low-confidence noise (`minRerankScore`).

### 3. Model Roles & Single-Provider Simplicity

You never need five different API keys to run Atlas:

| Task Slot | Requirement | Purpose | Free / Local Option |
| :--- | :--- | :--- | :--- |
| **Embedding** | Required for Document Ingestion | Vectorizes uploaded chunks and search queries | `Local SentenceTransformers` (`all-MiniLM-L6-v2`) or `Ollama` |
| **Chat** | Required for Chat & Summaries | Synthesizes grounded cited answers and AI briefs | `Ollama` (`llama3.2`, `qwen2.5:7b`) or any 1 cloud key |
| **Retrieval** | Optional (KG / Rewrite / HyDE) | LightRAG entity extraction and query expansion | Shares your Chat provider & key |
| **Reranker** | Built-in Local Default | Precision chunk re-ordering with MMR | `Local Cross-Encoder` + BM25 (free by default) |
| **Vision (VLM)** | Optional (Charts & Images) | Visual understanding of PDF figures & uploads | `Ollama` (`qwen2.5vl`) or your Chat provider key |

In **Models → Model Router**, the **Single-Provider Quick Setup** card lets you pick one provider (**OpenAI**, **Google Gemini**, **Anthropic Claude + Free Local Embeddings**, **Ollama 100% Local**, or **OpenRouter**) and configure every task in one click.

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
3. Open **Models → Model Router** to configure your preferred provider (or use **Single-Provider Quick Setup** / 100% free local models).
4. Upload documents into any Knowledge Space (`General`, `HR & Payroll`, `Admin Vault`, or custom spaces) and start chatting with verifiable citations.

---

## 🛡️ Enterprise Security, Governance & Observability

### 2-Tier RBAC & Conflict Prevention
- **Sole Admin Tier (`sagar`)**: Full access to Command Center, Access Control, Model Router, Guardrails, and Audit Logs. Admin role duplication is blocked at the database and API layers.
- **Consumer Tier**: Unlimited custom consumer roles with per-space `Read`, `Upload`, and `Delete` permissions plus explicit **Role Conflict Rules** (`409 Conflict` when attempting to assign incompatible roles to the same user).
- **Scoped API Keys**: Generate user-bound keys (`atlas_sk_...`) for external integrations and MCP clients that inherit the owner's exact space permissions.

### Runtime Guardrails & Prompt Studio
- **Prompt Injection & RBAC-Bypass Shield**: Intercepts instruction-override and privilege-spoofing attempts before retrieval and logs blocked events.
- **Strict Grounded Mode**: Returns an explicit, customizable fallback response instead of hallucinating when retrieved confidence scores fall below threshold.
- **PII Redaction**: Optional automatic masking of SSNs, payment cards, emails, and phone numbers before calling external cloud LLM APIs (bypassed for local Ollama).
- **Enterprise Persona Presets**: Switch between *Strict Grounded Analyst*, *HR & Policy Assistant*, *Executive Brief*, *Technical Documentation Expert*, or a custom System Prompt.

### 4-Pillar Command Center
- **Performance**: `p50` / `p95` / `p99` end-to-end latency, error rate, daily activity bar chart, and per-stage latency spans (`Embedding`, `KG/Rewrite`, `Reranker`, `Chat`, `Vision`).
- **Financial Governance**: Estimated USD spend per model and per user (`$0.00` for local), cost per query, **Context Inflation Ratio (`Input : Output` tokens)**, and persistent **Embedding Cache Hit Rate**.
- **Retrieval Quality**: Citation coverage %, miss/fallback rate %, mode share, and the **Knowledge Gaps Queue** listing exact unanswered queries so admins know which documents to add next.
- **Operations & Audit**: Live re-ingestion/re-embedding jobs, CPU/Memory/Disk health, active session revocation, thumbs-up/down answer quality feedback, and an immutable **Audit Log** with CSV export.

---

## 📁 Project Structure

```text
Atlas/
├── atlas                          # Cross-platform self-bootstrapping CLI (macOS / Linux / Python)
├── atlas.bat                      # Windows launcher wrapper
├── docs/
│   └── ATLAS_GUIDE.md             # Complete in-app & searchable platform guide
├── backend/
│   ├── main.py                    # FastAPI server, RBAC routes, SSE streaming, Viewer & Docs APIs
│   ├── auth.py                    # 2-Tier RBAC, role conflicts, JWT sessions & scoped API keys
│   ├── governance.py              # Guardrails, PII redaction, prompt studio, feedback & audit logs
│   ├── documents_meta.py          # Document tags, AI summary cache & per-space original file archive
│   ├── conversations.py           # Folder-backed per-user conversation persistence
│   ├── telemetry.py               # Latency percentiles, USD cost estimation, jobs & server health
│   ├── config.py                  # Environment & storage path configuration
│   ├── requirements.txt           # Backend Python dependencies
│   ├── .env.example               # Example environment configuration
│   └── rag/
│       ├── model_router.py        # Multi-provider task router & resilient rerank orchestration
│       ├── reranker.py            # Pure-Python BM25, RRF fusion, calibrated Cross-Encoder & MMR
│       ├── vector_store.py        # Space- & document-scoped ChromaDB vector + hybrid store
│       ├── space_manager.py       # Hard-isolated per-space LightRAG / RAG-Anything pipelines
│       ├── embeddings.py          # Multi-provider embeddings with persistent diskcache stats
│       ├── ingestion.py           # Fast Vector document ingestion pipeline
│       ├── ingestion_enhanced.py  # Multimodal Knowledge Graph ingestion pipeline
│       └── raganything/           # Embedded RAG-Anything multimodal engine
└── frontend/
    ├── index.html                 # PWA metadata & typography (Instrument Serif, Plus Jakarta Sans, JetBrains Mono)
    ├── vite.config.ts             # Vite + Workbox PWA manifest & service worker config
    ├── public/icons/              # Custom Atlas icons (192, 512, maskable, Apple Touch, favicon)
    └── src/
        ├── App.tsx                # Role-aware desktop sidebar & mobile bottom navigation shell
        ├── hooks/usePwaInstall.tsx
        ├── components/
        │   ├── AtlasLogo.tsx
        │   ├── DocsGuideButton.tsx       # Top-right searchable Documentation Reader
        │   ├── DocumentViewerSheet.tsx   # In-app PDF/Image/MD/CSV viewer, tags, summarizer & chunks
        │   ├── PwaInstallControls.tsx    # Top-right Install App button & install prompt
        │   └── ui/                       # shadcn/ui primitives
        └── pages/
            ├── ChatPage.tsx              # Editorial chat, inline citations, source drawer & single-doc focus
            ├── DocumentsPage.tsx         # Space- & tag-filtered document library & multimodal upload
            ├── AnalyticsPage.tsx         # 4-Pillar Command Center & re-ingestion operations
            ├── AdminPage.tsx             # 2-Tier RBAC users, roles, conflicts, spaces, MCP keys & audit log
            ├── SettingsPage.tsx          # Model Router, Single-Provider setup, Smart Retrieval & Guardrails
            └── LoginPage.tsx             # First-run Super Admin setup & sign-in
```

> **Data Privacy Note:** Runtime data inside `backend/data/` (SQLite database, vector embeddings, knowledge graphs, archived files, and chat histories) and `.env` files are strictly excluded via `.gitignore` and never committed to source control.

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Python 3.10+, FastAPI, Uvicorn, Pydantic v2, SQLite (WAL), ChromaDB, LightRAG, RAG-Anything, SentenceTransformers, DiskCache, PyPDF |
| **Frontend** | React 18, TypeScript, Vite 5, Tailwind CSS, shadcn/ui (Radix UI), TanStack Query, Zustand, Lucide Icons, DOMPurify, Marked, Vite PWA (Workbox) |
| **AI Providers** | OpenAI, Anthropic Claude, Google Gemini, Ollama, LM Studio, NVIDIA NIM, Groq, OpenRouter, DeepSeek, Mistral AI, Together AI, Fireworks AI, xAI Grok, Perplexity, Cerebras, SambaNova, Cohere, Jina AI, Voyage AI, vLLM, Local SentenceTransformers & Cross-Encoder |

---

## 📚 Documentation

Full operational and end-user documentation is maintained in [docs/ATLAS_GUIDE.md](./docs/ATLAS_GUIDE.md) and is readable directly inside the application from the top-right **Docs** button on any screen.

---

## 🙏 Acknowledgments

Atlas builds upon the open-source ecosystem, including [LightRAG](https://github.com/HKUDS/LightRAG), [RAG-Anything](https://github.com/HKUDS/RAG-Anything), [ChromaDB](https://www.trychroma.com/), [FastAPI](https://fastapi.tiangolo.com/), and [shadcn/ui](https://ui.shadcn.com/).

---

<div align="center">
  <strong>Built by <a href="https://github.com/SrLimbachiya">Sr Limbachiya</a></strong>
</div>
