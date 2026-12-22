# app/utils/azure_foundry_llm.py
"""
LangChain-compatible ChatAnthropic subclass for Claude models deployed
on Azure AI Foundry.

Azure AI Foundry uses `api-key` as the auth header instead of Anthropic's
standard `x-api-key`. The official `AnthropicFoundry` / `AsyncAnthropicFoundry`
clients handle this correctly. We swap them in by overriding `_client` and
`_async_client` — everything else (pipe operator, .ainvoke(), token callbacks,
streaming) stays as LangChain provides it.
"""
import re
from langchain_anthropic import ChatAnthropic
from anthropic import AnthropicFoundry, AsyncAnthropicFoundry


def _extract_resource(endpoint: str) -> str:
    """
    Parses the resource name from an Azure AI Foundry endpoint URL.

    e.g. "https://my-resource.services.ai.azure.com/anthropic/"
         → "my-resource"
    """
    match = re.search(r"https://([^.]+)\.services\.ai\.azure\.com", endpoint)
    if match:
        return match.group(1)
    raise ValueError(
        f"Cannot extract Azure resource name from endpoint: {endpoint!r}. "
        "Expected format: https://<resource>.services.ai.azure.com/anthropic/"
    )


class AzureFoundryChatAnthropic(ChatAnthropic):
    """
    Drop-in replacement for ChatAnthropic that targets Azure AI Foundry.

    Usage:
        llm = AzureFoundryChatAnthropic(
            model="claude-sonnet-4-5",
            azure_endpoint="https://<resource>.services.ai.azure.com/anthropic/",
            azure_api_key="<your-azure-api-key>",
            temperature=0,
            max_retries=2,
        )
    """

    azure_endpoint: str
    azure_api_key: str

    def _client_kwargs(self) -> dict:
        # ChatAnthropic's own _client/_async_client forward these to the SDK;
        # overriding them (to swap in the Foundry clients) means we have to
        # forward them ourselves, or timeout/max_retries set on this class
        # are silently ignored.
        kwargs = {
            "resource": _extract_resource(self.azure_endpoint),
            "api_key": self.azure_api_key,
            "max_retries": self.max_retries,
        }
        if self.default_request_timeout is not None:
            kwargs["timeout"] = self.default_request_timeout
        return kwargs

    @property
    def _client(self) -> AnthropicFoundry:
        return AnthropicFoundry(**self._client_kwargs())

    @property
    def _async_client(self) -> AsyncAnthropicFoundry:
        return AsyncAnthropicFoundry(**self._client_kwargs())
