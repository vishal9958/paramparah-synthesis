# app/utils/sse.py
"""
Single definition of SSE framing for the chat stream. Previously duplicated in
chat_service and every handler — and the handlers' copies lacked the
Decimal/date-safe encoder.
"""
import json
from datetime import date, datetime
from decimal import Decimal

# A comment line (leading ":"), ignored by every SSE parser. Sent after a
# stretch of silence so proxies / the Azure front end (~230s idle limit) don't
# drop a long-running stream.
SSE_PING = ": ping\n\n"


class _SafeEncoder(json.JSONEncoder):
    """Handles Decimal, date, datetime that come back from SQL results."""

    def default(self, obj):
        if isinstance(obj, Decimal):
            return float(obj)
        if isinstance(obj, (date, datetime)):
            return obj.isoformat()
        return super().default(obj)


def format_sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False, cls=_SafeEncoder)}\n\n"
