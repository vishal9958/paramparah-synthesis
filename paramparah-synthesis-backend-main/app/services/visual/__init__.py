# app/services/visual/__init__.py
"""
One refreshable visual per data answer: a spec (what the result means, written by the LLM and checked in
code), exact facts computed from the spec and the rows, and the table. See spec.py, compute.py, table.py,
render.py (the single function every surface calls to build or refresh an answer's visual) and generate.py.
"""
