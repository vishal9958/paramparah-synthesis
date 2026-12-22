# app/utils/token_tracker.py
"""
Utility module for tracking token consumption across LLM calls.
"""
import logging
from typing import Dict, Any
from langchain_core.outputs import LLMResult
from langchain_core.callbacks import BaseCallbackHandler

log = logging.getLogger(__name__)


class TokenCountingCallback(BaseCallbackHandler):
    """
    Custom callback handler to track token usage across LLM calls.
    Works with Azure OpenAI through LangChain.
    """

    def __init__(self):
        self.input_tokens = 0
        self.output_tokens = 0
        self.total_tokens = 0

    def on_llm_end(self, response: LLMResult, **kwargs) -> None:
        """Called when LLM ends running."""
        if response.llm_output and "token_usage" in response.llm_output:
            usage = response.llm_output["token_usage"]
            self.input_tokens += usage.get("prompt_tokens", 0)
            self.output_tokens += usage.get("completion_tokens", 0)
            self.total_tokens += usage.get("total_tokens", 0)

    def get_tokens(self) -> Dict[str, int]:
        """Return the accumulated token counts."""
        return {
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "total_tokens": self.total_tokens
        }

    def reset(self):
        """Reset token counts to zero."""
        self.input_tokens = 0
        self.output_tokens = 0
        self.total_tokens = 0


def accumulate_tokens(state: Dict[str, Any], new_tokens: Dict[str, int]) -> Dict[str, int]:
    """
    Accumulate token counts into the state.

    Args:
        state: Current GraphState or dict containing token counts
        new_tokens: New token counts to add

    Returns:
        Dict with updated token counts
    """
    current_input = state.get("input_tokens", 0) or 0
    current_output = state.get("output_tokens", 0) or 0
    current_total = state.get("total_tokens", 0) or 0

    return {
        "input_tokens": current_input + new_tokens.get("input_tokens", 0),
        "output_tokens": current_output + new_tokens.get("output_tokens", 0),
        "total_tokens": current_total + new_tokens.get("total_tokens", 0)
    }


def count_streaming_tokens(text: str) -> int:
    """
    Estimate token count from streamed text.
    This is an approximation: ~1 token per 4 characters for English text.

    Args:
        text: The generated text

    Returns:
        Estimated token count
    """
    # Simple estimation: 1 token ≈ 4 characters
    # For more accuracy, you could use tiktoken library
    return max(1, len(text) // 4)


def log_token_usage(node_name: str, tokens: Dict[str, int]):
    """
    Log token usage for a specific node.

    Args:
        node_name: Name of the graph node
        tokens: Token usage dict
    """
    log.info(
        f"[{node_name}] Token Usage - "
        f"Input: {tokens['input_tokens']}, "
        f"Output: {tokens['output_tokens']}, "
        f"Total: {tokens['total_tokens']}"
    )
