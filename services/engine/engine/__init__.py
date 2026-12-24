"""LuminaMed engine: the Python service that does every exact step of building a deck.

Library searches, de-duplication, statistics, citations, checks and file export run here
as plain code. Language models are called only through engine.llm.router, which picks the
model for each task.
"""
__version__ = "0.1.0"
