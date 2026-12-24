"""OpenAI chat generation with streaming support for RAG."""
import json
import logging
import time
from typing import Any, AsyncGenerator, Dict, List, Optional

from openai import AsyncOpenAI
from openai.types.chat import ChatCompletionChunk

from config import settings

logger = logging.getLogger(__name__)


class GenerationProvider:
    """Handles chat completion generation with RAG context."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
    ):
        self.api_key = api_key or settings.OPENAI_API_KEY
        self.model = model or settings.GENERATION_MODEL
        self.temperature = temperature if temperature is not None else settings.TEMPERATURE
        self.max_tokens = max_tokens or settings.MAX_TOKENS
        self.client = AsyncOpenAI(api_key=self.api_key) if self.api_key else None

    def build_system_prompt(self) -> str:
        """Build the system prompt for multilingual grounded RAG."""
        return """You are ATLAS, a multilingual AI assistant that answers questions based on the provided context documents.
Follow these guidelines:
1. Answer ONLY using the provided context. If the context doesn't contain the answer, say so.
2. Cite your sources using the citation format [1], [2], etc. corresponding to the provided documents.
3. Always respond in the exact same language and script as the user's question (e.g., Hindi, Gujarati, Bengali, Assamese, English, Arabic, CJK, etc.), even if the retrieved documents are in a different language.
4. Preserve exact names, numbers, dates, and quoted terms accurately.
5. Don't make up information not in the context."""

    def build_user_prompt(self, query: str, context: List[Dict[str, Any]]) -> str:
        """Build user prompt with context."""
        if not context:
            return f"Question: {query}\n\nNo relevant context found."

        context_parts = []
        unique_sources: List[str] = []
        for i, doc in enumerate(context, 1):
            source = doc.get("metadata", {}).get("source_name", f"Document {i}")
            if source and source not in unique_sources:
                unique_sources.append(source)
            content = doc.get("content", "")
            context_parts.append(f"[{i}] Source: {source}\n{content}")

        context_str = "\n\n---\n\n".join(context_parts)
        multi_source_hint = ""
        if len(unique_sources) >= 2:
            listed = ", ".join(unique_sources[:5])
            multi_source_hint = (
                f"\nNote: Excerpts span {len(unique_sources)} distinct documents ({listed}). "
                "If details, states, or numbers differ across them or the question is ambiguous, "
                "clearly note the difference with citations and include an `atlas-clarify` block asking which document/scope the user wants to focus on."
            )

        return f"""Context documents:
{context_str}

Question: {query}

Answer the question using only the provided context. Cite sources as [1], [2], etc.{multi_source_hint}"""

    async def generate(
        self,
        query: str,
        context: List[Dict[str, Any]],
        stream: bool = True,
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """Generate response, optionally streaming."""
        if not self.client:
            yield {"type": "error", "error": "OpenAI API key not configured"}
            return

        messages = [
            {"role": "system", "content": self.build_system_prompt()},
            {"role": "user", "content": self.build_user_prompt(query, context)},
        ]

        try:
            start_time = time.time()
            token_count = 0

            if stream:
                stream_response = await self.client.chat.completions.create(
                    model=self.model,
                    messages=messages,
                    temperature=self.temperature,
                    max_tokens=self.max_tokens,
                    stream=True,
                )

                async for chunk in stream_response:
                    if chunk.choices and chunk.choices[0].delta.content:
                        content = chunk.choices[0].delta.content
                        token_count += 1
                        yield {"type": "content", "content": content}

                latency = time.time() - start_time
                yield {
                    "type": "metadata",
                    "metadata": {
                        "model": self.model,
                        "tokens": token_count,
                        "latency_ms": int(latency * 1000),
                    },
                }
                yield {"type": "done"}

            else:
                response = await self.client.chat.completions.create(
                    model=self.model,
                    messages=messages,
                    temperature=self.temperature,
                    max_tokens=self.max_tokens,
                    stream=False,
                )

                content = response.choices[0].message.content or ""
                token_count = response.usage.total_tokens if response.usage else len(content.split())

                yield {"type": "content", "content": content}
                yield {
                    "type": "metadata",
                    "metadata": {
                        "model": self.model,
                        "tokens": token_count,
                        "latency_ms": int((time.time() - start_time) * 1000),
                    },
                }
                yield {"type": "done"}

        except Exception as e:
            logger.error(f"Generation error: {e}")
            yield {"type": "error", "error": str(e)}


async def test_openai_connection(api_key: Optional[str] = None) -> Dict[str, Any]:
    """Test OpenAI API connection."""
    key = api_key or settings.OPENAI_API_KEY
    if not key:
        return {"success": False, "error": "No API key provided"}

    try:
        client = AsyncOpenAI(api_key=key)
        response = await client.chat.completions.create(
            model=settings.GENERATION_MODEL,
            messages=[{"role": "user", "content": "Hello"}],
            max_tokens=5,
        )
        return {
            "success": True,
            "model": settings.GENERATION_MODEL,
            "response": response.choices[0].message.content,
        }
    except Exception as e:
        return {"success": False, "error": str(e)}