# app/schemas/period.py
from typing import Literal

from pydantic import BaseModel, Field


class PeriodChoice(BaseModel):
    """What the user picked: a preset (by id), a custom range, "back to the question's period", or only a change of mode."""
    kind: Literal["preset", "range", "reset", "mode"]
    id: str | None = Field(default=None, max_length=40, description="The preset id, for kind=preset (see GET /periods/options).")
    start: str | None = Field(default=None, max_length=10, description="ISO date, for kind=range.")
    end: str | None = Field(default=None, max_length=10, description="ISO date, for kind=range.")


class PeriodEdit(BaseModel):
    period_id: str | None = Field(default=None, pattern=r"^p[1-9][0-9]?$", description="Default: the answer's first period.")
    choice: PeriodChoice
    # rolling = re-resolved to today at every refresh; fixed = the dates stay. Omitted: rolling for a relative
    # period, fixed otherwise. A custom range is always fixed.
    mode: Literal["rolling", "fixed"] | None = None
