"""
Atlas Omni-Parse — Universal Multimodal Document, Image & Screenshot Parser.

Handles anything thrown at Atlas cleanly and losslessly:
  1. Digital PDFs            -> Native pypdfium2 / pypdf UTF-8 extraction (Unicode NFC)
  2. Scanned & Hybrid PDFs   -> Per-page sparse-text detection -> 200 DPI page render -> Vision VLM / Docling OCR
  3. Images & Screenshots    -> PNG, JPG, WebP, TIFF, BMP, GIF (scanned docs, code snapshots,
                                conversation screenshots, desktop/dashboard screenshots,
                                blueprints/plans/diagrams, math equations, handwritten notes)
  4. Office Documents        -> Native python-docx (tables + paragraphs), openpyxl (multi-sheet MD tables),
                                python-pptx (slides + tables + presenter notes)
  5. Markdown / Code / Data  -> MD, TXT, CSV, TSV, JSON, YAML, HTML/XML (BeautifulSoup), 30+ code languages
  6. Audio / Video           -> Faster-Whisper ASR when available, graceful fallback otherwise
  7. Unknown / Any file      -> UTF-8 sniff -> Docling universal converter -> clear error (never garbage bytes)
"""

from __future__ import annotations

import asyncio
import base64
import csv
import io
import logging
import mimetypes
import unicodedata
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff", ".tif", ".gif", ".heic", ".avif"}
TEXT_CODE_EXTENSIONS = {
    ".txt", ".md", ".markdown", ".rst", ".log", ".env", ".ini", ".cfg", ".conf", ".toml",
    ".json", ".jsonl", ".yaml", ".yml",
    ".py", ".js", ".ts", ".jsx", ".tsx", ".mjs", ".cjs",
    ".java", ".kt", ".go", ".rs", ".c", ".h", ".cpp", ".hpp", ".cs", ".rb", ".php", ".swift",
    ".sql", ".sh", ".bash", ".zsh", ".ps1", ".bat", ".css", ".scss", ".less", ".graphql",
    ".dockerfile", ".makefile", ".gitignore",
}
HTML_EXTENSIONS = {".html", ".htm", ".xhtml", ".xml", ".svg"}
CSV_EXTENSIONS = {".csv", ".tsv"}
AUDIO_EXTENSIONS = {".mp3", ".wav", ".flac", ".m4a", ".ogg", ".wma", ".aac", ".opus"}
VIDEO_EXTENSIONS = {".mp4", ".mov", ".webm", ".avi", ".mkv", ".flv", ".wmv", ".m4v"}

# Adaptive Vision VLM prompt engineered for every visual artifact type + 100+ languages
OMNI_VISION_PROMPT = """You are Atlas Omni-Parse, an ultra-accurate universal document & visual extraction engine.
Carefully inspect this image and convert ALL meaningful information into clean, structured GitHub-Flavored Markdown so it can be searched and cited accurately.

First identify the visual category internally and follow the matching rules:
1. **Scanned Document / PDF Page / Form / Receipt / Invoice**:
   - Transcribe ALL text faithfully in its **exact original language and script** (English, Hindi/हिन्दी, Gujarati/ગુજરાતી, Bengali/বাংলা, Assamese/অসমীয়া, Arabic, CJK, etc.). Do NOT translate away original text.
   - Preserve headings, bullet lists, key-value fields, stamps, dates, amounts, and reconstruct ALL tables as clean Markdown tables.
2. **Conversation Screenshot (WhatsApp / Slack / Teams / iMessage / Chat / Email)**:
   - Identify app/channel/chat title if visible.
   - Reconstruct every message in chronological order with clear sender attribution (`**Sender** (timestamp): message`), distinguishing left vs. right bubbles, quoted replies, reactions, and attachment labels.
3. **Code Snapshot / Terminal / IDE Screenshot**:
   - Note the filename, tab, or terminal command if visible.
   - Transcribe ALL code and error output **verbatim** inside properly tagged fenced code blocks (e.g., ```python, ```ts, ```bash) preserving exact indentation, symbols, and line numbers/errors.
4. **Desktop / Web App / Dashboard Screenshot**:
   - Record the application name, page title, or URL if visible.
   - Extract all KPI numbers, chart values/trends, table rows, sidebar labels, notifications, and error banners in structured Markdown.
5. **Plans / Blueprints / Architecture Diagrams / Flowcharts / Mind Maps**:
   - Extract the title block, legend, scale/units, every labeled room/node/component, exact dimensions/measurements, directional arrows/connections (`A -> B: label`), and spatial relationships.
6. **Math Equations / Scientific Figures / Handwriting**:
   - Convert every mathematical formula into exact LaTeX (`$...$` inline or `$$...$$` display) and preserve variable definitions, axis labels, and captions.

Rules:
- Start with a concise 1-line tag: `<!-- type: <detected_type> -->` (e.g. `scanned_document`, `conversation_screenshot`, `code_snapshot`, `desktop_screenshot`, `plan_diagram`, `equation_sheet`, `photo`).
- Output ONLY the extracted structured Markdown content — no conversational filler or preamble.
- Never invent or hallucinate text that is not visibly present; mark genuinely illegible words as `[illegible]`."""


def clean_unicode_text(text: str) -> str:
    """Canonical Unicode NFC normalization preserving Indic ZWJ/ZWNJ conjuncts."""
    if not text:
        return ""
    text = text.replace("\ufeff", "").replace("\x00", "").replace("\u00ad", "")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return unicodedata.normalize("NFC", text)


def _prepare_image_data_uri(img_source: Path | bytes, max_edge: int = 2048) -> Tuple[str, Dict[str, Any]]:
    """Load and smartly resize an image (path or raw bytes) to a crisp base64 data URI."""
    from PIL import Image

    if isinstance(img_source, Path):
        img = Image.open(img_source)
    else:
        img = Image.open(io.BytesIO(img_source))

    orig_w, orig_h = img.size
    fmt = (img.format or "PNG").upper()

    # Convert palette / CMYK / RGBA cleanly for JPEG or PNG
    if img.mode not in ("RGB", "L"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            rgba = img.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[-1])
            img = bg
        else:
            img = img.convert("RGB")
    elif img.mode == "L":
        img = img.convert("RGB")

    # Downscale ultra-large 4K+ scans while keeping text razor-sharp
    if max(img.size) > max_edge:
        img.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)

    buf = io.BytesIO()
    # Keep PNG for small/sharp UI or code screenshots, high-quality JPEG for large photos/scans
    if fmt == "PNG" and max(img.size) <= 1600:
        img.save(buf, format="PNG", optimize=True)
        mime = "image/png"
    else:
        img.save(buf, format="JPEG", quality=90, optimize=True)
        mime = "image/jpeg"

    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:{mime};base64,{b64}", {
        "width": orig_w,
        "height": orig_h,
        "format": fmt,
    }


async def _extract_visual_with_vlm(
    img_source: Path | bytes,
    *,
    context_hint: str = "",
    user_id: str = "system",
    username: str = "system",
    space_id: str = "general",
) -> Tuple[Optional[str], Optional[str], Dict[str, Any]]:
    """Use Atlas's configured Vision (VLM) model to extract structured Markdown from any image/page."""
    from rag import model_router

    data_uri, img_meta = await asyncio.to_thread(_prepare_image_data_uri, img_source)
    prompt = OMNI_VISION_PROMPT
    if context_hint:
        prompt = f"{OMNI_VISION_PROMPT}\n\nFile / Page Context: {context_hint}"

    messages = [
        {
            "role": "user",
            "content": [
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": data_uri}},
            ],
        }
    ]

    try:
        res = await model_router.call_llm_task(
            "vision",
            messages,
            user_id=user_id,
            username=username,
            space_id=space_id,
            temperature=0.0,
            max_tokens=2048,
        )
        text = clean_unicode_text(res.get("content") or "").strip()
        if text:
            return text, f"vlm:{res.get('provider')}/{res.get('model')}", img_meta
        return None, None, img_meta
    except Exception as e:
        logger.info(f"Omni-Parse Vision VLM unavailable ({e}); trying offline OCR/layout fallback")
        return None, None, img_meta


def _extract_with_docling_sync(file_path: Path) -> Optional[str]:
    """Offline fallback using installed Docling DocumentConverter (PDF layout, tables, images, Office)."""
    try:
        from docling.document_converter import DocumentConverter

        converter = DocumentConverter()
        result = converter.convert(str(file_path))
        md = result.document.export_to_markdown() if result and result.document else ""
        md = clean_unicode_text(md).strip()
        return md or None
    except Exception as e:
        logger.debug(f"Docling fallback skipped for {file_path.name}: {e}")
        return None


def _extract_docx_sync(file_path: Path) -> Tuple[str, Dict[str, Any]]:
    """Native lossless Word (.docx) extraction preserving headings, paragraphs, and Markdown tables."""
    from docx import Document as DocxDocument

    doc = DocxDocument(str(file_path))
    parts: List[str] = []

    # Preserve document order across paragraphs and tables
    from docx.oxml.text.paragraph import CT_P
    from docx.oxml.table import CT_Tbl
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    table_count = 0
    for child in doc.element.body.iterchildren():
        if isinstance(child, CT_P):
            p = Paragraph(child, doc)
            txt = p.text.strip()
            if not txt:
                continue
            style_name = (p.style.name or "").lower() if p.style else ""
            if "heading 1" in style_name:
                parts.append(f"# {txt}")
            elif "heading 2" in style_name:
                parts.append(f"## {txt}")
            elif "heading 3" in style_name:
                parts.append(f"### {txt}")
            else:
                parts.append(txt)
        elif isinstance(child, CT_Tbl):
            tbl = Table(child, doc)
            rows = [[cell.text.strip().replace("\n", " ") for cell in row.cells] for row in tbl.rows]
            if rows:
                table_count += 1
                header = "| " + " | ".join(rows[0]) + " |"
                sep = "| " + " | ".join(["---"] * len(rows[0])) + " |"
                body = ["| " + " | ".join(r[: len(rows[0])]) + " |" for r in rows[1:]]
                parts.append("\n".join([header, sep, *body]))

    return clean_unicode_text("\n\n".join(parts)), {"tables": table_count, "parser": "python-docx"}


def _extract_xlsx_sync(file_path: Path) -> Tuple[str, Dict[str, Any]]:
    """Native Excel (.xlsx) extraction converting each worksheet into clean Markdown tables."""
    import openpyxl

    wb = openpyxl.load_workbook(str(file_path), data_only=True, read_only=True)
    sections: List[str] = []
    sheet_names = list(wb.sheetnames)
    for name in sheet_names:
        ws = wb[name]
        rows: List[List[str]] = []
        for r in ws.iter_rows(values_only=True):
            vals = ["" if v is None else str(v).strip().replace("\n", " ") for v in r]
            if any(vals):
                rows.append(vals)
        if not rows:
            continue
        col_count = max(len(r) for r in rows)
        norm_rows = [r + [""] * (col_count - len(r)) for r in rows]
        header = "| " + " | ".join(norm_rows[0]) + " |"
        sep = "| " + " | ".join(["---"] * col_count) + " |"
        body = ["| " + " | ".join(r) + " |" for r in norm_rows[1:]]
        sections.append(f"## Sheet: {name}\n\n" + "\n".join([header, sep, *body]))
    wb.close()
    return clean_unicode_text("\n\n".join(sections)), {"sheets": len(sheet_names), "parser": "openpyxl"}


def _extract_pptx_sync(file_path: Path) -> Tuple[str, Dict[str, Any]]:
    """Native PowerPoint (.pptx) extraction preserving slide titles, body text, tables, and notes."""
    from pptx import Presentation

    prs = Presentation(str(file_path))
    slides_out: List[str] = []
    for idx, slide in enumerate(prs.slides, 1):
        lines: List[str] = [f"## Slide {idx}"]
        for shape in slide.shapes:
            if getattr(shape, "has_text_frame", False) and shape.text_frame:
                txt = shape.text_frame.text.strip()
                if txt:
                    lines.append(txt)
            if getattr(shape, "has_table", False) and shape.table:
                rows = [[cell.text.strip().replace("\n", " ") for cell in row.cells] for row in shape.table.rows]
                if rows:
                    header = "| " + " | ".join(rows[0]) + " |"
                    sep = "| " + " | ".join(["---"] * len(rows[0])) + " |"
                    body = ["| " + " | ".join(r[: len(rows[0])]) + " |" for r in rows[1:]]
                    lines.append("\n".join([header, sep, *body]))
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                lines.append(f"\n> **Speaker Notes:** {notes}")
        if len(lines) > 1:
            slides_out.append("\n\n".join(lines))

    return clean_unicode_text("\n\n".join(slides_out)), {"slides": len(prs.slides), "parser": "python-pptx"}


def _extract_html_sync(file_path: Path) -> Tuple[str, Dict[str, Any]]:
    """Clean HTML/XML text extraction stripping scripts/styles."""
    from bs4 import BeautifulSoup

    raw = file_path.read_text(encoding="utf-8", errors="replace")
    soup = BeautifulSoup(raw, "lxml")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    text = soup.get_text(separator="\n")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    return clean_unicode_text("\n".join(lines)), {"parser": "beautifulsoup"}


def _extract_csv_sync(file_path: Path) -> Tuple[str, Dict[str, Any]]:
    """Format CSV/TSV into clean Markdown table for accurate row/column RAG retrieval."""
    raw = file_path.read_text(encoding="utf-8", errors="replace")
    delim = "\t" if file_path.suffix.lower() == ".tsv" else ","
    reader = list(csv.reader(io.StringIO(raw), delimiter=delim))
    rows = [[c.strip().replace("\n", " ") for c in r] for r in reader if any(c.strip() for c in r)]
    if not rows:
        return "", {"rows": 0, "parser": "csv"}
    cols = max(len(r) for r in rows)
    norm = [r + [""] * (cols - len(r)) for r in rows]
    header = "| " + " | ".join(norm[0]) + " |"
    sep = "| " + " | ".join(["---"] * cols) + " |"
    body = ["| " + " | ".join(r) + " |" for r in norm[1:]]
    return clean_unicode_text("\n".join([header, sep, *body])), {"rows": len(rows) - 1, "parser": "csv-markdown"}


def _extract_pdf_pages_sync(file_path: Path) -> Tuple[List[str], int, str]:
    """Extract per-page text from PDF via pypdfium2 (superior Indic/CJK CMap) with pypdf fallback."""
    pdfium_pages: List[str] = []
    try:
        import pypdfium2 as pdfium

        pdf = pdfium.PdfDocument(str(file_path))
        for i in range(len(pdf)):
            page = pdf[i]
            tp = page.get_textpage()
            pdfium_pages.append(clean_unicode_text(tp.get_text_range() or "").strip())
            tp.close()
            page.close()
        pdf.close()
    except Exception:
        pdfium_pages = []

    pypdf_pages: List[str] = []
    try:
        import pypdf

        with open(file_path, "rb") as f:
            reader = pypdf.PdfReader(f)
            for p in reader.pages:
                pypdf_pages.append(clean_unicode_text(p.extract_text() or "").strip())
    except Exception:
        pypdf_pages = []

    pdfium_len = sum(len(t) for t in pdfium_pages)
    pypdf_len = sum(len(t) for t in pypdf_pages)
    if pdfium_pages and (pdfium_len >= pypdf_len * 0.9 or not pypdf_pages):
        return pdfium_pages, len(pdfium_pages), "pypdfium2"
    if pypdf_pages:
        return pypdf_pages, len(pypdf_pages), "pypdf"
    return [], 0, "none"


def _render_pdf_page_png_bytes(file_path: Path, page_index: int, scale: float = 2.5) -> bytes:
    """Render a single PDF page (e.g. scanned page, blueprint, equation sheet) to crisp PNG bytes."""
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(str(file_path))
    try:
        page = pdf[page_index]
        bitmap = page.render(scale=scale)
        pil_img = bitmap.to_pil()
        buf = io.BytesIO()
        pil_img.save(buf, format="PNG")
        page.close()
        return buf.getvalue()
    finally:
        pdf.close()


def _transcribe_audio_sync(file_path: Path) -> Optional[str]:
    """Local Faster-Whisper transcription if model is already cached (never silently downloads huge weights)."""
    try:
        from faster_whisper import WhisperModel

        model = WhisperModel("base", device="cpu", compute_type="int8", local_files_only=True)
        segments, _ = model.transcribe(str(file_path))
        lines = [f"[{s.start:.1f}s - {s.end:.1f}s] {s.text.strip()}" for s in segments if s.text.strip()]
        return clean_unicode_text("\n".join(lines)) if lines else None
    except Exception as e:
        logger.info(f"Local Whisper transcription skipped for {file_path.name}: {e}")
        return None


def extract_text_sync(file_path: Path) -> Tuple[str, Dict[str, Any]]:
    """Synchronous fast native extraction (PDF text, DOCX, XLSX, PPTX, HTML, CSV, MD, code)."""
    suffix = file_path.suffix.lower()
    meta: Dict[str, Any] = {"extension": suffix, "file_size": file_path.stat().st_size}

    if suffix == ".pdf":
        pages, n_pages, extractor = _extract_pdf_pages_sync(file_path)
        meta["pages"] = n_pages
        meta["parser"] = extractor
        parts = [f"## Page {i + 1}\n\n{txt}" for i, txt in enumerate(pages) if txt]
        return "\n\n".join(parts), meta
    if suffix == ".docx":
        txt, m = _extract_docx_sync(file_path)
        return txt, {**meta, **m}
    if suffix in (".xlsx", ".xlsm"):
        txt, m = _extract_xlsx_sync(file_path)
        return txt, {**meta, **m}
    if suffix == ".pptx":
        txt, m = _extract_pptx_sync(file_path)
        return txt, {**meta, **m}
    if suffix in HTML_EXTENSIONS:
        txt, m = _extract_html_sync(file_path)
        return txt, {**meta, **m}
    if suffix in CSV_EXTENSIONS:
        txt, m = _extract_csv_sync(file_path)
        return txt, {**meta, **m}
    if suffix in TEXT_CODE_EXTENSIONS:
        raw = file_path.read_text(encoding="utf-8", errors="replace")
        meta["parser"] = "native-utf8"
        return clean_unicode_text(raw), meta

    # Safe text sniff for unknown extensions
    sample = file_path.read_bytes()[:4096]
    if b"\x00" not in sample:
        raw = file_path.read_text(encoding="utf-8", errors="replace")
        meta["parser"] = "native-utf8-sniff"
        return clean_unicode_text(raw), meta

    return "", {**meta, "parser": "binary"}


async def parse_any_file(
    file_path: Path,
    *,
    parse_method: str = "auto",
    user_id: str = "system",
    username: str = "system",
    space_id: str = "general",
    max_visual_pdf_pages: int = 25,
) -> Tuple[str, Dict[str, Any]]:
    """
    Universal Atlas Omni-Parse entry point.
    Handles digital PDFs, scanned/hybrid PDFs, PNG/JPG/WebP screenshots (code, chat, desktop,
    plans, equations), DOCX, XLSX, PPTX, MD, HTML, CSV, code, audio, and unknown formats.
    """
    suffix = file_path.suffix.lower()
    meta: Dict[str, Any] = {
        "extension": suffix,
        "file_size": file_path.stat().st_size,
        "mime_type": mimetypes.guess_type(str(file_path))[0] or "application/octet-stream",
    }

    # ── 1. Images & Screenshots (PNG, JPG, WebP, TIFF, BMP, etc.) ────────
    if suffix in IMAGE_EXTENSIONS:
        vlm_text, vlm_parser, img_meta = await _extract_visual_with_vlm(
            file_path,
            context_hint=f"Image file: {file_path.name}",
            user_id=user_id,
            username=username,
            space_id=space_id,
        )
        meta.update(img_meta)
        if vlm_text:
            meta["parser"] = vlm_parser
            meta["visual_pages"] = 1
            return vlm_text, meta

        # Offline fallback: Docling OCR
        docling_text = await asyncio.to_thread(_extract_with_docling_sync, file_path)
        if docling_text:
            meta["parser"] = "docling-ocr"
            meta["visual_pages"] = 1
            return docling_text, meta

        raise RuntimeError(
            f"Could not extract text from image '{file_path.name}'. "
            f"Configure a Vision (VLM) model in Settings -> Model Router (e.g. Gemini 2.5 Flash, GPT-4o, Claude, "
            f"Groq Llama 4 Scout, or free local Ollama qwen2.5vl) to parse screenshots, scans, plans, and equations."
        )

    # ── 2. PDFs (Digital + Scanned + Hybrid Page-by-Page) ────────────────
    if suffix == ".pdf":
        pages, n_pages, base_extractor = await asyncio.to_thread(_extract_pdf_pages_sync, file_path)
        meta["pages"] = n_pages
        visual_pages = 0
        used_parsers: List[str] = []
        assembled: List[str] = []

        for idx in range(n_pages):
            native_txt = pages[idx] if idx < len(pages) else ""
            # Treat page as scanned/visual if forced OCR OR sparse text layer (<45 chars)
            needs_visual = (parse_method == "ocr") or (parse_method != "txt" and len(native_txt) < 45)

            if needs_visual and visual_pages < max_visual_pdf_pages:
                try:
                    png_bytes = await asyncio.to_thread(_render_pdf_page_png_bytes, file_path, idx)
                    vlm_txt, vlm_src, _ = await _extract_visual_with_vlm(
                        png_bytes,
                        context_hint=f"PDF '{file_path.name}' — Page {idx + 1} of {n_pages}",
                        user_id=user_id,
                        username=username,
                        space_id=space_id,
                    )
                    if vlm_txt:
                        visual_pages += 1
                        if vlm_src and vlm_src not in used_parsers:
                            used_parsers.append(vlm_src)
                        assembled.append(f"## Page {idx + 1}\n\n{vlm_txt}")
                        continue
                except Exception as e:
                    logger.warning(f"Visual PDF page {idx + 1} extraction error: {e}")

            if native_txt:
                if base_extractor not in used_parsers:
                    used_parsers.append(base_extractor)
                assembled.append(f"## Page {idx + 1}\n\n{native_txt}")

        if assembled:
            meta["visual_pages"] = visual_pages
            meta["parser"] = " + ".join(used_parsers) if used_parsers else base_extractor
            return "\n\n".join(assembled), meta

        # Whole-PDF Docling fallback for fully scanned PDFs when no VLM is configured
        docling_text = await asyncio.to_thread(_extract_with_docling_sync, file_path)
        if docling_text:
            meta["parser"] = "docling-ocr"
            return docling_text, meta

        raise RuntimeError(
            f"PDF '{file_path.name}' appears to be scanned/image-only and no Vision (VLM) model is configured. "
            f"Configure a Vision model in Settings -> Model Router (e.g. Gemini 2.5 Flash, GPT-4o, or local Ollama qwen2.5vl) to read scanned PDFs."
        )

    # ── 3. Office, HTML, CSV, Markdown, Code (Fast Native) ───────────────
    if suffix in (".docx", ".xlsx", ".xlsm", ".pptx") or suffix in HTML_EXTENSIONS or suffix in CSV_EXTENSIONS or suffix in TEXT_CODE_EXTENSIONS:
        txt, m = await asyncio.to_thread(extract_text_sync, file_path)
        return txt, {**meta, **m}

    # ── 4. Audio / Video ─────────────────────────────────────────────────
    if suffix in AUDIO_EXTENSIONS or suffix in VIDEO_EXTENSIONS:
        transcript = await asyncio.to_thread(_transcribe_audio_sync, file_path)
        if transcript:
            meta["parser"] = "faster-whisper-local"
            return transcript, meta
        raise RuntimeError(
            f"Audio/Video file '{file_path.name}' requires local Whisper ASR weights or Atlas Multimodal Audio/Video mode."
        )

    # ── 5. Anything Else (UTF-8 Sniff -> Docling Universal Converter) ────
    txt, m = await asyncio.to_thread(extract_text_sync, file_path)
    if txt.strip():
        return txt, {**meta, **m}

    docling_text = await asyncio.to_thread(_extract_with_docling_sync, file_path)
    if docling_text:
        meta["parser"] = "docling-universal"
        return docling_text, meta

    raise RuntimeError(f"Unsupported or unreadable binary file format: {file_path.name}")
