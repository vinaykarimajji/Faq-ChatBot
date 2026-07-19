"""
faq_engine.py
~~~~~~~~~~~~~
Core FAQ query engine — loads the FAQ database, preprocesses questions,
fits the similarity vectoriser, and handles real-time user queries.
"""

import json
import logging
import os
from chatbot.preprocessing import NLPPreprocessor
from chatbot.similarity import SimilarityEngine

logger = logging.getLogger(__name__)

# Default similarity threshold — override via env var FAQ_THRESHOLD (0.0–1.0)
DEFAULT_THRESHOLD = float(os.getenv("FAQ_THRESHOLD", "0.20"))


class FAQEngine:
    """
    Manages the FAQ knowledge base and answer matching pipeline.

    Workflow:
        1. Load FAQ JSON → 2. Preprocess questions → 3. Fit TF-IDF vectoriser
        4. At query time: preprocess user input → compute cosine similarity
           → return best match with metadata
    """

    def __init__(self, data_path: str | None = None):
        self.preprocessor = NLPPreprocessor()
        self.similarity_engine = SimilarityEngine()
        self.faqs: list[dict] = []
        self.threshold: float = DEFAULT_THRESHOLD

        if data_path is None:
            data_path = os.path.join(
                os.path.dirname(os.path.dirname(__file__)), "faq_data.json"
            )

        self.load_faqs(data_path)
        self.initialize_engine()
        logger.info(
            "FAQEngine ready — %d FAQs loaded, threshold=%.2f",
            len(self.faqs),
            self.threshold,
        )

    # ------------------------------------------------------------------
    # Data Loading
    # ------------------------------------------------------------------

    def load_faqs(self, path: str) -> None:
        """
        Load FAQs from a JSON file.

        Args:
            path: Absolute path to the faq_data.json file.
        """
        if not os.path.exists(path):
            logger.warning("FAQ data file not found at: %s — starting empty.", path)
            self.faqs = []
            return

        try:
            with open(path, "r", encoding="utf-8") as f:
                self.faqs = json.load(f)
            logger.debug("Loaded %d FAQs from %s", len(self.faqs), path)
        except (json.JSONDecodeError, OSError) as exc:
            logger.error("Failed to load FAQ data: %s", exc)
            self.faqs = []

    def initialize_engine(self) -> None:
        """
        Preprocess all FAQ questions and fit the TF-IDF vectoriser.
        Attaches a `preprocessed_tokens` key to each FAQ dict (internal use only).
        """
        if not self.faqs:
            logger.warning("No FAQs available — engine not fitted.")
            return

        preprocessed_questions: list[str] = []
        for faq in self.faqs:
            tokens = self.preprocessor.preprocess(faq["question"])
            faq["preprocessed_tokens"] = tokens
            preprocessed_questions.append(" ".join(tokens))

        self.similarity_engine.fit(preprocessed_questions)
        logger.debug("TF-IDF vectoriser fitted on %d questions.", len(self.faqs))

    # ------------------------------------------------------------------
    # Public Query Methods
    # ------------------------------------------------------------------

    def query(self, user_query: str, threshold: float | None = None) -> dict:
        """
        Find the best matching FAQ for the user's question.

        Args:
            user_query: Raw user input string.
            threshold:  Minimum cosine similarity score (0.0–1.0) to accept
                        a match. Defaults to the engine-level threshold.

        Returns:
            dict with keys:
                match (bool), answer (str), confidence (float),
                top_matches (list), matching_keywords (list),
                and on success: id, category, question
        """
        effective_threshold = threshold if threshold is not None else self.threshold

        if not self.faqs:
            return {
                "match": False,
                "answer": "FAQ database is empty. Please contact the administrator.",
                "confidence": 0.0,
                "top_matches": [],
                "matching_keywords": [],
            }

        # --- Preprocess user query ---
        query_tokens = self.preprocessor.preprocess(user_query)
        preprocessed_query_str = " ".join(query_tokens)

        if not query_tokens:
            return {
                "match": False,
                "answer": (
                    "Sorry, I couldn't understand your question. "
                    "Please try rephrasing it."
                ),
                "confidence": 0.0,
                "top_matches": [],
                "matching_keywords": [],
            }

        # --- Compute similarity scores ---
        scores = self.similarity_engine.calculate_similarities(preprocessed_query_str)

        # Pair each FAQ with its score
        faq_scores = [
            {"faq": faq, "score": float(scores[idx])}
            for idx, faq in enumerate(self.faqs)
        ]
        faq_scores.sort(key=lambda x: x["score"], reverse=True)

        best_match = faq_scores[0]
        best_score = best_match["score"]
        best_faq = best_match["faq"]

        # --- Top 3 candidates (used for "similar questions") ---
        top_matches = [
            {
                "id": item["faq"]["id"],
                "question": item["faq"]["question"],
                "category": item["faq"]["category"],
                "score": round(item["score"] * 100, 2),
            }
            for item in faq_scores[:3]
            if item["score"] > 0.0
        ]

        # --- Keywords matched between query and best FAQ ---
        matching_keywords = list(
            set(query_tokens).intersection(
                set(best_faq.get("preprocessed_tokens", []))
            )
        )

        # --- Threshold check ---
        if best_score < effective_threshold:
            logger.debug(
                "Query '%s' below threshold (score=%.3f < %.3f).",
                user_query[:60],
                best_score,
                effective_threshold,
            )
            return {
                "match": False,
                "answer": (
                    "Sorry, I couldn't find a relevant answer. "
                    "Please try asking differently."
                ),
                "confidence": round(best_score * 100, 2),
                "top_matches": top_matches,
                "matching_keywords": matching_keywords,
            }

        logger.debug(
            "Query '%s' matched FAQ #%s with score=%.3f.",
            user_query[:60],
            best_faq.get("id"),
            best_score,
        )
        return {
            "match": True,
            "id": best_faq["id"],
            "category": best_faq["category"],
            "question": best_faq["question"],
            "answer": best_faq["answer"],
            "confidence": round(best_score * 100, 2),
            "top_matches": top_matches,
            "matching_keywords": matching_keywords,
        }

    def search_faqs(self, search_query: str) -> list[dict]:
        """
        Case-insensitive substring search across FAQ questions and answers.

        Args:
            search_query: Keyword(s) to search for.

        Returns:
            List of matching FAQ dicts (internal keys like
            `preprocessed_tokens` excluded).
        """
        if not search_query:
            return self._clean_faqs(self.faqs)

        q_lower = search_query.lower()
        matches = [
            faq for faq in self.faqs
            if q_lower in faq["question"].lower()
            or q_lower in faq["answer"].lower()
        ]
        return self._clean_faqs(matches)

    def get_categories(self) -> list[str]:
        """
        Return a sorted, deduplicated list of all FAQ categories.

        Returns:
            List of category name strings.
        """
        return sorted({faq["category"] for faq in self.faqs})

    # ------------------------------------------------------------------
    # Private Helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _clean_faqs(faqs: list[dict]) -> list[dict]:
        """Strip internal-only keys before returning to the API layer."""
        _internal = {"preprocessed_tokens"}
        return [
            {k: v for k, v in faq.items() if k not in _internal}
            for faq in faqs
        ]
