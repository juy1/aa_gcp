"""Project / GCP configuration constants (moved verbatim)."""

PROJECT_ID    = "pg-data-platform"
LOCATION      = "eu"               # discoveryengine endpoint prefix
VERTEX_REGION = "us-central1"#"europe-west1"
BUCKET_NAME   = "audit-poc-bucket"
DATA_STORE_ID = "audit-background-ds_1777217818053"
MODEL ='gemini-2.5-pro'


# ── Gemini generation config (tunable knobs) ───────────────────────────────
# Consumed by llm.build_genai_config(). None => omit the field (use the model
# default). temperature 0.0 keeps deterministic output for code/JSON generation.
# NOTE: Gemini 2.5 Pro often rejects/ignores top_k — leave it None unless needed.
GENERATION_CONFIG = {
    "temperature":       0.0,
    "top_p":             None,
    "top_k":             None,
    "max_output_tokens": None,
    "seed":              None,
    "include_thoughts":  False,   # set True to get thought summaries
    "thinking_budget":   None,    # None = dynamic; or 128..32768 to pin it
}