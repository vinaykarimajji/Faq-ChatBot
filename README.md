# Smart FAQ Assistant Chatbot
An attractive, responsive, and highly professional FAQ Chatbot web application designed with a modern **Glassmorphism UI** on the frontend, and a **Natural Language Processing (NLP)** similarity engine on the backend. Built using Python, Flask, NLTK, Scikit-learn, and Vanilla HTML/CSS/JavaScript.
## Project Structure
```text
faq-chatbot/
│
├── app.py                      # Flask Application entry point, routing, and analytics
├── faq_data.json               # Stored FAQ database (50+ questions categorized)
├── requirements.txt            # Python dependencies (Flask, nltk, scikit-learn, numpy)
├── README.md                   # Project documentation, instructions, and design breakdown
│
├── templates/
│   └── index.html              # Main frontend HTML file (SPA container)
│
├── static/
│   ├── css/
│   │   └── style.css           # Glassmorphism, animations, layouts, dark/light variables
│   └── js/
│       └── script.js           # Web APIs (Fetch, Speech, Synthesis), UI logic, and charting
│
└── chatbot/
    ├── __init__.py
    ├── preprocessing.py        # Text processing (Tokenization, Stopwords, Lemmatization)
    ├── similarity.py           # TF-IDF conversion and Cosine Similarity computations
    └── faq_engine.py           # Coordinator class wrapping preprocessing and matching
```
---
## Key Features
1. **NLP Processing & Matching**:
   * Tokenization, cleaning, stopword removal, and WordNet lemmatization via **NLTK**.
   * TF-IDF vectorization and **Cosine Similarity** matching via **Scikit-learn**.
   * Display of confidence scores, matched keywords, and the top 3 alternative matches.
   * Intelligent fallback response when confidence falls below threshold.
2. **Premium Interface (Glassmorphism)**:
   * Glassmorphism transparency cards, sleek borders, smooth animations, and gradient backdrops.
   * Collapsible left sidebar for mobile displays.
   * Personal profile customizer (remembers user name in `localStorage`).
   * Light and Dark Theme toggles.
   * Dynamic, animated SVG chatbot avatar.
3. **Advanced Web Capabilities**:
   * **Voice Input (Speech-To-Text)**: Speak queries directly using the browser's SpeechRecognition API.
   * **Voice Output (Text-To-Speech)**: Bot reads answers aloud using natural-sounding browser SpeechSynthesis voices.
   * **Download Transcript (PDF)**: Compiles the chat session history into a PDF file locally using `jsPDF`.
   * **Export Database (CSV)**: Instantly download the complete JSON FAQ list as a clean CSV.
   * **Copy to Clipboard**: Quick-copy icons for bot replies.
4. **Admin Analytics Dashboard**:
   * Metrics on total FAQs, total questions, average confidence rating, and resolution success rates.
   * **Line Chart**: Query frequency over the last 7 days (powered by **Chart.js**).
   * **Doughnut Chart**: Query distribution across categories.
   * **Top Frequently Asked Questions**: Real-time frequency tracker of queries.
---
## Installation & Setup
### Prerequisites
- Python 3.8 or higher
- pip (Python Package Installer)
- Modern web browser (Chrome, Edge, or Safari recommended for Speech APIs)
### Step-by-Step Guide
1. **Clone or copy the directory**:
   Place all files in your workspace directory (e.g. `C:\Users\vinay\.gemini\antigravity\scratch\faq-chatbot`).
2. **Open your Terminal (PowerShell / Command Prompt)** and navigate to the project directory:
   ```bash
   cd C:\Users\vinay\.gemini\antigravity\scratch\faq-chatbot
   ```
3. **Create a Virtual Environment (Optional but recommended)**:
   ```bash
   python -m venv venv
   # Activate it:
   # On Windows:
   .\venv\Scripts\activate
   # On macOS/Linux:
   source venv/bin/activate
   ```
4. **Install Dependencies**:
   ```bash
   pip install -r requirements.txt
   ```
   *Note: NLTK will automatically download necessary databases (`punkt`, `stopwords`, `wordnet`) on the first application launch.*
5. **Run the Flask Server**:
   ```bash
   python app.py
   ```
6. **Access the Application**:
   Open your browser and navigate to:
   ```text
   http://127.0.0.1:5000
   ```
---
## Project Explanation
- **How it Works**:
  1. The Flask server starts and initializes the `FAQEngine`. The engine loads 50+ question-answer records from `faq_data.json`.
  2. The NLP pipeline cleans the questions (lowercasing, removing special characters) and performs tokenization, stopword filtering, and lemmatization (reducing words to root forms: e.g. "learning" -> "learn").
  3. Scikit-learn's `TfidfVectorizer` compiles this processed vocabulary and transforms all questions into high-dimensional TF-IDF vectors.
  4. When a user submits a query (via keyboard or microphone), it undergoes the exact same preprocessing and is transformed into a vector.
  5. The `SimilarityEngine` calculates the Cosine Similarity score between the user query and all database questions.
  6. If the highest score exceeds `0.20`, the bot responds with the corresponding answer, highlights intersecting keywords, and returns the top 3 similar entries. Otherwise, a fallback message is served.
  7. Every question query, match confidence, and timestamp is stored in `analytics.json` to feed the live dashboard graphs.
---
## Mentor Presentation Notes
When presenting this project to your mentor, highlight the following design decisions:
- **Client-Side Speech Integration**: Instead of sending massive audio files to the server (which incurs network latency and processing overhead), the project utilizes the native **Web Speech APIs** (`SpeechRecognition` & `SpeechSynthesis`). This ensures instant transcription, works offline or online without extra API keys, and scales cost-effectively.
- **Adaptive Fallback Handling**: Instead of a hard-coded strict string matcher, the bot uses soft matching. A threshold limit of 20% ensures that even minor grammatical variations, spelling mistakes, or synonyms will still land on the correct answer, while off-topic queries are elegantly handled.
- **Glassmorphism Design Tokens**: The visual layout uses standard glassmorphism tokens (`backdrop-filter: blur(16px)` + translucent backgrounds and borders). HSL variables enable smooth transitions when toggling Light/Dark modes without code duplications.
- **Persisted Analytics**: Demonstrates full-stack capability by writing structured logs to `analytics.json` on the server and aggregating them dynamically to construct Chart.js graphs inside the dashboard.