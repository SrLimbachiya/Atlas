# RAG PWA + FastAPI

A production-ready, mobile-first Retrieval-Augmented Generation (RAG) chat application as a Progressive Web App (PWA) with a FastAPI backend.

## Features

- **PWA Support**: Installable, works offline, auto-updates
- **Mobile-First Design**: Responsive, touch-friendly, safe-area aware
- **Streaming Chat**: Server-Sent Events for real-time responses
- **Document Citations**: Expandable sources with similarity scores
- **Document Management**: Drag-drop upload, multiple formats, chunking options
- **Settings**: Model selection, retrieval params, generation config, API keys
- **Analytics**: Stats, storage usage, performance metrics
- **Dark Mode**: Light/Dark/System with persistence
- **TypeScript**: Full type safety across frontend and backend

## Tech Stack

### Frontend
- Vite + React 18 + TypeScript
- Tailwind CSS (custom design system)
- Zustand (client state)
- TanStack Query (server state)
- Lucide React (icons)
- marked (markdown rendering)
- date-fns (relative time)
- Workbox (service worker)

### Backend
- FastAPI + Uvicorn
- ChromaDB (vector storage)
- OpenAI (embeddings + generation)
- sentence-transformers (cross-encoder reranking)
- diskcache (embedding cache)
- pypdf (PDF parsing)

## Quick Start

### Prerequisites
- Python 3.11+
- Node.js 18+
- OpenAI API key

### Backend Setup
```bash
cd backend
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env and add your OPENAI_API_KEY
python main.py
```
Server runs at http://localhost:8000

### Frontend Setup
```bash
cd frontend
npm install
npm run dev
```
App runs at http://localhost:5173 (proxies `/api` to backend)

## Project Structure

```
rag-pwa-fastapi/
├── frontend/                    # Vite + React + PWA
│   ├── public/                  # Icons, manifest, favicon
│   ├── src/
│   │   ├── components/ui/       # Reusable UI components
│   │   ├── pages/               # Page components
│   │   ├── stores/              # Zustand stores
│   │   ├── lib/                 # API, types, utils
│   │   ├── App.tsx              # Layout, routing
│   │   ├── main.tsx             # Entry point
│   │   └── index.css            # Tailwind + custom styles
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   └── tsconfig.json
│
├── backend/                     # FastAPI
│   ├── rag/
│   │   ├── vector_store.py      # ChromaDB wrapper
│   │   ├── embeddings.py        # Embeddings + cache
│   │   ├── ingestion.py         # Parse, chunk, embed, store
│   │   ├── generation.py        # OpenAI streaming chat
│   │   └── reranker.py          # CrossEncoder
│   ├── main.py                  # FastAPI app, endpoints
│   ├── config.py                # Pydantic Settings
│   ├── requirements.txt
│   └── .env.example
│
└── README.md
```

## Configuration

### Backend (.env)
```bash
# OpenAI (required)
OPENAI_API_KEY=sk-...

# Models
EMBEDDING_MODEL=text-embedding-3-small
GENERATION_MODEL=gpt-4o-mini
RERANKER_MODEL=cross-encoder/ms-marco-MiniLM-L-6-v2

# Vector Store
CHROMA_PERSIST_DIR=./data/chroma_db
COLLECTION_NAME=rag_documents

# Chunking
CHUNK_SIZE=500
CHUNK_OVERLAP=50

# Retrieval
TOP_K=10
RERANK_TOP_K=5
SIMILARITY_THRESHOLD=0.0

# Generation
TEMPERATURE=0.1
MAX_TOKENS=1000
STREAM_ENABLED=true
```

### Frontend (Vite)
- Proxy: `/api` → `http://localhost:8000`
- PWA: Auto-generated manifest, service worker
- Build output: `dist/`

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Health check |
| GET | `/api/stats` | System statistics |
| GET | `/api/config` | Current configuration |
| PATCH | `/api/config` | Update configuration |
| POST | `/api/chat` | Non-streaming chat |
| POST | `/api/chat/stream` | SSE streaming chat |
| GET | `/api/documents` | List documents |
| POST | `/api/documents/ingest` | Upload & index |
| DELETE | `/api/documents/{id}` | Delete document |
| DELETE | `/api/documents` | Clear all |
| DELETE | `/api/cache` | Clear embedding cache |
| POST | `/api/test-connection` | Test OpenAI key |
| POST | `/api/evaluation/run` | Run evaluation |

## Streaming Protocol (SSE)

```
data: {"type": "content", "content": "Hello"}
data: {"type": "content", "content": " world"}
data: {"type": "citation", "citation": {...}}
data: {"type": "metadata", "metadata": {...}}
data: {"type": "done"}
data: {"type": "error", "error": "..."}
```

## Document Ingestion Pipeline

1. **Extract text** (by extension: txt/md/pdf/json/yaml/code)
2. **Chunk** (recursive character splitting, configurable size/overlap)
3. **Embed** (OpenAI or local, with diskcache)
4. **Store** (ChromaDB with metadata: source, type, chunk_index, hash)
5. **Return** stats (files, chunks, errors)

## Deployment

### Development
```bash
# Backend
cd backend && python main.py

# Frontend
cd frontend && npm run dev
```

### Production

#### Backend (Docker)
```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt . && pip install --no-cache-dir -r requirements.txt
COPY . .
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
```

#### Frontend (Static)
```bash
cd frontend && npm run build
# Deploy dist/ to Vercel/Netlify/Cloudflare Pages
# Set VITE_API_URL=https://your-api.com
```

### Production Checklist
- [ ] `DEBUG=false`
- [ ] Proper `CORS_ORIGINS` for your domain
- [ ] HTTPS everywhere
- [ ] Secrets management (not `.env` in repo)
- [ ] ChromaDB persistence volume
- [ ] Rate limiting (slowapi)
- [ ] Structured logging + monitoring
- [ ] PWA icons generated (192/512px PNG)

## Development

### Code Quality
```bash
# Frontend
cd frontend
npm run lint

# Backend
cd backend
# Add your preferred linter (ruff, black, etc.)
```

### Adding New Features
1. Define types in `frontend/src/lib/types.ts`
2. Add API endpoints in `backend/main.py`
3. Create TanStack Query hooks in `frontend/src/lib/api.ts`
4. Build UI components in `frontend/src/components/ui/`
5. Create pages in `frontend/src/pages/`

## License

MIT