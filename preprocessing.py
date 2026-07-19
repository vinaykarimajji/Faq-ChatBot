"""
preprocessing.py
~~~~~~~~~~~~~~~~
NLP text preprocessing pipeline for the FAQ chatbot.

Handles: text cleaning → tokenization → stopword removal → lemmatization.
"""

import re
import logging
import nltk
from nltk.corpus import stopwords
from nltk.tokenize import word_tokenize
from nltk.stem import WordNetLemmatizer

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# NLTK Resource Management
# ---------------------------------------------------------------------------

# Map resource names to the correct nltk.data path format
_NLTK_RESOURCES = {
    "punkt":     "tokenizers/punkt",
    "punkt_tab": "tokenizers/punkt_tab",  # Required by NLTK ≥ 3.8.2
    "stopwords": "corpora/stopwords",
    "wordnet":   "corpora/wordnet",
    "omw-1.4":   "corpora/omw-1.4",
}


def download_nltk_resources() -> None:
    """
    Silently download any missing NLTK resources required by this module.
    Safe to call multiple times — checks before downloading.
    """
    for name, path in _NLTK_RESOURCES.items():
        try:
            nltk.data.find(path)
        except LookupError:
            logger.info("Downloading NLTK resource: %s", name)
            nltk.download(name, quiet=True)


# Download on module import
download_nltk_resources()


# ---------------------------------------------------------------------------
# NLP Preprocessor
# ---------------------------------------------------------------------------

class NLPPreprocessor:
    """
    Preprocesses raw text strings into clean, normalised token lists
    suitable for TF-IDF vectorisation.

    Pipeline:
        raw text → lowercase → strip special chars → tokenize
                 → remove stopwords → lemmatize → token list
    """

    def __init__(self):
        self.lemmatizer = WordNetLemmatizer()
        # Standard NLTK English stopwords (keeping question words like
        # "what", "how" helps distinguish patterns, so we use defaults).
        self.stop_words = set(stopwords.words("english"))
        logger.debug("NLPPreprocessor initialised with %d stopwords.", len(self.stop_words))

    # ------------------------------------------------------------------
    # Public Methods
    # ------------------------------------------------------------------

    def clean_text(self, text: str) -> str:
        """
        Lowercase and remove all non-alphanumeric characters
        (except whitespace).

        Args:
            text: Raw input string.

        Returns:
            Cleaned, lowercased string.
        """
        if not text:
            return ""
        text = text.lower()
        # Remove punctuation & special characters
        text = re.sub(r"[^a-zA-Z0-9\s]", "", text)
        # Collapse multiple spaces
        text = re.sub(r"\s+", " ", text).strip()
        return text

    def preprocess(self, text: str) -> list[str]:
        """
        Full preprocessing pipeline: clean → tokenize → filter → lemmatize.

        Args:
            text: Raw input string.

        Returns:
            List of clean, lemmatised tokens with stopwords removed.
        """
        cleaned = self.clean_text(text)
        if not cleaned:
            return []

        tokens = word_tokenize(cleaned)

        processed_tokens = []
        for token in tokens:
            if token not in self.stop_words:
                lemma = self.lemmatizer.lemmatize(token)
                processed_tokens.append(lemma)

        return processed_tokens

    def preprocess_as_string(self, text: str) -> str:
        """
        Convenience wrapper that returns preprocessed tokens as a
        single space-separated string (required by TfidfVectorizer).

        Args:
            text: Raw input string.

        Returns:
            Space-joined token string.
        """
        return " ".join(self.preprocess(text))
