from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
import numpy as np
class SimilarityEngine:
    def __init__(self):
        # We can configure TF-IDF vectorizer parameters if needed
        self.vectorizer = TfidfVectorizer()
        self.tfidf_matrix = None
    def fit(self, corpus):
        """
        Fits the TF-IDF Vectorizer on the preprocessed corpus.
        corpus: List of strings (preprocessed questions)
        """
        if not corpus:
            return
        self.tfidf_matrix = self.vectorizer.fit_transform(corpus)
    def calculate_similarities(self, preprocessed_query):
        """
        Computes cosine similarities between the query and all corpus questions.
        Returns a list/array of float scores.
        """
        if self.tfidf_matrix is None or self.tfidf_matrix.shape[0] == 0:
            return np.zeros(0)
            
        # Transform user query
        query_vector = self.vectorizer.transform([preprocessed_query])
        
        # Calculate cosine similarity
        similarities = cosine_similarity(query_vector, self.tfidf_matrix)
        
        # Flatten and return as standard float list
        return similarities[0].tolist()
