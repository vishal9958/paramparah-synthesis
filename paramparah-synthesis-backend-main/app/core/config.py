import os
from dotenv import load_dotenv
from pydantic_settings import BaseSettings
from urllib.parse import quote_plus

load_dotenv()

class Settings(BaseSettings):
    DB_HOST: str = os.getenv("DB_HOST")
    DB_PORT: str = os.getenv("DB_PORT")
    DB_USER: str = os.getenv("DB_USER")
    DB_PASSWORD: str = os.getenv("DB_PASSWORD")
    DB_NAME: str = os.getenv("DB_NAME")
    DATABASE_SSL_CERT_PATH: str = os.getenv("DATABASE_SSL_CERT_PATH")

    SECRET_KEY: str = os.getenv("SECRET_KEY")
    ALGORITHM: str = os.getenv("ALGORITHM", "HS256")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", 30))
    REFRESH_TOKEN_EXPIRE_DAYS: int = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", 90)) # Add this
    SOURCE_CONNECTION_STRING: str = os.getenv("SOURCE_CONNECTION_STRING")
    AZURE_AI_SEARCH_ENDPOINT: str = os.getenv("AZURE_AI_SEARCH_ENDPOINT")
    AZURE_AI_SEARCH_INDEX_NAME: str = os.getenv("AZURE_AI_SEARCH_INDEX_NAME")
    AZURE_AI_SEARCH_API_KEY: str = os.getenv("AZURE_AI_SEARCH_API_KEY")
    USER_CREATION_KEY: str = os.getenv("USER_CREATION_KEY")
    AZURE_TENANT_ID: str = os.getenv("AZURE_TENANT_ID")
    AZURE_CLIENT_ID: str = os.getenv("AZURE_CLIENT_ID")
    SOURCE_SCHEMA: str = os.getenv("SOURCE_SCHEMA", "dbo")

    AZURE_OPENAI_API_KEY: str = os.getenv("AZURE_OPENAI_API_KEY")
    AZURE_OPENAI_API_BASE: str = os.getenv("AZURE_OPENAI_API_BASE")
    AZURE_OPENAI_CHAT_DEPLOYMENT_NAME: str = os.getenv("AZURE_OPENAI_CHAT_DEPLOYMENT_NAME")
    AZURE_OPENAI_MODEL_API_VERSION: str = os.getenv("AZURE_OPENAI_MODEL_API_VERSION", "2023-03-15-preview")
    AZURE_OPENAI_EMBEDDING_MODEL_NAME: str = os.getenv("AZURE_OPENAI_EMBEDDING_MODEL_NAME", "text-embedding-ada-002")

    # The single Azure OpenAI deployment used across the app (see
    # app.utils.llm_factory) — "large llm": conversation titles, intent
    # classification, SQL generation, chart config, opening summary/insights,
    # why-reframe, why-planner, why-synthesizer.
    AZURE_OPENAI_LLM_DEPLOYMENT_NAME: str = os.getenv("AZURE_OPENAI_LLM_DEPLOYMENT_NAME")

    SQL_RESULT_MAX_LENGTH: int = int(os.getenv("SQL_RESULT_MAX_LENGTH", 50))

    # --- Chat stream resilience (app.services.chat_runner, app.utils.llm_retry,
    # app.utils.llm_factory). Starting values - calibrate from the per-stage
    # duration logs. For streaming LLM calls the read timeout acts as a
    # per-chunk silence limit, not a cap on the whole answer. ---
    LLM_REQUEST_TIMEOUT_S: float = float(os.getenv("LLM_REQUEST_TIMEOUT_S", 60))
    # SQL generation / why-planning are non-streaming with reasoning effort, so they need longer.
    LLM_SQL_REQUEST_TIMEOUT_S: float = float(os.getenv("LLM_SQL_REQUEST_TIMEOUT_S", 120))
    # Whole-turn budget for the detached producer, and for the graph phase alone.
    CHAT_GENERATION_TIMEOUT_S: float = float(os.getenv("CHAT_GENERATION_TIMEOUT_S", 300))
    CHAT_GRAPH_TIMEOUT_S: float = float(os.getenv("CHAT_GRAPH_TIMEOUT_S", 180))
    # SSE `: ping` after this much silence (Azure's front end idles out ~230s).
    CHAT_HEARTBEAT_S: float = float(os.getenv("CHAT_HEARTBEAT_S", 15))
    # An AI row still 'generating' with no progress for this long is reaped to
    # 'failed' on read; the producer touches it every CHAT_TOUCH_INTERVAL_S.
    CHAT_STALE_AFTER_S: int = int(os.getenv("CHAT_STALE_AFTER_S", 120))
    CHAT_FLUSH_INTERVAL_S: float = float(os.getenv("CHAT_FLUSH_INTERVAL_S", 1.0))
    CHAT_TOUCH_INTERVAL_S: float = float(os.getenv("CHAT_TOUCH_INTERVAL_S", 10.0))
    # Per-process caps on detached generations (429 before any rows exist).
    CHAT_MAX_ACTIVE_PER_USER: int = int(os.getenv("CHAT_MAX_ACTIVE_PER_USER", 3))
    CHAT_MAX_ACTIVE_GLOBAL: int = int(os.getenv("CHAT_MAX_ACTIVE_GLOBAL", 40))
    CHAT_SHUTDOWN_GRACE_S: float = float(os.getenv("CHAT_SHUTDOWN_GRACE_S", 20))

    # --- Dashboards (app.services.dashboard_service). A pinned tile keeps the numbers of its last run; re-running
    # one queries the source database, so the number of tiles, how many re-run at once and how long a stored run is
    # trusted are limits, not constants. ---
    # Tiles one dashboard can hold (existing dashboards over it stay readable, they just cannot take more).
    DASHBOARD_MAX_TILES: int = int(os.getenv("DASHBOARD_MAX_TILES", 12))
    # A tile whose last run is older than this is re-run in the background when its dashboard is opened.
    DASHBOARD_STALE_AFTER_S: int = int(os.getenv("DASHBOARD_STALE_AFTER_S", 900))
    # Rows of the table kept in a tile's payload (the whole table loads when the tile is opened).
    DASHBOARD_TILE_ROWS: int = int(os.getenv("DASHBOARD_TILE_ROWS", 10))
    # Tile re-runs the source database is asked to do at the same time, per process.
    DASHBOARD_REFRESH_CONCURRENCY: int = int(os.getenv("DASHBOARD_REFRESH_CONCURRENCY", 3))

    # --- Time periods (app.services.period). The period of a question is extracted by a small LLM call into a
    # structure, resolved to dates by code with the organisation's calendar, bound into the SQL as tokens, shown on the
    # answer and editable. ENABLE_TIME_PERIOD gates only NEW extraction and binding: a stored period is always honoured,
    # so switching it off never breaks a tile that already has one. ---
    ENABLE_TIME_PERIOD: bool = os.getenv("ENABLE_TIME_PERIOD", "true").strip().lower() == "true"
    # The extraction call runs beside the semantic-layer call; past this it is dropped and the turn goes on without a period.
    TIME_PERIOD_TIMEOUT_S: float = float(os.getenv("TIME_PERIOD_TIMEOUT_S", 20))
    # The organisation's calendar comes from the semantic layer (a workspace setting). These are the FALLBACK, used only
    # until the workspace has one or while the semantic layer cannot be reached; the defaults are neutral on purpose.
    CALENDAR_CACHE_TTL_S: float = float(os.getenv("CALENDAR_CACHE_TTL_S", 300))
    CALENDAR_TIMEZONE: str = os.getenv("CALENDAR_TIMEZONE", "UTC")
    CALENDAR_FISCAL_YEAR_START_MONTH: int = int(os.getenv("CALENDAR_FISCAL_YEAR_START_MONTH", 1))
    CALENDAR_FISCAL_YEAR_NAMING: str = os.getenv("CALENDAR_FISCAL_YEAR_NAMING", "end_year")
    CALENDAR_FISCAL_YEAR_LABEL: str = os.getenv("CALENDAR_FISCAL_YEAR_LABEL", "FY-{yy}")
    CALENDAR_QUARTER_LABEL: str = os.getenv("CALENDAR_QUARTER_LABEL", "Q{n}")
    CALENDAR_WEEK_START: str = os.getenv("CALENDAR_WEEK_START", "monday")
    CALENDAR_DATA_LAG_DAYS: int = int(os.getenv("CALENDAR_DATA_LAG_DAYS", 0))
    CALENDAR_YEAR_BASIS: str = os.getenv("CALENDAR_YEAR_BASIS", "fiscal")

    # --- Dynamic response formats (app.services.response_format). "dynamic": a
    # small classifier picks the answer's shape per question (answer / ranking /
    # trend / comparison / breakdown / listing). "fixed": today's one-shape
    # answer, classifier not called - an instant rollback with no deploy. ---
    RESPONSE_FORMAT_MODE: str = os.getenv("RESPONSE_FORMAT_MODE", "dynamic").strip().lower()
    RESPONSE_FORMAT_TIMEOUT_S: float = float(os.getenv("RESPONSE_FORMAT_TIMEOUT_S", 20))

    # --- The visual of a data answer (app.services.visual). "v2": an LLM-written spec of what the result means,
    # exact facts computed from it in code, a table; refreshable with no LLM call. "legacy": the generic chart
    # config + chart_data exactly as before. A rollback is one variable. The first release ships "legacy" so the
    # backend can go out before the frontend that draws the v2 snapshot; set "v2" once that frontend is live. ---
    VISUAL_MODE: str = os.getenv("VISUAL_MODE", "v2").strip().lower()
    # Tries at a valid spec: the first, plus this many minus one repairs (the checker's problems are sent back).
    VISUAL_SPEC_ATTEMPTS: int = int(os.getenv("VISUAL_SPEC_ATTEMPTS", 2))
    VISUAL_SPEC_TIMEOUT_S: float = float(os.getenv("VISUAL_SPEC_TIMEOUT_S", 60))

    # Currency shown in numeric-formatting examples across response/why prompts
    # (see app.services.prompt_builder.PromptBuilderService._load_with_currency).
    # Can hold a code ("USD") or a symbol ("$", "₹") — whatever the deployment wants.
    CURRENCY_SYMBOL: str = os.getenv("CURRENCY_SYMBOL", "£")

    # Azure AI Foundry — Claude Sonnet (optional override for SQL generation
    # and the why-pipeline planner — see USE_SONNET_MODEL below)
    AZURE_SONET_ENDPOINT: str = os.getenv("AZURE_SONET_ENDPOINT", "")
    AZURE_SONET_MODEL: str = os.getenv("AZURE_SONET_MODEL", "claude-sonnet-4-5")
    AZURE_SONET_API_KEY: str = os.getenv("AZURE_SONET_API_KEY", "")

    # Toggles which LLM powers SQL generation (nl2sql_service) and the why-pipeline
    # planner (why_nodes.why_planner): true -> Claude Sonnet via Azure AI Foundry,
    # false -> the large llm deployment (AZURE_OPENAI_LLM_DEPLOYMENT_NAME).
    USE_SONNET_MODEL: bool = os.getenv("USE_SONNET_MODEL", "false").strip().lower() == "true"

    # Base host for the semantic intelligence layer (ontology terms + why-rules)
    SEMANTIC_LAYER_BASE_URL: str = os.getenv(
        "SEMANTIC_LAYER_BASE_URL",
        "https://cogitx-semantic-intelligence-backend.azurewebsites.net"
    )
    SEMANTIC_LAYER_API_KEY: str = os.getenv("SEMANTIC_LAYER_API_KEY")

    # Workspace scoping for the structured/unstructured/auto context endpoints.
    # Must be set in .env — no sensible default across environments.
    WORKSPACE_ID: str = os.getenv("WORKSPACE_ID", "")

    # Azure Blob Storage — generated PPTX decks are uploaded here (see
    # app.utils.blob_storage). Either AZURE_STORAGE_CONNECTION_STRING, or
    # AZURE_STORAGE_ACCOUNT_URL + AZURE_STORAGE_ACCOUNT_KEY, must be set for
    # uploads to work; otherwise decks are only returned as base64.
    AZURE_STORAGE_CONNECTION_STRING: str = os.getenv("AZURE_STORAGE_CONNECTION_STRING", "")
    AZURE_STORAGE_ACCOUNT_URL: str = os.getenv("AZURE_STORAGE_ACCOUNT_URL", "")
    AZURE_STORAGE_ACCOUNT_KEY: str = os.getenv("AZURE_STORAGE_ACCOUNT_KEY", "")
    AZURE_BLOB_CONTAINER: str = os.getenv("AZURE_BLOB_CONTAINER", "edipptstorage")
    # "true" -> permanent public blob URLs; otherwise time-limited SAS links.
    AZURE_BLOB_PUBLIC: bool = os.getenv("AZURE_BLOB_PUBLIC", "false").strip().lower() == "true"
    AZURE_SAS_EXPIRY_HOURS: int = int(os.getenv("AZURE_SAS_EXPIRY_HOURS", 168))

    @property
    def SEMANTIC_LAYER_TERMS_URL(self) -> str:
        """GET ontology terms (KPIs + dimensions) for the current workspace."""
        return f"{self.SEMANTIC_LAYER_BASE_URL}/api/workspaces/{self.WORKSPACE_ID}/ontology/terms"

    @property
    def SEMANTIC_LAYER_SEARCHABLE_DIMENSIONS_URL(self) -> str:
        """GET the searchable-dimension metadata (key/label/table/column) for the current workspace."""
        return f"{self.SEMANTIC_LAYER_BASE_URL}/api/workspaces/{self.WORKSPACE_ID}/dimensions/searchable"

    @property
    def SEMANTIC_LAYER_CALENDAR_URL(self) -> str:
        """GET the workspace's calendar rules (fiscal-year start, timezone, week start...)."""
        return f"{self.SEMANTIC_LAYER_BASE_URL}/api/workspaces/{self.WORKSPACE_ID}/calendar"

    @property
    def SEMANTIC_LAYER_WHY_RULES_URL(self) -> str:
        """GET why-investigation rules for the current workspace."""
        return f"{self.SEMANTIC_LAYER_BASE_URL}/api/workspaces/{self.WORKSPACE_ID}/why-rules"

    @property
    def SEMANTIC_LAYER_STRUCTURED_URL(self) -> str:
        """POST — structured (SQL/DB) context retrieval."""
        return f"{self.SEMANTIC_LAYER_BASE_URL}/api/mcp/context/structured"

    @property
    def SEMANTIC_LAYER_UNSTRUCTURED_URL(self) -> str:
        """POST — unstructured (document) context retrieval."""
        return f"{self.SEMANTIC_LAYER_BASE_URL}/api/mcp/context/unstructured"

    @property
    def SEMANTIC_LAYER_AUTO_URL(self) -> str:
        """POST — auto-routed (structured or unstructured) context retrieval."""
        return f"{self.SEMANTIC_LAYER_BASE_URL}/api/mcp/context/auto"

    @property
    def SEMANTIC_LAYER_DOCUMENTS_SEARCH_URL(self) -> str:
        """POST — search/list documents available in the workspace."""
        return f"{self.SEMANTIC_LAYER_BASE_URL}/api/mcp/documents/search"

    @property
    def DATABASE_URL(self) -> str:
        password = quote_plus(self.DB_PASSWORD)
        return f"mysql+pymysql://{self.DB_USER}:{password}@{self.DB_HOST}:{self.DB_PORT}/{self.DB_NAME}"

    class Config:
        case_sensitive = True

settings = Settings()