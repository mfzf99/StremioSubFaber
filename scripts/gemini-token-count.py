"""
Exact Gemini text token count using the official LocalTokenizer (google-genai SDK).
Runs fully offline once the tokenizer assets are cached (HF_HOME).

Contract (used by src/services/utils/tokenMetrics.js and the sandbox panel):
  stdin  : raw UTF-8 text                          -> single count
           JSON {"texts": {"name": "<text>", ...}} -> one count per named field
  stdout : JSON {"tokens": <int>}                   on success (single)
           JSON {"tokens": {"name": <int>, ...}}    on success (batch)
           JSON {"error": "<message>"}              on failure (exit code 0 either
                                                   way, so the Node caller reads
                                                   the reason)

Requires: pip install "google-genai[local-tokenizer-transformers]"
Env:
  GEMINI_TOKENIZER_MODEL  (default: gemini-3.1-flash-lite)
  HF_HOME                 cache directory for the tokenizer assets
"""

import json
import os
import sys


def count(tokenizer, text: str) -> int:
    if not text:
        return 0
    return int(tokenizer.count_tokens(text).total_tokens)


def main() -> int:
    # Node sends UTF-8 bytes; on Windows stdin defaults to the locale codec
    # (cp1252) which corrupts multi-byte characters and inflates the count.
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    raw = sys.stdin.read()

    texts = None
    if raw.lstrip().startswith("{"):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict) and isinstance(parsed.get("texts"), dict):
                texts = {str(k): str(v) for k, v in parsed["texts"].items()}
        except json.JSONDecodeError:
            texts = None

    if texts is not None and all(not t for t in texts.values()):
        print(json.dumps({"tokens": {k: 0 for k in texts}}))
        return 0
    if texts is None and not raw:
        print(json.dumps({"tokens": 0}))
        return 0

    model_id = os.environ.get("GEMINI_TOKENIZER_MODEL", "gemini-3.1-flash-lite")
    try:
        from google.genai.local_tokenizer import LocalTokenizer
    except Exception as exc:  # SDK not installed
        print(json.dumps({"error": f"google-genai local tokenizer unavailable: {exc}"}))
        return 0
    try:
        tokenizer = LocalTokenizer(model_name=model_id)
        if texts is None:
            print(json.dumps({"tokens": count(tokenizer, raw)}))
        else:
            print(json.dumps({"tokens": {k: count(tokenizer, v) for k, v in texts.items()}}))
        return 0
    except Exception as exc:  # asset download / transformers missing / model error
        print(json.dumps({"error": str(exc)}))
        return 0


if __name__ == "__main__":
    sys.exit(main())
