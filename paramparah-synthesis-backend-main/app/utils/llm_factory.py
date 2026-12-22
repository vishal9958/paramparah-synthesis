# app/utils/llm_factory.py
"""
Central factory for every LLM instance used across the graph/services.

One Azure OpenAI deployment, plus one optional Sonnet override:

  large llm (AZURE_OPENAI_LLM_DEPLOYMENT_NAME) — the default model for
    everything: conversation title generation, intent classification +
    query rewriting, SQL generation, chart config generation, opening
    summary/insights streaming, why-reframe, why-planner, why-synthesizer.

  Sonnet (AZURE_SONET_*) — optional override for the two "structured"
    tasks (SQL generation, why-planner), controlled by settings.USE_SONNET_MODEL.
    When false, those tasks fall back to the large llm deployment.

Three functions:

  get_structured_llm() — SQL generation, why-planner. Sonnet when
                          USE_SONNET_MODEL=true, else the large llm.
  get_reasoning_llm()  — everything else that isn't SQL gen/why-planner:
                          conversation titles, intent classification, chart
                          config, why-reframe, why-synthesizer. Always the
                          large llm.
  get_streaming_llm()  — opening summary/insights, conversational and
                          document-answer streaming. Always the large llm,
                          with streaming enabled.
"""
import httpx
from langchain_openai import AzureChatOpenAI

from app.core.config import settings
from app.utils.azure_foundry_llm import AzureFoundryChatAnthropic


def _timeout(read_s: float) -> httpx.Timeout:
    """
    Request timeout for every client below - without one, a hung upstream call
    hangs the whole turn forever. For streaming calls `read` is a per-chunk
    silence limit, not a cap on the whole answer.
    """
    return httpx.Timeout(connect=10.0, read=read_s, write=30.0, pool=30.0)


def get_structured_llm(temperature: float = 0, max_retries: int = 2):
    """
    LLM for the two tasks that can switch to Sonnet (SQL generation,
    why-planner). Model choice controlled by settings.USE_SONNET_MODEL.
    """
    if settings.USE_SONNET_MODEL:
        return AzureFoundryChatAnthropic(
            model=settings.AZURE_SONET_MODEL,
            azure_endpoint=settings.AZURE_SONET_ENDPOINT,
            azure_api_key=settings.AZURE_SONET_API_KEY,
            temperature=temperature,
            max_retries=max_retries,
            timeout=settings.LLM_SQL_REQUEST_TIMEOUT_S,
        )

    return AzureChatOpenAI(
        deployment_name=settings.AZURE_OPENAI_LLM_DEPLOYMENT_NAME,
        api_key=settings.AZURE_OPENAI_API_KEY,
        azure_endpoint=settings.AZURE_OPENAI_API_BASE,
        api_version=settings.AZURE_OPENAI_MODEL_API_VERSION,
        # temperature=temperature,
        reasoning_effort='low',  # low reasoning effort for structured tasks
        max_retries=max_retries,
        # Non-streaming with reasoning effort (SQL generation, why-planner): longer than the chat default.
        timeout=_timeout(settings.LLM_SQL_REQUEST_TIMEOUT_S),
    )


def get_reasoning_llm(temperature: float = 0, max_retries: int = 2):
    """
    LLM for the large-llm tasks that don't switch models (intent
    classification, chart config, why-reframe, why-synthesizer, per-step
    why-insights). Always the large llm deployment.
    """
    return AzureChatOpenAI(
        deployment_name=settings.AZURE_OPENAI_LLM_DEPLOYMENT_NAME,
        api_key=settings.AZURE_OPENAI_API_KEY,
        azure_endpoint=settings.AZURE_OPENAI_API_BASE,
        api_version=settings.AZURE_OPENAI_MODEL_API_VERSION,
        reasoning_effort='low',
        max_retries=max_retries,
        timeout=_timeout(settings.LLM_REQUEST_TIMEOUT_S),
    )


def get_streaming_llm(temperature: float = 0.3, max_retries: int = 2):
    """
    LLM for user-facing streamed answers (opening summary/insights,
    conversational replies, document answers). Always the large llm
    deployment, with streaming enabled.
    """
    return AzureChatOpenAI(
        deployment_name=settings.AZURE_OPENAI_LLM_DEPLOYMENT_NAME,
        api_key=settings.AZURE_OPENAI_API_KEY,
        azure_endpoint=settings.AZURE_OPENAI_API_BASE,
        api_version=settings.AZURE_OPENAI_MODEL_API_VERSION,
        reasoning_effort='low',
        max_retries=max_retries,
        streaming=True,
        timeout=_timeout(settings.LLM_REQUEST_TIMEOUT_S),
    )
