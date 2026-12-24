# Third-Party Open-Source Notices & Model Licensing

ATLAS is original software licensed under the MIT License (see `LICENSE`).
It integrates with standard open-source libraries and optional user-selected AI models/providers.
All trademarks, product names, and model names belong to their respective owners.

## Core Frontend Libraries
- **React / React DOM / React Router** — MIT License
- **Vite / TypeScript / Tailwind CSS** — MIT License
- **Radix UI Primitives & shadcn/ui patterns** — MIT License
- **Lucide Icons** — ISC License
- **TanStack React Query / Zustand / Sonner / marked / DOMPurify** — MIT / Apache-2.0 / MPL-2.0

## Core Backend Libraries
- **FastAPI / Starlette / Pydantic / Uvicorn** — MIT / BSD Licenses
- **ChromaDB** — Apache-2.0 License
- **LightRAG** — MIT License
- **Sentence-Transformers / PyTorch / HuggingFace Hub** — Apache-2.0 / BSD Licenses
- **PyPDFium2 / pypdf / python-docx / openpyxl / python-pptx** — Apache-2.0 / BSD / MIT Licenses
- **Docling** (optional) — MIT License

## Optional Local Models (User-Downloaded Only)
ATLAS does not bundle or auto-download model weights. When a user explicitly downloads a local model from HuggingFace via Settings -> Local Models, the upstream model license applies:
- **`intfloat/multilingual-e5-base` / `small` / `large`** — MIT License (permissive; commercial use permitted)
- **`BAAI/bge-m3` / `BAAI/bge-reranker-v2-m3` / `BAAI/bge-base-en-v1.5`** — MIT License (permissive; commercial use permitted)
- **`Snowflake/snowflake-arctic-embed-m-v1.5`** — Apache-2.0 License (permissive; commercial use permitted)
- **`sentence-transformers/all-MiniLM-L6-v2` / `paraphrase-multilingual-MiniLM-L12-v2`** — Apache-2.0 License
- **`jinaai/jina-reranker-v2-base-multilingual`** — **CC-BY-NC-4.0 (Non-Commercial)** unless licensed commercially from Jina AI. For commercial deployments, select **`BAAI/bge-reranker-v2-m3`** (MIT) or an API reranker instead.

## Optional Third-Party Model Providers
Provider API keys (OpenAI, Anthropic, Google Gemini, NVIDIA NIM, OpenRouter, Groq, Mistral, Cohere, etc.) are supplied by the user and governed by each provider's Terms of Service. ATLAS is an independent open-source application and is not affiliated with or endorsed by any third-party AI provider.
