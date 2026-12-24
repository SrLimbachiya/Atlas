"""Configuration management for the RAG backend."""
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent
ENV_FILE_PATH = BACKEND_DIR / ".env"
DEFAULT_DATA_DIR = BACKEND_DIR / "data"


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE_PATH),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # App
    DEBUG: bool = True
    API_V1_STR: str = "/api/v1"
    CORS_ORIGINS: List[str] = Field(
        default=["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    # OpenAI
    OPENAI_API_KEY: Optional[str] = None
    OPENAI_ORG_ID: Optional[str] = None

    # Models
    EMBEDDING_MODEL: str = "text-embedding-3-small"
    LOCAL_EMBEDDING_MODEL: str = "intfloat/multilingual-e5-base"
    LOCAL_EMBEDDING_DIMENSIONS: int = 768
    GENERATION_MODEL: str = "gpt-4o-mini"
    RERANKER_MODEL: str = "jinaai/jina-reranker-v2-base-multilingual"

    # Vector Store
    CHROMA_PERSIST_DIR: str = "./data/chroma_db"
    COLLECTION_NAME: str = "rag_documents"

    # Chunking
    CHUNK_SIZE: int = 500
    CHUNK_OVERLAP: int = 50

    # Retrieval
    TOP_K: int = 10
    RERANK_TOP_K: int = 5
    SIMILARITY_THRESHOLD: float = 0.0

    # Generation
    TEMPERATURE: float = 0.1
    MAX_TOKENS: int = 1000
    STREAM_ENABLED: bool = True

    # Paths
    DATA_DIR: str = "./data"
    UPLOAD_DIR: str = "./data/uploads"

    # ATLAS Integration
    # Parser Configuration
    PARSER_TYPE: str = "omni"  # omni, mineru, docling, paddleocr
    PARSE_METHOD: str = "auto"  # auto, ocr, txt
    PARSER_OUTPUT_DIR: str = "./data/parser_output"
    MINERU_BACKEND: Optional[str] = None  # pipeline, vlm-http-client
    MINERU_VLM_URL: Optional[str] = None
    MINERU_SOURCE: Optional[str] = None
    DISPLAY_CONTENT_STATS: bool = True

    # Multimodal Processing
    ENABLE_IMAGE_PROCESSING: bool = True
    ENABLE_TABLE_PROCESSING: bool = True
    ENABLE_EQUATION_PROCESSING: bool = True
    ENABLE_AUDIO_PROCESSING: bool = False
    ENABLE_VIDEO_PROCESSING: bool = False
    MERGE_CONTINUED_TABLES: bool = False
    MULTIMODAL_KG_EXTRACTION_MODE: str = "legacy"  # legacy, packed, per_item, skip
    MAX_PARALLEL_MODAL_ITEMS: Optional[int] = None

    # Context Extraction
    CONTEXT_WINDOW: int = 1
    CONTEXT_MODE: str = "page"  # page, chunk
    MAX_CONTEXT_TOKENS: int = 2000
    MAX_TABLE_TOKENS: int = 0  # 0 = unlimited
    MAX_MODAL_CONTENT_TOKENS: int = 0
    INCLUDE_HEADERS: bool = True
    INCLUDE_CAPTIONS: bool = True

    # Batch Processing
    MAX_CONCURRENT_FILES: int = 2
    SUPPORTED_FILE_EXTENSIONS: List[str] = Field(
        default=[
            ".pdf", ".jpg", ".jpeg", ".png", ".bmp", ".tiff", ".tif", ".gif", ".webp",
            ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx",
            ".txt", ".md",
            ".mp3", ".wav", ".flac", ".m4a", ".ogg", ".wma", ".aac", ".opus",
            ".mp4", ".mov", ".webm", ".avi", ".mkv", ".flv", ".wmv", ".m4v",
        ]
    )
    RECURSIVE_FOLDER_PROCESSING: bool = True

    # ASR Configuration
    ASR_MODE: str = "local"  # local, online, custom
    ASR_MODEL: str = ""
    ASR_API_KEY: str = ""
    ASR_BASE_URL: str = ""
    ASR_LANGUAGE: str = ""

    # Prompt Configuration
    PROMPT_LANGUAGE: Optional[str] = None
    CUSTOM_PROMPTS: Optional[dict] = None
    ENTITY_TYPES: Optional[List[str]] = None

    # LightRAG / Knowledge Graph
    ENABLE_KNOWLEDGE_GRAPH: bool = True
    LIGHTRAG_WORKING_DIR: str = "./data/lightrag"

    def _resolve_dir(self, raw: str) -> Path:
        """Resolve relative data paths against backend/ so CWD never splits storage."""
        p = Path(raw)
        if not p.is_absolute():
            p = (BACKEND_DIR / p).resolve()
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def chroma_path(self) -> Path:
        """Get ChromaDB persist directory as Path."""
        return self._resolve_dir(self.CHROMA_PERSIST_DIR)

    @property
    def data_path(self) -> Path:
        """Get data directory as Path."""
        return self._resolve_dir(self.DATA_DIR)

    @property
    def upload_path(self) -> Path:
        """Get upload directory as Path."""
        return self._resolve_dir(self.UPLOAD_DIR)

    @property
    def parser_output_path(self) -> Path:
        """Get parser output directory as Path."""
        return self._resolve_dir(self.PARSER_OUTPUT_DIR)

    @property
    def lightrag_path(self) -> Path:
        """Get LightRAG working directory as Path."""
        return self._resolve_dir(self.LIGHTRAG_WORKING_DIR)


def persist_env_updates(updates: Dict[str, Any]) -> None:
    """Persist runtime config updates cleanly into backend/.env."""
    if not updates:
        return
    ENV_FILE_PATH.parent.mkdir(parents=True, exist_ok=True)
    lines = ENV_FILE_PATH.read_text(encoding="utf-8").splitlines() if ENV_FILE_PATH.exists() else []

    remaining = {k.upper(): v for k, v in updates.items() if v is not None}
    new_lines: List[str] = []

    def _fmt(val: Any) -> str:
        if isinstance(val, bool):
            return "true" if val else "false"
        return str(val)

    for line in lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip().upper()
            if key in remaining:
                new_lines.append(f"{key}={_fmt(remaining.pop(key))}")
                continue
        new_lines.append(line)

    for key, val in remaining.items():
        new_lines.append(f"{key}={_fmt(val)}")

    ENV_FILE_PATH.write_text("\n".join(new_lines) + "\n", encoding="utf-8")


@lru_cache
def get_settings() -> Settings:
    """Get cached settings instance."""
    return Settings()


settings = get_settings()