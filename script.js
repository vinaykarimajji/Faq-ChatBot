/**
 * Smart FAQ Assistant Chatbot — Client Controller
 * =================================================
 * Architecture (sections):
 *   1. CONFIG           — central, easy-to-edit configuration object
 *   2. STATE            — mutable runtime state
 *   3. DOM CACHE        — pre-fetched element references
 *   4. INIT             — app bootstrap
 *   5. THEME & PROFILE  — theme toggle, username persistence
 *   6. SIDEBAR          — drawer, category counts, FAQ list
 *   7. CHAT             — send/receive messages, typing indicator
 *   8. RENDERING        — appendMessage, appendBotResponse, formatAnswer
 *   9. TTS / STT        — speechSynthesis + SpeechRecognition
 *  10. DASHBOARD        — analytics fetch, chart rendering
 *  11. PDF EXPORT       — jsPDF chat history download
 *  12. UI CONTROLS      — modals, toast, clear, shortcuts
 *  13. UTILITIES        — escapeHTML, formatTime, debounce, etc.
 */

'use strict';

document.addEventListener('DOMContentLoaded', () => {

    // =========================================================================
    // 1. CONFIG
    // =========================================================================
    const CONFIG = {
        /** Minimum confidence (0–100) before the badge shows as "high" */
        CONFIDENCE_HIGH_THRESHOLD: 75,
        /** Minimum confidence before badge shows as "medium" (else "low") */
        CONFIDENCE_MED_THRESHOLD: 40,
        /** Debounce delay for FAQ search input (ms) */
        SEARCH_DEBOUNCE_MS: 300,
        /** How long toasts stay visible before auto-dismissing (ms) */
        TOAST_DURATION_MS: 3200,
        /** LocalStorage key for dark-theme preference */
        LS_DARK_THEME: 'faq_chatbot_darktheme',
        /** LocalStorage key for username */
        LS_USERNAME: 'faq_chatbot_username',
        /** Default username if none stored */
        DEFAULT_USERNAME: 'Developer',
    };

    // =========================================================================
    // 2. STATE
    // =========================================================================
    const state = {
        messageCount:   0,
        ttsEnabled:     true,
        selectedCategory: 'all',
        searchQuery:    '',
        activityChart:  null,   // Chart.js instance
        categoryChart:  null,   // Chart.js instance
        isLoading:      false,  // Prevents double-sends
    };

    // =========================================================================
    // 3. DOM CACHE
    // =========================================================================

    // Layout
    const body              = document.body;
    const sidebar           = document.getElementById('sidebar');
    const sidebarBackdrop   = document.getElementById('sidebarBackdrop');
    const hamburgerMenu     = document.getElementById('hamburgerMenu');
    const closeSidebarBtn   = document.getElementById('closeSidebar');

    // Profile
    const userNameSpan      = document.getElementById('userName');
    const editNameBtn       = document.getElementById('editNameBtn');
    const nameModal         = document.getElementById('nameModal');
    const userNameInput     = document.getElementById('userNameInput');
    const saveNameBtn       = document.getElementById('saveNameBtn');
    const closeNameBtn      = document.getElementById('closeNameBtn');
    const userGreetingEls   = document.querySelectorAll('.user-greeting-name');

    // Chat
    const messagesContainer = document.getElementById('messagesContainer');
    const chatInputField    = document.getElementById('chatInputField');
    const sendMsgBtn        = document.getElementById('sendMsgBtn');
    const typingIndicator   = document.getElementById('typingIndicator');
    const sessionMsgCount   = document.getElementById('sessionMsgCount');
    const botStatusDot      = document.getElementById('botStatusDot');
    const botStatusText     = document.getElementById('botStatusText');

    // TTS / Voice
    const ttsToggleGlobal   = document.getElementById('ttsToggleGlobal');
    const voiceInputBtn     = document.getElementById('voiceInputBtn');
    const voicePulse        = voiceInputBtn?.querySelector('.voice-pulse');

    // Sidebar controls
    const themeToggleBtn    = document.getElementById('themeToggleBtn');
    const exportCsvBtn      = document.getElementById('exportCsvBtn');
    const exportPdfBtn      = document.getElementById('exportPdfBtn');
    const clearChatBtn      = document.getElementById('clearChatBtn');
    const openDashboardBtn  = document.getElementById('openDashboardBtn');
    const faqList           = document.getElementById('faqList');
    const faqSearchInput    = document.getElementById('faqSearchInput');
    const clearSearchBtn    = document.getElementById('clearSearchBtn');
    const categoryButtons   = document.querySelectorAll('.category-btn');

    // Dashboard
    const dashboardModal        = document.getElementById('dashboardModal');
    const closeDashboardBtn     = document.getElementById('closeDashboardBtn');
    const refreshDashboardBtn   = document.getElementById('refreshDashboardBtn');
    const statTotalFaqs         = document.getElementById('statTotalFaqs');
    const statTotalQueries      = document.getElementById('statTotalQueries');
    const statResolvedCount     = document.getElementById('statResolvedCount');
    const statUnresolvedCount   = document.getElementById('statUnresolvedCount');
    const statAvgConfidence     = document.getElementById('statAvgConfidence');
    const topQuestionsTableBody = document.getElementById('topQuestionsTableBody');

    // About / Info
    const aboutBtn      = document.getElementById('aboutBtn');
    const aboutModal    = document.getElementById('aboutModal');
    const closeAboutBtn = document.getElementById('closeAboutBtn');

    // Toast
    const toastContainer = document.getElementById('toastContainer');

    // =========================================================================
    // 4. INIT
    // =========================================================================

    function initApp() {
        console.group('🤖 SmartFAQ Chatbot Init');

        _loadUserProfile();
        _loadThemePreference();
        _registerUiListeners();
        _registerVoiceRecognition();
        _registerKeyboardShortcuts();

        fetchSidebarFAQs();
        fetchCategoryCounts();

        console.groupEnd();
    }

    initApp();

    // =========================================================================
    // 5. THEME & PROFILE
    // =========================================================================

    function _loadUserProfile() {
        const name = localStorage.getItem(CONFIG.LS_USERNAME) || CONFIG.DEFAULT_USERNAME;
        _applyUsername(name);
    }

    function _applyUsername(name) {
        userNameSpan.textContent  = name;
        userNameInput.value       = name;
        userGreetingEls.forEach(el => (el.textContent = name));
    }

    function _loadThemePreference() {
        const isDark = localStorage.getItem(CONFIG.LS_DARK_THEME) === 'true';
        _setTheme(isDark);
    }

    function _setTheme(dark) {
        body.classList.toggle('dark-theme',  dark);
        body.classList.toggle('light-theme', !dark);
        themeToggleBtn.innerHTML = dark
            ? '<i class="fa-solid fa-sun" aria-hidden="true"></i>'
            : '<i class="fa-solid fa-moon" aria-hidden="true"></i>';
        themeToggleBtn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    }

    function _toggleTheme() {
        const isDark = body.classList.contains('dark-theme');
        _setTheme(!isDark);
        localStorage.setItem(CONFIG.LS_DARK_THEME, String(!isDark));
    }

    // =========================================================================
    // 6. SIDEBAR — FAQ list, categories, counts
    // =========================================================================

    /**
     * Fetch and render the FAQ list in the sidebar.
     * Uses the currently active category filter and search query.
     */
    async function fetchSidebarFAQs() {
        faqList.innerHTML = `
            <div class="faq-loader">
                <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Loading…
            </div>`;

        let url = `/faqs?category=${encodeURIComponent(state.selectedCategory)}`;
        if (state.searchQuery) {
            url += `&search=${encodeURIComponent(state.searchQuery)}`;
        }

        try {
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const faqs = await res.json();
            _renderFaqList(faqs);
        } catch (err) {
            console.error('[FAQ Sidebar] Fetch error:', err);
            faqList.innerHTML = `
                <div class="faq-loader text-center">
                    <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
                    Error loading FAQs.
                </div>`;
        }
    }

    /**
     * Fetch FAQ counts per category from the backend and update badge spans.
     */
    async function fetchCategoryCounts() {
        try {
            const [allRes, catRes] = await Promise.all([
                fetch('/faqs?category=all'),
                fetch('/categories'),
            ]);
            const allFaqs    = await allRes.json();
            const categories = await catRes.json();

            // Count per category
            const counts = {};
            allFaqs.forEach(faq => {
                counts[faq.category] = (counts[faq.category] || 0) + 1;
            });

            // Update "All" badge
            const allBadge = document.getElementById('count-all');
            if (allBadge) allBadge.textContent = allFaqs.length;

            // Update per-category badges
            const catBadgeMap = {
                'Technology':      'count-technology',
                'Education':       'count-education',
                'Internship':      'count-internship',
                'Python':          'count-python',
                'Web Development': 'count-webdev',
            };
            Object.entries(catBadgeMap).forEach(([cat, id]) => {
                const el = document.getElementById(id);
                if (el) el.textContent = counts[cat] || 0;
            });
        } catch (err) {
            console.warn('[Category Counts] Could not fetch:', err);
        }
    }

    function _renderFaqList(faqs) {
        if (faqs.length === 0) {
            faqList.innerHTML = '<div class="faq-loader text-center">No matching FAQs found.</div>';
            return;
        }

        faqList.innerHTML = '';
        const fragment = document.createDocumentFragment();

        faqs.forEach(faq => {
            const item = document.createElement('div');
            item.className = 'faq-list-item';
            item.setAttribute('role', 'listitem');
            item.innerHTML = `
                <h4>${escapeHTML(faq.question)}</h4>
                <div class="item-meta">
                    <span>${escapeHTML(faq.category)}</span>
                    <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                </div>`;
            item.addEventListener('click', () => {
                chatInputField.value = faq.question;
                sendMessage();
                // Close sidebar on mobile after selection
                if (window.innerWidth <= 768) _closeSidebar();
            });
            fragment.appendChild(item);
        });

        faqList.appendChild(fragment);
    }

    function _openSidebar() {
        sidebar.classList.add('active');
        sidebarBackdrop.classList.add('active');
        sidebarBackdrop.setAttribute('aria-hidden', 'false');
    }

    function _closeSidebar() {
        sidebar.classList.remove('active');
        sidebarBackdrop.classList.remove('active');
        sidebarBackdrop.setAttribute('aria-hidden', 'true');
    }

    // =========================================================================
    // 7. CHAT — send & receive
    // =========================================================================

    /**
     * Send the current input field text as a user message.
     * Handles empty input, loading state, and server errors gracefully.
     */
    function sendMessage() {
        const text = chatInputField.value.trim();
        if (!text || state.isLoading) return;

        stopSpeaking();
        _appendUserMessage(text);
        chatInputField.value = '';
        _resetTextareaHeight();

        state.messageCount++;
        sessionMsgCount.textContent = state.messageCount;

        _setTypingState(true);

        console.debug('[Chat] Sending query:', text.substring(0, 80));

        fetch('/ask', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ question: text }),
        })
        .then(async res => {
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                throw new Error(body.answer || `Server error ${res.status}`);
            }
            return res.json();
        })
        .then(data => {
            _setTypingState(false);
            _appendBotResponse(data);
        })
        .catch(err => {
            console.error('[Chat] Fetch error:', err);
            _setTypingState(false);
            _appendSystemError(err.message || 'Could not reach the server. Please try again.');
        });
    }

    // =========================================================================
    // 8. RENDERING — message builders
    // =========================================================================

    function _appendUserMessage(text) {
        const div = document.createElement('div');
        div.className = 'message user-message';
        div.setAttribute('role', 'listitem');
        div.innerHTML = `
            <div class="message-bubble"><p>${escapeHTML(text)}</p></div>
            <span class="message-time" aria-label="Sent at">${_formatTime()}</span>`;
        messagesContainer.appendChild(div);
        _scrollToBottom();
    }

    function _appendSystemError(message) {
        const div = document.createElement('div');
        div.className = 'message bot-message';
        div.setAttribute('role', 'listitem');
        div.innerHTML = `
            <div class="message-bubble" style="border-color: var(--accent-red);">
                <p><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"
                      style="color:var(--accent-red);margin-right:6px;"></i>
                   ${escapeHTML(message)}</p>
            </div>
            <span class="message-time">${_formatTime()}</span>`;
        messagesContainer.appendChild(div);
        _scrollToBottom();
    }

    function _appendBotResponse(data) {
        // --- Confidence badge class ---
        let confClass = 'low';
        if (data.confidence >= CONFIG.CONFIDENCE_HIGH_THRESHOLD) confClass = 'high';
        else if (data.confidence >= CONFIG.CONFIDENCE_MED_THRESHOLD) confClass = 'medium';

        // --- Keywords HTML ---
        let keywordsHTML = '';
        if (data.matching_keywords?.length > 0) {
            const chips = data.matching_keywords
                .map(kw => `<span class="keyword-highlight">${escapeHTML(kw)}</span>`)
                .join('');
            keywordsHTML = `
                <div class="msg-keywords">
                    <i class="fa-solid fa-key" aria-hidden="true"></i>
                    ${chips}
                </div>`;
        }

        // --- Similar questions HTML ---
        let alternativesHTML = '';
        if (data.top_matches?.length > 1) {
            const filtered = data.top_matches.filter(m => !data.match || m.id !== data.id);
            if (filtered.length > 0) {
                const items = filtered.map(alt =>
                    `<div class="alternative-item" data-question="${escapeHTML(alt.question)}">
                        • ${escapeHTML(alt.question)}
                        <span class="text-muted">(${alt.score}%)</span>
                     </div>`
                ).join('');
                alternativesHTML = `
                    <div class="alternatives-container">
                        <button class="alternatives-header" aria-expanded="false">
                            <span>
                                <i class="fa-solid fa-list-check" aria-hidden="true"></i>
                                Similar Questions
                            </span>
                            <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                        </button>
                        <div class="alternatives-list hidden">${items}</div>
                    </div>`;
            }
        }

        const div = document.createElement('div');
        div.className = 'message bot-message';
        div.setAttribute('role', 'listitem');
        div.innerHTML = `
            <div class="message-bubble">
                <div class="bubble-text-content">${_formatAnswerText(data.answer)}</div>

                <div class="message-meta-panel">
                    <span class="confidence-badge ${confClass}" title="Match confidence">
                        <i class="fa-solid fa-circle-nodes" aria-hidden="true"></i>
                        ${data.confidence}% Match
                    </span>
                    ${keywordsHTML}
                    <div class="bot-message-actions">
                        <button class="bubble-action-btn copy-btn" title="Copy response"
                                aria-label="Copy bot response">
                            <i class="fa-solid fa-copy" aria-hidden="true"></i>
                        </button>
                        <button class="bubble-action-btn speak-btn" title="Read aloud"
                                aria-label="Read response aloud">
                            <i class="fa-solid fa-volume-high" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
                ${alternativesHTML}
            </div>
            <span class="message-time" aria-label="Received at">${_formatTime()}</span>`;

        messagesContainer.appendChild(div);
        _scrollToBottom();

        // --- Wire action buttons ---
        const speakBtn = div.querySelector('.speak-btn');
        const copyBtn  = div.querySelector('.copy-btn');

        speakBtn.addEventListener('click', () => speakText(data.answer, speakBtn));

        copyBtn.addEventListener('click', () => {
            navigator.clipboard.writeText(data.answer)
                .then(() => {
                    const orig = copyBtn.innerHTML;
                    copyBtn.innerHTML = '<i class="fa-solid fa-check" style="color:var(--accent-green)"></i>';
                    setTimeout(() => { copyBtn.innerHTML = orig; }, 2000);
                    showToast('Copied to clipboard!', 'success');
                })
                .catch(() => showToast('Copy failed — please copy manually.', 'error'));
        });

        // Alternative items click
        div.querySelectorAll('.alternative-item').forEach(item => {
            item.addEventListener('click', () => {
                chatInputField.value = item.getAttribute('data-question');
                sendMessage();
            });
        });

        // Alternatives collapse toggle
        const altHeader = div.querySelector('.alternatives-header');
        if (altHeader) {
            altHeader.addEventListener('click', () => {
                const list    = div.querySelector('.alternatives-list');
                const chevron = altHeader.querySelector('[class^="fa-solid fa-chevron"]') ||
                                altHeader.querySelector('.fa-chevron-down') ||
                                altHeader.querySelector('.fa-chevron-up');
                const expanded = !list.classList.contains('hidden');
                list.classList.toggle('hidden', expanded);
                if (chevron) {
                    chevron.className = expanded
                        ? 'fa-solid fa-chevron-down'
                        : 'fa-solid fa-chevron-up';
                }
                altHeader.setAttribute('aria-expanded', String(!expanded));
            });
        }

        // Auto-read if TTS is enabled
        if (state.ttsEnabled) speakText(data.answer, speakBtn);
    }

    // =========================================================================
    // 9. TTS / STT
    // =========================================================================

    /**
     * Speak text aloud via the Web Speech Synthesis API.
     * @param {string} text - The text to speak.
     * @param {HTMLElement} [btn] - Button element to show stop icon while speaking.
     */
    function speakText(text, btn) {
        stopSpeaking();
        if (!('speechSynthesis' in window)) return;

        const clean     = text.replace(/`|•/g, '');
        const utterance = new SpeechSynthesisUtterance(clean);

        // Prefer natural English voice
        const voices = window.speechSynthesis.getVoices();
        const voice  = voices.find(v =>
            v.name.includes('Google US English') ||
            v.name.includes('Natural') ||
            (v.lang.startsWith('en') && v.name.toLowerCase().includes('female'))
        ) || voices.find(v => v.lang.startsWith('en'));

        if (voice) utterance.voice = voice;
        utterance.rate  = 1.0;
        utterance.pitch = 1.05;

        utterance.onstart = () => {
            if (btn) {
                btn.innerHTML = '<i class="fa-solid fa-stop" style="color:var(--accent-red)"></i>';
                btn.title = 'Stop speaking';
            }
        };
        utterance.onend = utterance.onerror = () => {
            if (btn) {
                btn.innerHTML = '<i class="fa-solid fa-volume-high" aria-hidden="true"></i>';
                btn.title = 'Read aloud';
            }
        };

        window.speechSynthesis.speak(utterance);
    }

    function stopSpeaking() {
        if ('speechSynthesis' in window && window.speechSynthesis.speaking) {
            window.speechSynthesis.cancel();
        }
        document.querySelectorAll('.speak-btn').forEach(btn => {
            btn.innerHTML = '<i class="fa-solid fa-volume-high" aria-hidden="true"></i>';
            btn.title = 'Read aloud';
        });
    }

    /**
     * Register Speech Recognition (STT) on the voice input button.
     * Gracefully disables the button if the browser doesn't support it.
     */
    function _registerVoiceRecognition() {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            if (voiceInputBtn) {
                voiceInputBtn.style.opacity = '0.4';
                voiceInputBtn.title = 'Voice input not supported in this browser';
                voiceInputBtn.disabled = true;
            }
            console.warn('[STT] SpeechRecognition not supported.');
            return;
        }

        const recognition = new SR();
        recognition.continuous     = false;
        recognition.lang           = 'en-US';
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;

        let recording = false;

        voiceInputBtn.addEventListener('click', () => {
            recording ? recognition.stop() : recognition.start();
        });

        recognition.onstart = () => {
            recording = true;
            voiceInputBtn.classList.add('recording');
            voicePulse?.classList.remove('hidden');
            chatInputField.placeholder = '🎤 Listening…';
            console.debug('[STT] Recording started.');
        };

        recognition.onend = () => {
            recording = false;
            voiceInputBtn.classList.remove('recording');
            voicePulse?.classList.add('hidden');
            chatInputField.placeholder = 'Ask Aida something… (Enter to send)';
        };

        recognition.onresult = event => {
            const transcript = event.results[0][0].transcript;
            console.debug('[STT] Transcript:', transcript);
            chatInputField.value = transcript;
            chatInputField.focus();
            _adjustTextareaHeight();
        };

        recognition.onerror = event => {
            console.error('[STT] Error:', event.error);
            showToast(`Voice input error: ${event.error}`, 'warning');
        };
    }

    // =========================================================================
    // 10. DASHBOARD
    // =========================================================================

    /**
     * Fetch aggregated analytics data from the server and render the dashboard.
     * @param {boolean} [isRefresh=false] - If true, shows visual refresh feedback.
     */
    async function loadDashboardData(isRefresh = false) {
        if (isRefresh && refreshDashboardBtn) {
            const icon = refreshDashboardBtn.querySelector('i');
            icon?.classList.add('spinning');
        }

        try {
            const res = await fetch('/analytics-data');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();

            console.debug('[Dashboard] Data received:', data);

            statTotalFaqs.textContent      = data.total_faqs;
            statTotalQueries.textContent   = data.total_questions;
            statResolvedCount.textContent  = data.resolved_count;
            statUnresolvedCount.textContent = data.unresolved_count;
            statAvgConfidence.textContent  = data.avg_confidence + '%';

            // Top questions table
            if (data.most_asked?.length > 0) {
                topQuestionsTableBody.innerHTML = data.most_asked.map(item => `
                    <tr>
                        <td>${escapeHTML(item.question)}</td>
                        <td><span class="keyword-highlight">${escapeHTML(item.category)}</span></td>
                        <td><strong>${item.count}</strong></td>
                    </tr>`).join('');
            } else {
                topQuestionsTableBody.innerHTML = `
                    <tr>
                        <td colspan="3" class="text-center text-muted">
                            No queries logged yet. Try asking Aida some questions!
                        </td>
                    </tr>`;
            }

            _renderActivityChart(data.activity_timeline);
            _renderCategoryChart(data.category_distribution);

            if (isRefresh) showToast('Dashboard refreshed!', 'success');
        } catch (err) {
            console.error('[Dashboard] Error:', err);
            showToast('Failed to load dashboard data.', 'error');
        } finally {
            if (refreshDashboardBtn) {
                refreshDashboardBtn.querySelector('i')?.classList.remove('spinning');
            }
        }
    }

    function _renderActivityChart(timeline) {
        const ctx    = document.getElementById('activityChart')?.getContext('2d');
        if (!ctx) return;

        const labels = Object.keys(timeline);
        const values = Object.values(timeline);
        const isDark = body.classList.contains('dark-theme');
        const grid   = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)';
        const tick   = isDark ? '#cbd5e1' : '#475569';

        state.activityChart?.destroy();
        state.activityChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Queries',
                    data: values,
                    borderColor: '#6366f1',
                    backgroundColor: 'rgba(99,102,241,0.10)',
                    borderWidth: 2.5,
                    fill: true,
                    tension: 0.38,
                    pointBackgroundColor: '#a855f7',
                    pointBorderColor: '#ffffff',
                    pointRadius: 4,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: {
                        grid:         { color: grid },
                        ticks:        { color: tick, precision: 0 },
                        beginAtZero:  true,
                    },
                    x: {
                        grid:  { display: false },
                        ticks: { color: tick },
                    },
                },
            },
        });
    }

    function _renderCategoryChart(categories) {
        const ctx = document.getElementById('categoryChart')?.getContext('2d');
        if (!ctx) return;

        let labels = Object.keys(categories);
        let values = Object.values(categories);
        if (labels.length === 0) { labels = ['No data yet']; values = [1]; }

        const isDark = body.classList.contains('dark-theme');
        const tick   = isDark ? '#cbd5e1' : '#475569';

        state.categoryChart?.destroy();
        state.categoryChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels,
                datasets: [{
                    data: values,
                    backgroundColor: [
                        '#6366f1', '#a855f7', '#10b981',
                        '#f59e0b', '#ef4444', '#06b6d4',
                    ],
                    borderWidth: isDark ? 2 : 1,
                    borderColor: isDark ? '#1e293b' : '#ffffff',
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { color: tick, font: { family: 'Inter', size: 11 } },
                    },
                },
            },
        });
    }

    // =========================================================================
    // 11. PDF EXPORT
    // =========================================================================

    function _downloadChatPDF() {
        if (!window.jspdf) {
            showToast('PDF library not loaded. Please check your connection.', 'error');
            return;
        }
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        const margin = 15;
        const pageH  = doc.internal.pageSize.height;
        const maxW   = 180;
        let y = 20;

        // Title
        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(18);
        doc.setTextColor(99, 102, 241);
        doc.text('Smart FAQ Assistant — Chat History', margin, y);
        y += 8;

        doc.setFont('Helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(100, 116, 139);
        doc.text(
            `User: ${userNameSpan.textContent}  |  ${new Date().toLocaleString()}`,
            margin, y
        );
        y += 8;
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y, margin + maxW, y);
        y += 12;

        const messageEls = messagesContainer.querySelectorAll('.message');
        if (messageEls.length === 0) {
            doc.text('No messages recorded in this session.', margin, y);
            doc.save('Aida_Chat_History.pdf');
            return;
        }

        doc.setFontSize(11);
        messageEls.forEach(el => {
            const isUser  = el.classList.contains('user-message');
            const sender  = isUser ? `[${userNameSpan.textContent}]` : '[Aida]';
            const timeEl  = el.querySelector('.message-time');
            const time    = timeEl?.textContent || '';

            // Extract text — prefer .bubble-text-content, fallback to .message-bubble p
            const contentEl = el.querySelector('.bubble-text-content') ||
                              el.querySelector('.message-bubble > p');
            if (!contentEl) return;
            const text = contentEl.innerText || contentEl.textContent || '';

            if (y > pageH - 30) { doc.addPage(); y = margin; }

            // Sender line
            doc.setFont('Helvetica', 'bold');
            doc.setTextColor(isUser ? 79 : 99, isUser ? 70 : 102, isUser ? 229 : 241);
            doc.text(`${sender} — ${time}`, margin, y);
            y += 6;

            // Message body
            doc.setFont('Helvetica', 'normal');
            doc.setTextColor(51, 65, 85);
            const lines = doc.splitTextToSize(text.trim(), maxW);
            lines.forEach(line => {
                if (y > pageH - 20) { doc.addPage(); y = margin; }
                doc.text(line, margin, y);
                y += 5.5;
            });
            y += 5;
        });

        const filename = `Aida_Chat_${new Date().toISOString().slice(0, 10)}.pdf`;
        doc.save(filename);
        showToast('Chat history downloaded as PDF!', 'success');
    }

    // =========================================================================
    // 12. UI CONTROLS
    // =========================================================================

    function _registerUiListeners() {
        // Sidebar
        hamburgerMenu.addEventListener('click', _openSidebar);
        closeSidebarBtn.addEventListener('click', _closeSidebar);
        sidebarBackdrop.addEventListener('click', _closeSidebar);

        // Theme
        themeToggleBtn.addEventListener('click', _toggleTheme);

        // Profile
        editNameBtn.addEventListener('click', () => {
            nameModal.classList.add('active');
            userNameInput.focus();
        });
        closeNameBtn.addEventListener('click', () => nameModal.classList.remove('active'));
        saveNameBtn.addEventListener('click', () => {
            const name = userNameInput.value.trim();
            if (!name) { showToast('Please enter a name.', 'warning'); return; }
            localStorage.setItem(CONFIG.LS_USERNAME, name);
            _applyUsername(name);
            nameModal.classList.remove('active');
            showToast(`Name updated to "${name}"!`, 'success');
        });
        userNameInput.addEventListener('keydown', e => {
            if (e.key === 'Enter') saveNameBtn.click();
        });

        // About
        aboutBtn.addEventListener('click', () => aboutModal.classList.add('active'));
        closeAboutBtn.addEventListener('click', () => aboutModal.classList.remove('active'));

        // Dashboard
        openDashboardBtn.addEventListener('click', () => {
            dashboardModal.classList.add('active');
            loadDashboardData(false);
        });
        closeDashboardBtn.addEventListener('click', () => dashboardModal.classList.remove('active'));
        refreshDashboardBtn.addEventListener('click', () => loadDashboardData(true));

        // Close modals on backdrop click
        document.querySelectorAll('.modal-overlay').forEach(overlay => {
            overlay.addEventListener('click', e => {
                if (e.target === overlay) overlay.classList.remove('active');
            });
        });

        // Chat send
        sendMsgBtn.addEventListener('click', sendMessage);

        // FAQ Search
        faqSearchInput.addEventListener('input', e => {
            state.searchQuery = e.target.value.trim();
            clearSearchBtn.classList.toggle('hidden', !state.searchQuery);
            debounce(fetchSidebarFAQs, CONFIG.SEARCH_DEBOUNCE_MS);
        });
        clearSearchBtn.addEventListener('click', () => {
            faqSearchInput.value = '';
            state.searchQuery   = '';
            clearSearchBtn.classList.add('hidden');
            fetchSidebarFAQs();
        });

        // Category filters
        categoryButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                categoryButtons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                state.selectedCategory = btn.dataset.category;
                fetchSidebarFAQs();
                if (window.innerWidth <= 768) _closeSidebar();
            });
        });

        // Welcome suggestion chips
        document.querySelectorAll('.suggestion-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                chatInputField.value = chip.textContent.trim();
                sendMessage();
            });
        });

        // TTS global toggle
        ttsToggleGlobal.addEventListener('click', () => {
            state.ttsEnabled = !state.ttsEnabled;
            ttsToggleGlobal.classList.toggle('active', state.ttsEnabled);
            ttsToggleGlobal.setAttribute('aria-pressed', String(state.ttsEnabled));
            ttsToggleGlobal.innerHTML = state.ttsEnabled
                ? '<i class="fa-solid fa-volume-high" aria-hidden="true"></i>'
                : '<i class="fa-solid fa-volume-xmark" aria-hidden="true"></i>';
            ttsToggleGlobal.title = state.ttsEnabled
                ? 'Mute bot voice'
                : 'Unmute bot voice';
            if (!state.ttsEnabled) stopSpeaking();
        });

        // Clear chat
        clearChatBtn.addEventListener('click', _clearChat);

        // PDF export
        exportPdfBtn.addEventListener('click', _downloadChatPDF);

        // CSV export with loading feedback
        exportCsvBtn.addEventListener('click', () => {
            const icon = exportCsvBtn.querySelector('i');
            if (icon) {
                icon.classList.add('spinning');
                setTimeout(() => icon.classList.remove('spinning'), 1500);
            }
            window.location.href = '/export/csv';
            showToast('CSV download starting…', 'info');
        });
    }

    function _registerKeyboardShortcuts() {
        // Enter to send, Shift/Ctrl+Enter for newline
        chatInputField.addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey) {
                e.preventDefault();
                sendMessage();
            }
            _adjustTextareaHeight();
        });
        chatInputField.addEventListener('input', _adjustTextareaHeight);

        window.addEventListener('keydown', e => {
            if (e.key === 'Escape') _closeAllModals();
            if (e.ctrlKey && e.key.toLowerCase() === 'l') {
                e.preventDefault();
                _clearChat();
            }
        });
    }

    function _closeAllModals() {
        document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active'));
        _closeSidebar();
    }

    function _clearChat() {
        if (!confirm('Clear the entire chat history?')) return;
        stopSpeaking();
        const msgs = messagesContainer.querySelectorAll('.message');
        msgs.forEach((msg, i) => { if (i > 0) msg.remove(); }); // keep welcome
        state.messageCount = 0;
        sessionMsgCount.textContent = '0';
        _scrollToBottom();
        showToast('Chat cleared.', 'info');
    }

    // =========================================================================
    // TOAST NOTIFICATION SYSTEM
    // =========================================================================

    /**
     * Display a transient toast notification.
     * @param {string} message - Text to display.
     * @param {'success'|'error'|'info'|'warning'} type - Visual style.
     */
    function showToast(message, type = 'info') {
        const icons = {
            success: 'fa-circle-check',
            error:   'fa-circle-xmark',
            info:    'fa-circle-info',
            warning: 'fa-triangle-exclamation',
        };
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <i class="fa-solid ${icons[type] || icons.info} toast-icon" aria-hidden="true"></i>
            <span>${escapeHTML(message)}</span>`;

        toastContainer.appendChild(toast);

        setTimeout(() => {
            toast.classList.add('removing');
            toast.addEventListener('animationend', () => toast.remove());
        }, CONFIG.TOAST_DURATION_MS);
    }

    // =========================================================================
    // 13. UTILITIES
    // =========================================================================

    function _setTypingState(isTyping) {
        state.isLoading = isTyping;
        typingIndicator.classList.toggle('hidden', !isTyping);

        if (botStatusDot) {
            botStatusDot.className = `status-indicator ${isTyping ? 'typing' : 'online'}`;
        }
        if (botStatusText) {
            botStatusText.textContent = isTyping ? 'Thinking…' : 'Online | FAQ Bot';
        }
        if (isTyping) _scrollToBottom();
    }

    function _scrollToBottom() {
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    function _formatTime() {
        return new Date().toLocaleTimeString('en-US', {
            hour:   '2-digit',
            minute: '2-digit',
        });
    }

    function _resetTextareaHeight() {
        chatInputField.style.height = '24px';
    }

    function _adjustTextareaHeight() {
        chatInputField.style.height = '24px';
        chatInputField.style.height = `${chatInputField.scrollHeight}px`;
    }

    /**
     * Escape special HTML characters to prevent XSS when inserting user content.
     * @param {string} str
     * @returns {string}
     */
    function escapeHTML(str) {
        if (!str) return '';
        return str.replace(/[&<>'"]/g, tag =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
        );
    }

    /**
     * Format an answer string — renders backtick code spans.
     * Extends cleanly: add more patterns here without touching rendering logic.
     * @param {string} text
     * @returns {string} HTML-safe string with inline code highlighted.
     */
    function _formatAnswerText(text) {
        let out = escapeHTML(text);
        // Backtick code: `code`
        out = out.replace(/`([^`]+)`/g, '<code class="code-highlight">$1</code>');
        // Convert consecutive newlines to paragraph breaks
        out = out.replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>');
        return `<p>${out}</p>`;
    }

    // Simple debounce — single shared timer for search input
    let _debounceTimer;
    function debounce(fn, ms) {
        clearTimeout(_debounceTimer);
        _debounceTimer = setTimeout(fn, ms);
    }

    // Expose showToast globally so inline HTML onclick can call it (optional safety net)
    window._showFaqToast = showToast;

});
