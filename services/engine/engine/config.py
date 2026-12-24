from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Read from environment variables (or a .env file). Secrets never live in code."""

    model_config = SettingsConfigDict(env_file=".env", env_prefix="LM_", extra="ignore")

    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    app_url: str = "https://luminamed.example"  # sent to OpenRouter as HTTP-Referer
    app_name: str = "LuminaMed AI"

    ncbi_api_key: str = ""  # optional: raises PubMed's limit from 3 to 10 requests a second
    contact_email: str = ""  # optional: polite pool for Crossref and OpenAlex
    http_timeout: float = 30.0

    service_token: str = ""  # shared secret the web app sends
    local_dev: bool = False  # LM_LOCAL_DEV=1 allows running without a token on your own machine only
    max_spend_per_run_usd: float = 5.0


@lru_cache
def get_settings() -> Settings:
    return Settings()
