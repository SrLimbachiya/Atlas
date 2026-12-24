"""ChromaDB vector store wrapper for document storage and retrieval."""
import hashlib
import logging
from typing import Any, Dict, List, Optional, Tuple

import chromadb
from chromadb.config import Settings as ChromaSettings

from config import settings

logger = logging.getLogger(__name__)


class VectorStore:
    """Wrapper around ChromaDB for RAG document storage and similarity search."""

    def __init__(self, persist_dir: Optional[str] = None, collection_name: Optional[str] = None):
        """Initialize ChromaDB client and collection."""
        self.persist_dir = persist_dir or str(settings.chroma_path)
        self.collection_name = collection_name or settings.COLLECTION_NAME

        self.client = chromadb.PersistentClient(
            path=self.persist_dir,
            settings=ChromaSettings(anonymized_telemetry=False),
        )

        self.collection = self.client.get_or_create_collection(
            name=self.collection_name,
            metadata={"hnsw:space": "cosine"},
        )

        logger.info(f"VectorStore initialized: {self.collection_name} at {self.persist_dir}")

    def get_collection_dimension(self) -> Optional[int]:
        """Return the current vector dimensionality locked by ChromaDB, or None if empty."""
        try:
            if self.collection.count() == 0:
                return None
            sample = self.collection.get(limit=1, include=["embeddings"])
            embs = sample.get("embeddings")
            if embs is not None and len(embs) > 0:
                return len(embs[0])
        except Exception:
            pass
        return None

    def migrate_collection_dimension(
        self,
        reembed_fn=None,
        on_progress=None,
    ) -> int:
        """
        Safely recreate the ChromaDB collection when the active embedding model's dimensionality
        changes (e.g., 384d -> 768d -> 1024d -> 1536d), preserving and re-embedding all existing chunks.
        Returns the number of chunks migrated.
        """
        raw = self.collection.get(include=["documents", "metadatas"])
        old_ids = raw.get("ids") or []
        old_docs = raw.get("documents") or []
        old_metas = raw.get("metadatas") or []

        logger.warning(
            f"ChromaDB embedding dimension changed — recreating collection '{self.collection_name}' "
            f"and re-embedding {len(old_ids)} existing chunk(s)..."
        )
        self.client.delete_collection(name=self.collection_name)
        self.collection = self.client.get_or_create_collection(
            name=self.collection_name,
            metadata={"hnsw:space": "cosine"},
        )

        if not old_ids:
            return 0

        if reembed_fn is None:
            from rag import model_router
            reembed_fn = lambda batch: model_router.embed_texts_task_sync(batch, input_type="passage")

        batch_size = 32
        migrated = 0
        for start in range(0, len(old_ids), batch_size):
            b_ids = old_ids[start : start + batch_size]
            b_docs = old_docs[start : start + batch_size]
            b_metas = old_metas[start : start + batch_size]
            b_embs = reembed_fn(b_docs)
            self.collection.add(
                ids=b_ids,
                documents=b_docs,
                metadatas=b_metas,
                embeddings=b_embs,
            )
            migrated += len(b_ids)
            if on_progress:
                on_progress(migrated, len(old_ids))

        logger.info(f"Migrated {migrated} chunk(s) into new ChromaDB collection dimension.")
        return migrated

    def add_documents(
        self,
        documents: List[str],
        embeddings: List[List[float]],
        metadatas: List[Dict[str, Any]],
        ids: List[str],
    ) -> int:
        """Add documents to the vector store, auto-migrating ChromaDB if embedding dimension changed."""
        if not documents:
            return 0

        incoming_dim = len(embeddings[0]) if embeddings else None
        existing_dim = self.get_collection_dimension()
        if incoming_dim and existing_dim and incoming_dim != existing_dim:
            self.migrate_collection_dimension()

        try:
            self.collection.add(
                documents=documents,
                embeddings=embeddings,
                metadatas=metadatas,
                ids=ids,
            )
        except Exception as e:
            if "dimension" in str(e).lower():
                self.migrate_collection_dimension()
                self.collection.add(
                    documents=documents,
                    embeddings=embeddings,
                    metadatas=metadatas,
                    ids=ids,
                )
            else:
                raise
        return len(documents)

    def similarity_search(
        self,
        query_embedding: List[float],
        top_k: int = 10,
        filter_metadata: Optional[Dict[str, Any]] = None,
        similarity_threshold: float = 0.0,
        allowed_space_ids: Optional[List[str]] = None,
        allowed_doc_ids: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Perform similarity search and enforce space-level RBAC + optional document scoping."""
        if allowed_space_ids is not None and len(allowed_space_ids) == 0:
            return []
        if allowed_doc_ids is not None and len(allowed_doc_ids) == 0:
            return []

        # Fetch extra candidates when post-filtering by space or document IDs
        total = self.collection.count()
        if total == 0:
            return []
        multiplier = 6 if allowed_doc_ids is not None else (3 if allowed_space_ids is not None else 1)
        fetch_k = min(max(top_k * multiplier, 25 if allowed_doc_ids is not None else top_k), total)

        try:
            results = self.collection.query(
                query_embeddings=[query_embedding],
                n_results=fetch_k,
                where=filter_metadata,
                include=["documents", "metadatas", "distances"],
            )
        except Exception as e:
            if "dimension" in str(e).lower():
                logger.warning(f"Query dimension mismatch ({e}); auto-migrating collection to active embedding dimension...")
                self.migrate_collection_dimension()
                total = self.collection.count()
                if total == 0:
                    return []
                results = self.collection.query(
                    query_embeddings=[query_embedding],
                    n_results=min(fetch_k, total),
                    where=filter_metadata,
                    include=["documents", "metadatas", "distances"],
                )
            else:
                raise

        if not results["documents"] or not results["documents"][0]:
            return []

        ids = results["ids"][0]
        docs = results["documents"][0]
        metadatas = results["metadatas"][0]
        distances = results["distances"][0]

        allowed_set = set(allowed_space_ids) if allowed_space_ids is not None else None
        allowed_docs_set = set(allowed_doc_ids) if allowed_doc_ids is not None else None
        results_list = []
        for doc_id, doc, metadata, distance in zip(ids, docs, metadatas, distances):
            meta = metadata or {}
            doc_space = meta.get("space_id", "general")
            if allowed_set is not None and doc_space not in allowed_set:
                continue
            src_id = str(meta.get("source_id", doc_id))
            if allowed_docs_set is not None and src_id not in allowed_docs_set:
                continue
            similarity = 1.0 - distance
            if similarity >= similarity_threshold:
                results_list.append({
                    "id": doc_id,
                    "content": doc,
                    "metadata": meta,
                    "similarity": similarity,
                    "distance": distance,
                })
            if len(results_list) >= top_k:
                break

        return results_list

    def bm25_search(
        self,
        query: str,
        top_k: int = 15,
        allowed_space_ids: Optional[List[str]] = None,
        allowed_doc_ids: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Space-isolated BM25 lexical search over ChromaDB chunks with optional document scoping."""
        from rag.reranker import score_bm25

        if allowed_space_ids is not None and len(allowed_space_ids) == 0:
            return []
        if allowed_doc_ids is not None and len(allowed_doc_ids) == 0:
            return []
        if self.collection.count() == 0:
            return []

        raw = self.collection.get(include=["documents", "metadatas"])
        ids = raw.get("ids") or []
        docs = raw.get("documents") or []
        metas = raw.get("metadatas") or []

        allowed_set = set(allowed_space_ids) if allowed_space_ids is not None else None
        allowed_docs_set = set(allowed_doc_ids) if allowed_doc_ids is not None else None
        candidates: List[Dict[str, Any]] = []
        for doc_id, doc, meta in zip(ids, docs, metas):
            m = meta or {}
            doc_space = m.get("space_id", "general")
            if allowed_set is not None and doc_space not in allowed_set:
                continue
            src_id = str(m.get("source_id", doc_id))
            if allowed_docs_set is not None and src_id not in allowed_docs_set:
                continue
            candidates.append({"id": doc_id, "content": doc, "metadata": m, "similarity": 0.0})

        if not candidates:
            return []

        scores = score_bm25(query, candidates)
        hits = []
        for cand, s in zip(candidates, scores):
            if s > 0:
                cand["bm25_score"] = round(float(s), 4)
                hits.append(cand)

        hits.sort(key=lambda x: x["bm25_score"], reverse=True)
        return hits[:top_k]

    def hybrid_search(
        self,
        query: str,
        query_embedding: List[float],
        top_k: int = 15,
        alpha: float = 0.7,
        similarity_threshold: float = 0.0,
        allowed_space_ids: Optional[List[str]] = None,
        allowed_doc_ids: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Hybrid Dense Vector + BM25 Lexical search fused with Reciprocal Rank Fusion (RBAC-safe)."""
        from rag.reranker import fuse_hybrid_rrf

        dense = self.similarity_search(
            query_embedding,
            top_k=max(top_k, 15),
            similarity_threshold=similarity_threshold,
            allowed_space_ids=allowed_space_ids,
            allowed_doc_ids=allowed_doc_ids,
        )
        bm25 = self.bm25_search(
            query,
            top_k=max(top_k, 15),
            allowed_space_ids=allowed_space_ids,
            allowed_doc_ids=allowed_doc_ids,
        )
        return fuse_hybrid_rrf(dense, bm25, alpha=alpha, top_k=top_k)

    def get_document_count(self) -> int:
        """Get total number of documents in the collection."""
        return self.collection.count()

    def delete_document(self, document_id: str) -> bool:
        """Delete a document by its source ID (deletes all chunks)."""
        try:
            # Get all chunks for this document
            results = self.collection.get(
                where={"source_id": document_id},
                include=["metadatas"],
            )
            if results["ids"]:
                self.collection.delete(ids=results["ids"])
                return True
        except Exception as e:
            logger.error(f"Error deleting document {document_id}: {e}")
        return False

    def clear_all(self) -> int:
        """Clear all documents from the collection."""
        count = self.collection.count()
        if count > 0:
            self.client.delete_collection(self.collection_name)
            self.collection = self.client.create_collection(
                name=self.collection_name,
                metadata={"hnsw:space": "cosine"},
            )
        return count

    def get_all_documents(self, allowed_space_ids: Optional[List[str]] = None) -> List[Dict[str, Any]]:
        """Get all unique documents with their metadata, optionally filtered by allowed spaces."""
        if allowed_space_ids is not None and len(allowed_space_ids) == 0:
            return []
        results = self.collection.get(include=["metadatas", "documents"])
        allowed_set = set(allowed_space_ids) if allowed_space_ids is not None else None

        doc_map: Dict[str, Dict[str, Any]] = {}
        for doc_id, metadata, content in zip(
            results["ids"], results["metadatas"], results["documents"]
        ):
            doc_space = (metadata or {}).get("space_id", "general")
            if allowed_set is not None and doc_space not in allowed_set:
                continue
            source_id = metadata.get("source_id", doc_id)
            if source_id not in doc_map:
                doc_map[source_id] = {
                    "id": source_id,
                    "name": metadata.get("source_name", source_id),
                    "type": metadata.get("doc_type", "unknown"),
                    "size": metadata.get("file_size", 0),
                    "chunks": 0,
                    "created_at": metadata.get("created_at", ""),
                    "sample_content": content[:200] + "..." if len(content) > 200 else content,
                    "space_id": doc_space,
                }
            doc_map[source_id]["chunks"] += 1

        return list(doc_map.values())

    def get_document_space(self, document_id: str) -> Optional[str]:
        """Return the space_id for a ChromaDB document if it exists."""
        results = self.collection.get(where={"source_id": document_id}, include=["metadatas"], limit=1)
        if results["ids"] and results["metadatas"]:
            return (results["metadatas"][0] or {}).get("space_id", "general")
        return None

    def get_document_chunks(
        self,
        document_id: str,
        allowed_space_ids: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Return all stored chunks for a document ordered by chunk_index, enforcing allowed_space_ids."""
        results = self.collection.get(
            where={"source_id": document_id},
            include=["documents", "metadatas"],
        )
        ids = results.get("ids") or []
        docs = results.get("documents") or []
        metas = results.get("metadatas") or []
        allowed_set = set(allowed_space_ids) if allowed_space_ids is not None else None

        chunks: List[Dict[str, Any]] = []
        for idx, (cid, text, meta) in enumerate(zip(ids, docs, metas)):
            m = meta or {}
            sp = m.get("space_id", "general")
            if allowed_set is not None and sp not in allowed_set:
                continue
            content = text or ""
            chunk_idx = m.get("chunk_index", idx)
            try:
                chunk_idx = int(chunk_idx)
            except (TypeError, ValueError):
                chunk_idx = idx
            chunks.append(
                {
                    "id": cid,
                    "chunkIndex": chunk_idx,
                    "content": content,
                    "charCount": len(content),
                    "wordCount": len(content.split()),
                    "spaceId": sp,
                    "sourceName": m.get("source_name", document_id),
                }
            )
        chunks.sort(key=lambda c: c["chunkIndex"])
        return chunks

    def get_stats(self) -> Dict[str, Any]:
        """Get vector store statistics."""
        count = self.collection.count()
        docs = self.get_all_documents()

        total_chunks = sum(d["chunks"] for d in docs)
        total_size = sum(d["size"] for d in docs)

        return {
            "total_documents": len(docs),
            "total_chunks": total_chunks,
            "total_size_bytes": total_size,
            "collection_name": self.collection_name,
        }


_vector_store_instance: Optional[VectorStore] = None


def get_vector_store() -> VectorStore:
    """Get singleton VectorStore instance."""
    global _vector_store_instance
    if _vector_store_instance is None:
        _vector_store_instance = VectorStore()
    return _vector_store_instance