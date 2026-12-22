"""
Central factory for every LLM instance used across the graph/services.

Gemini is the primary chat model. Azure OpenAI is used when no Gemini API key
is configured, while Azure AI Foundry Sonnet remains an opt-in structured-task
override.
"""
from typing import Optional

import httpx
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_openai import AzureChatOpenAI

from app.core.config import settings
from app.utils.azure_foundry_llm import AzureFoundryChatAnthropic


def _timeout(read_s: float) -> httpx.Timeout:
    """
    Request timeout for every Azure client below - without one, a hung
    upstream call hangs the whole turn forever.
    """
    return httpx.Timeout(connect=10.0, read=read_s, write=30.0, pool=30.0)


def _google_chat_model(model_override: Optional[str] = None):
    return ChatGoogleGenerativeAI(
        model=model_override or settings.GEMINI_MODEL,
        google_api_key=settings.GEMINI_API_KEY,
        temperature=0,
    )


def _azure_chat_model(
    max_retries: int,
    timeout_s: float,
    streaming: bool = False,
    model_override: Optional[str] = None,
):
    deployment = model_override or settings.AZURE_OPENAI_LLM_DEPLOYMENT_NAME
    if not all((
        settings.AZURE_OPENAI_API_KEY,
        settings.AZURE_OPENAI_API_BASE,
        settings.AZURE_OPENAI_MODEL_API_VERSION,
        deployment,
    )):
        raise RuntimeError(
            "No LLM provider is configured: set GEMINI_API_KEY or configure "
            "AZURE_OPENAI_API_KEY, AZURE_OPENAI_API_BASE, "
            "AZURE_OPENAI_MODEL_API_VERSION, and the Azure deployment name."
        )

    return AzureChatOpenAI(
        deployment_name=deployment,
        api_key=settings.AZURE_OPENAI_API_KEY,
        azure_endpoint=settings.AZURE_OPENAI_API_BASE,
        api_version=settings.AZURE_OPENAI_MODEL_API_VERSION,
        reasoning_effort="low",
        max_retries=max_retries,
        timeout=_timeout(timeout_s),
        streaming=streaming,
    )


def _primary_chat_model(
    max_retries: int,
    timeout_s: float,
    streaming: bool = False,
    model_override: Optional[str] = None,
):
    if settings.GEMINI_API_KEY:
        return _google_chat_model(model_override)

    return _azure_chat_model(
        max_retries=max_retries,
        timeout_s=timeout_s,
        streaming=streaming,
        model_override=model_override,
    )


def get_structured_llm(temperature: float = 0, max_retries: int = 2):
    """
    LLM for SQL generation and why-planning. Gemini is primary; Sonnet remains
    an explicit option when Gemini is not configured.
    """
    if settings.GEMINI_API_KEY:
        return _google_chat_model()

    if settings.USE_SONNET_MODEL:
        if not all((
            settings.AZURE_SONET_ENDPOINT,
            settings.AZURE_SONET_API_KEY,
            settings.AZURE_SONET_MODEL,
        )):
            raise RuntimeError(
                "Sonnet is enabled but not configured: set AZURE_SONET_ENDPOINT, "
                "AZURE_SONET_API_KEY, and AZURE_SONET_MODEL."
            )
        return AzureFoundryChatAnthropic(
            model=settings.AZURE_SONET_MODEL,
            azure_endpoint=settings.AZURE_SONET_ENDPOINT,
            azure_api_key=settings.AZURE_SONET_API_KEY,
            temperature=temperature,
            max_retries=max_retries,
            timeout=settings.LLM_SQL_REQUEST_TIMEOUT_S,
        )

    return _primary_chat_model(
        max_retries=max_retries,
        timeout_s=settings.LLM_SQL_REQUEST_TIMEOUT_S,
    )


def get_reasoning_llm(
    temperature: float = 0,
    max_retries: int = 2,
    model_override: Optional[str] = None,
):
    """
    LLM for intent classification, chart config, why-reframe, why-synthesizer,
    and other reasoning tasks. Uses Gemini first and Azure OpenAI as fallback.
    """
    return _primary_chat_model(
        max_retries=max_retries,
        timeout_s=settings.LLM_REQUEST_TIMEOUT_S,
        model_override=model_override,
    )


def get_streaming_llm(temperature: float = 0.3, max_retries: int = 2):
    """
    LLM for user-facing streamed answers. Uses Gemini first and Azure OpenAI
    as fallback, with streaming enabled for Azure.
    """
    return _primary_chat_model(
        max_retries=max_retries,
        timeout_s=settings.LLM_REQUEST_TIMEOUT_S,
        streaming=True,
    )
