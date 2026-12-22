# app/services/period/__init__.py
"""
The time period of an answer: extracted from the question, resolved to dates by code, bound into the SQL as tokens, shown
and edited by the user, and re-resolved when a rolling period is refreshed. See CODEBASE.md ("Time periods").

Layers (each only imports the ones above it):
  calconfig  the organisation's calendar rules and the unit arithmetic
  grammar    what a period can be (the structure the extraction LLM fills in) and its validation
  resolve    grammar + calendar + today -> inclusive dates
  describe   names, labels and range text
  presets    the choices the picker offers, and their specs
  template   {{p1.start}} tokens: render, verify
  literals   turns the exact boundary dates an LLM wrote into tokens
  model      the stored object, its public view, freezing / rolling / resetting
  runtime    what the pipeline and the endpoints call
  extract    the one LLM call
"""
