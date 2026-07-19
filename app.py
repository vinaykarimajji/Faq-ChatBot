"""
app.py
~~~~~~
Flask application entry point for the Smart FAQ Assistant Chatbot.

Routes:
    GET  /            - Serve main UI
    POST /ask         - Query FAQ engine
    GET  /faqs        - List/search FAQs (filterable by category & keyword)
    GET  /categories  - List all FAQ categories
    GET  /export/csv  - Download FAQs as CSV
    GET  /analytics-data - Aggregated analytics for the dashboard
    GET  /health      - Health check (uptime monitoring)
"""

import csv
import io
import json
import logging
import logging.config
import os
import tempfile
from collections import Counter
from datetime import datetime

from flask import Flask, Response, jsonify, render_template, request

from chatbot.faq_engine import FAQEngine

# ---------------------------------------------------------------------------
# Logging Setup
# ---------------------------------------------------------------------------

logging.basicConfig(
    level=logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Application & Engine Initialisation
# ---------------------------------------------------------------------------

app = Flask(__name__)

faq_engine = FAQEngine()
logger.info("Smart FAQ Chatbot starting — %d FAQs loaded.", len(faq_engine.faqs))

# Paths
ANALYTICS_FILE = os.path.join(os.path.dirname(__file__), "analytics.json")

# Simple in-memory analytics cache to avoid re-reading the JSON file on every
# dashboard refresh.  Invalidated whenever a new query is logged.
_analytics_cache: dict | None = None

# Maximum allowed question length (characters)
MAX_QUESTION_LENGTH = 500

# ---------------------------------------------------------------------------
# Analytics Helpers
# ---------------------------------------------------------------------------


def load_analytics() -> dict:
    """
    Load analytics data from disk, using the in-memory cache when available.

    Returns:
        Analytics dict with keys: total_questions, queries.
    """
    global _analytics_cache
    if _analytics_cache is not None:
        return _analytics_cache

    if os.path.exists(ANALYTICS_FILE):
        try:
            with open(ANALYTICS_FILE, "r", encoding="utf-8") as f:
                _analytics_cache = json.load(f)
                return _analytics_cache
        except (json.JSONDecodeError, OSError) as exc:
            logger.error("Failed to load analytics file: %s", exc)

    _analytics_cache = {"total_questions": 0, "queries": []}
    return _analytics_cache


def save_analytics(data: dict) -> None:
    """
    Persist analytics data to disk atomically (write to temp file → rename)
    to prevent corruption on crash mid-write.

    Args:
        data: Analytics dict to persist.
    """
    global _analytics_cache
    try:
        dir_name = os.path.dirname(ANALYTICS_FILE)
        with tempfile.NamedTemporaryFile(
            "w", encoding="utf-8", dir=dir_name, delete=False, suffix=".tmp"
        ) as tmp:
            json.dump(data, tmp, indent=2)
            tmp_path = tmp.name

        os.replace(tmp_path, ANALYTICS_FILE)
        _analytics_cache = data  # Update cache with freshly saved data
    except OSError as exc:
        logger.error("Failed to save analytics: %s", exc)


def record_query(question: str, engine_result: dict) -> None:
    """
    Append a single query event to the analytics store and invalidate cache.

    Args:
        question:      Raw user question.
        engine_result: Result dict returned by FAQEngine.query().
    """
    global _analytics_cache
    analytics = load_analytics()
    analytics["total_questions"] += 1

    analytics["queries"].append(
        {
            "timestamp": datetime.now().isoformat(),
            "question": question,
            "success": engine_result.get("match", False),
            "confidence": engine_result.get("confidence", 0.0),
            "category": engine_result.get("category", "Unresolved"),
            "matched_id": engine_result.get("id"),
        }
    )

    save_analytics(analytics)
    _analytics_cache = None  # Invalidate cache so next read is fresh


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@app.route("/")
def home():
    """Serve the main chatbot UI."""
    return render_template("index.html")


@app.route("/health")
def health():
    """
    Lightweight health-check endpoint for uptime monitoring tools.

    Returns:
        JSON with status, timestamp, and FAQ count.
    """
    return jsonify(
        {
            "status": "ok",
            "timestamp": datetime.now().isoformat(),
            "faqs_loaded": len(faq_engine.faqs),
        }
    )


@app.route("/ask", methods=["POST"])
def ask():
    """
    Accept a user question, run similarity matching, log analytics,
    and return the answer with metadata.

    Request JSON:
        { "question": "..." }

    Returns:
        JSON result dict from FAQEngine.query() or error response.
    """
    data = request.get_json(silent=True) or {}
    user_query = data.get("question", "").strip()

    if not user_query:
        logger.debug("/ask called with empty question.")
        return jsonify({"answer": "Please ask a question.", "confidence": 0.0, "match": False}), 400

    if len(user_query) > MAX_QUESTION_LENGTH:
        logger.warning("/ask question truncated — length %d > max %d.", len(user_query), MAX_QUESTION_LENGTH)
        return (
            jsonify({
                "answer": f"Question too long. Please keep it under {MAX_QUESTION_LENGTH} characters.",
                "confidence": 0.0,
                "match": False,
            }),
            400,
        )

    logger.debug("Query received: '%s'", user_query[:80])
    result = faq_engine.query(user_query)
    record_query(user_query, result)

    return jsonify(result)


@app.route("/faqs", methods=["GET"])
def get_faqs():
    """
    Return FAQs optionally filtered by category and/or search keyword.

    Query params:
        category (str): Filter by category name (case-insensitive). 'all' = no filter.
        search   (str): Keyword search across question and answer text.

    Returns:
        JSON array of FAQ objects (id, category, question, answer).
    """
    category = request.args.get("category", "").strip()
    search = request.args.get("search", "").strip()

    # Search first (returns clean dicts already)
    results = faq_engine.search_faqs(search) if search else faq_engine._clean_faqs(faq_engine.faqs)

    # Then apply category filter if specified
    if category and category.lower() != "all":
        results = [faq for faq in results if faq["category"].lower() == category.lower()]

    logger.debug("/faqs → category=%r search=%r → %d results", category, search, len(results))
    return jsonify(results)


@app.route("/categories", methods=["GET"])
def get_categories():
    """
    Return all unique FAQ categories, sorted alphabetically.

    Returns:
        JSON array of category name strings.
    """
    return jsonify(faq_engine.get_categories())


@app.route("/export/csv", methods=["GET"])
def export_csv():
    """
    Download the entire FAQ database as a UTF-8 CSV file.

    Returns:
        CSV file attachment.
    """
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["ID", "Category", "Question", "Answer"])

    for faq in faq_engine.faqs:
        writer.writerow([faq["id"], faq["category"], faq["question"], faq["answer"]])

    response = Response(output.getvalue(), mimetype="text/csv")
    response.headers["Content-Disposition"] = "attachment; filename=faq_database.csv"
    return response


@app.route("/analytics-data", methods=["GET"])
def get_analytics_data():
    """
    Aggregate query logs and return structured data for the admin dashboard.

    Returns:
        JSON with: total_faqs, total_questions, resolved_count,
        unresolved_count, most_asked (top 5), category_distribution,
        activity_timeline (last 7 days), avg_confidence.
    """
    analytics = load_analytics()
    queries = analytics.get("queries", [])

    total_questions = analytics.get("total_questions", 0)
    unresolved_count = sum(1 for q in queries if not q.get("success", False))
    resolved_count = total_questions - unresolved_count

    # Top 5 most frequently matched FAQs
    matched_ids = [
        q["matched_id"]
        for q in queries
        if q.get("success") and q.get("matched_id") is not None
    ]
    id_counts = Counter(matched_ids)
    most_asked = []
    for faq_id, count in id_counts.most_common(5):
        faq_item = next((f for f in faq_engine.faqs if f["id"] == faq_id), None)
        if faq_item:
            most_asked.append(
                {
                    "question": faq_item["question"],
                    "category": faq_item["category"],
                    "count": count,
                }
            )

    # Category distribution across successful queries
    category_counts = Counter(
        q["category"] for q in queries if q.get("success")
    )

    # Activity timeline — queries per date, last 7 days
    activity_by_date: dict[str, int] = {}
    for q in queries:
        try:
            date_str = q["timestamp"].split("T")[0]
            activity_by_date[date_str] = activity_by_date.get(date_str, 0) + 1
        except (KeyError, AttributeError):
            pass

    sorted_dates = sorted(activity_by_date.keys())[-7:]
    timeline = {date: activity_by_date[date] for date in sorted_dates}

    # Average confidence across all queries
    avg_confidence = (
        sum(q.get("confidence", 0.0) for q in queries) / len(queries)
        if queries
        else 0.0
    )

    return jsonify(
        {
            "total_faqs": len(faq_engine.faqs),
            "total_questions": total_questions,
            "resolved_count": resolved_count,
            "unresolved_count": unresolved_count,
            "most_asked": most_asked,
            "category_distribution": dict(category_counts),
            "activity_timeline": timeline,
            "avg_confidence": round(avg_confidence, 2),
        }
    )


# ---------------------------------------------------------------------------
# Dev Server Entry Point
# ---------------------------------------------------------------------------

def _seed_analytics_if_empty() -> None:
    """Populate analytics with representative mock data on first run."""
    import random
    from datetime import timedelta

    init_analytics = load_analytics()
    if init_analytics["total_questions"] > 0:
        return

    now = datetime.now()
    categories = ["Technology", "Education", "Internship", "Python", "Web Development"]
    mock_queries = []

    for i in range(25):
        days_ago = random.randint(0, 5)
        q_time = now - timedelta(days=days_ago, hours=random.randint(1, 23))
        cat = random.choice(categories)
        success = random.random() > 0.15
        conf = random.uniform(60.0, 99.0) if success else random.uniform(5.0, 19.0)

        matching_id = None
        if success and faq_engine.faqs:
            cat_faqs = [f for f in faq_engine.faqs if f["category"] == cat]
            if cat_faqs:
                matching_id = random.choice(cat_faqs)["id"]

        mock_queries.append(
            {
                "timestamp": q_time.isoformat(),
                "question": f"Sample query about {cat} #{i}",
                "success": success,
                "confidence": conf,
                "category": cat if success else "Unresolved",
                "matched_id": matching_id,
            }
        )

    init_analytics["total_questions"] = len(mock_queries)
    init_analytics["queries"] = sorted(mock_queries, key=lambda x: x["timestamp"])
    save_analytics(init_analytics)
    logger.info("Analytics seeded with %d mock queries.", len(mock_queries))


if __name__ == "__main__":
    _seed_analytics_if_empty()
    app.run(debug=True, host="0.0.0.0", port=5000)