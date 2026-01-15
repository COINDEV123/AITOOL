/**
 * S.R.S. Redux - Core Logic
 */

// --- Constants ---
const GITHUB_TOKEN = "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";
const AI_ENDPOINT = "https://models.github.ai/inference/chat/completions";
const MODEL_NAME = "gpt-4o";

// --- State Management ---
const state = {
    text: "",
    words: [],
    index: 0,
    isPlaying: false,
    wpm: 300,
    timer: null,
    theme: 'dark',
    quizStatus: 'idle', // 'idle', 'loading', 'ready', 'error'
    currentQuizData: []
};

// --- DOM References ---
const ui = {
    // Views
    inputView: document.getElementById('input-view'),
    readerView: document.getElementById('reader-view'),

    // Inputs
    textArea: document.getElementById('text-input'),

    // Display
    wordLeft: document.getElementById('word-left'),
    wordCenter: document.getElementById('word-center'),
    wordRight: document.getElementById('word-right'),

    // Controls
    btnInput: document.getElementById('btn-input'),
    btnReset: document.getElementById('btn-reset'),
    btnToggle: document.getElementById('btn-toggle'),
    btnTheme: document.getElementById('btn-theme'),

    // Speed
    slider: document.getElementById('wpm-slider'),
    wpmVal: document.getElementById('wpm-val'),

    // AI Modal
    modal: document.getElementById('ai-modal'),
    aiStatus: document.getElementById('ai-status'),
    aiContent: document.getElementById('ai-content'),
    aiActions: document.getElementById('ai-actions'),
    btnNo: document.getElementById('btn-quiz-close'),
    btnDebugToggle: document.getElementById('btn-debug-toggle'),
};

// Defensive: Re-init if null (in case of async loading issues)
function reinitUI() {
    ui.debugConsole = document.getElementById('debug-console');
    ui.debugContent = document.getElementById('debug-content');
}
window.addEventListener('load', reinitUI);

// --- Core Logic ---

function parseWords(text) {
    return text.trim().split(/\s+/).filter(w => w.length > 0);
}

function calculateORP(word) {
    const len = word.length;
    if (len === 1) return 0;
    if (len >= 2 && len <= 5) return 1;
    if (len >= 6 && len <= 9) return 2;
    if (len >= 10 && len <= 13) return 3;
    return 4;
}

function renderFrame() {
    // Check bounds
    if (state.index >= state.words.length) {
        stop();
        handleReadingEnd();
        return;
    }

    const rawWord = state.words[state.index];

    // Find ORP
    // Simple heuristic: core word is alphanumeric (including Polish)
    const match = rawWord.match(/^(\W*)([\p{L}0-9]+)(\W*)$/u);

    let left = '', center = '', right = '';

    if (match) {
        const pre = match[1];
        const core = match[2];
        const suf = match[3];

        const coreIdx = calculateORP(core);
        const splitIdx = pre.length + coreIdx;

        left = rawWord.substring(0, splitIdx);
        center = rawWord.charAt(splitIdx);
        right = rawWord.substring(splitIdx + 1);
    } else {
        // Fallback
        const idx = calculateORP(rawWord);
        left = rawWord.substring(0, idx);
        center = rawWord.charAt(idx);
        right = rawWord.substring(idx + 1);
    }

    ui.wordLeft.textContent = left;
    ui.wordCenter.textContent = center;
    ui.wordRight.textContent = right;
}

function calculateDelay(word) {
    if (!word) return 200; // Fallback default
    const base = 60000 / (state.wpm || 300);
    // Sanity bounds for delay
    let delay = base;
    if (word.endsWith('.')) delay = base * 3.0;
    else if (word.endsWith(',')) delay = base * 1.5;

    // Prevent 0 or NaN causing recursion flood
    if (isNaN(delay) || delay < 10) return 10;
    return delay;
}

function tick() {
    if (!state.isPlaying) return;

    try {
        renderFrame();

        // Check again in case renderFrame stopped us
        if (!state.isPlaying) return;

        const word = state.words[state.index];
        const delay = calculateDelay(word);

        state.index++; // Advance for next tick

        // Recursion
        state.timer = setTimeout(tick, delay);
    } catch (e) {
        console.error("Critical error in tick loop:", e);
        stop();
        alert("An error occurred during reading. Reading stopped.");
    }
}

// --- Actions ---

function play() {
    if (state.isPlaying) return; // Prevent double-play

    // Check if text has changed
    const currentText = ui.textArea.value;
    if (currentText !== state.text && currentText.trim().length > 0) {
        state.text = currentText;
        state.words = parseWords(state.text);
        state.index = 0;
    }

    // If empty text (and didn't catch above), try to read from input
    if (state.words.length === 0) {
        if (!currentText.trim()) {
            alert("Please enter text first.");
            return;
        }
        state.text = currentText;
        state.words = parseWords(currentText);
        state.index = 0;
    }

    // Switch to Reader View
    ui.inputView.classList.add('hidden');
    ui.readerView.classList.add('flex');
    ui.readerView.classList.remove('hidden');

    state.isPlaying = true;
    updateUI();
    tick(); // Start Loop

    // Prefetch quiz in background
    fetchAI(true);
}

function stop() {
    state.isPlaying = false;
    if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
    }
    updateUI();
}

// --- File Input Handling ---
const fileInput = document.getElementById('file-input');
const fileStatus = document.getElementById('file-status');

if (fileInput) {
    fileInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        fileStatus.textContent = `Reading ${file.name}...`;

        try {
            let text = "";

            if (file.type === "application/pdf") {
                const arrayBuffer = await file.arrayBuffer();
                const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

                for (let i = 1; i <= pdf.numPages; i++) {
                    const page = await pdf.getPage(i);
                    const content = await page.getTextContent();
                    const strings = content.items.map(item => item.str);
                    text += strings.join(" ") + "\n";
                }

            } else if (file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
                const arrayBuffer = await file.arrayBuffer();
                const result = await mammoth.extractRawText({ arrayBuffer: arrayBuffer });
                text = result.value;
                if (result.messages.length > 0) {
                    console.log("Mammoth messages:", result.messages);
                }

            } else {
                // Assume text
                text = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = (e) => resolve(e.target.result);
                    reader.onerror = (e) => reject(e);
                    reader.readAsText(file);
                });
            }

            ui.textArea.value = text.trim();
            fileStatus.textContent = `Loaded ${file.name}!`;

            // Auto-init
            state.text = ui.textArea.value;
            state.words = parseWords(state.text);
            state.index = 0;

        } catch (err) {
            console.error(err);
            fileStatus.textContent = "Error reading file!";
            alert("Failed to read file. See console.");
        }
    });
}

function reset() {
    stop();
    state.index = 0;
    state.text = "";
    state.words = [];
    ui.textArea.value = ""; // Clear text input
    ui.wordCenter.textContent = "Ready";
    ui.wordLeft.textContent = "";
    ui.wordRight.textContent = "";
    if (fileStatus) fileStatus.textContent = "";
    if (fileInput) fileInput.value = ""; // Clear file choice
}

function edit() {
    stop();
    ui.readerView.classList.remove('flex');
    ui.readerView.classList.add('hidden');
    ui.inputView.classList.remove('hidden');
    state.quizStatus = 'idle'; // Reset quiz when editing!
}

function updateUI() {
    ui.btnToggle.textContent = state.isPlaying ? "PAUSE" : "PLAY";
    if (ui.wpmVal) ui.wpmVal.value = state.wpm;
    if (ui.slider) ui.slider.value = state.wpm;
}

function toggleTheme() {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    document.body.setAttribute('data-theme', state.theme);
}

function debugLog(type, msg) {
    if (!ui.debugContent) return;
    const entry = document.createElement('div');
    const time = new Date().toLocaleTimeString();

    // Determine message type
    if (type === "SEND") {
        entry.className = 'chat-message sent';
        entry.innerHTML = `<span class="chat-label">To AI [${time}]</span> ${msg}`;
    } else if (type === "RECV") {
        entry.className = 'chat-message received';
        entry.innerHTML = `<span class="chat-label">From AI [${time}]</span> ${msg}`;
    } else if (type === "ERR") {
        entry.className = 'chat-message error';
        entry.innerHTML = `<span class="chat-label">Error [${time}]</span> ${msg}`;
    } else {
        // WAIT or other info
        entry.className = 'chat-message received';
        entry.innerHTML = `<span class="chat-label">System [${time}]</span> ${msg}`;
    }

    ui.debugContent.appendChild(entry); // Append to bottom for chat flow
    ui.debugConsole.scrollTop = ui.debugConsole.scrollHeight; // Auto-scroll
    console.log(`[API Debug] ${type}:`, msg);
}

// --- AI / Fetch ---

let quizData = [];
let quizIndex = 0;
let quizScore = 0;

// Smart local fallback - extracts facts from text to create questions
function fallbackQuizGenerator(fullText, count = 5) {
    const sentences = fullText.match(/[^.!?]+[.!?]+/g) || [];
    if (sentences.length < 2) {
        return [{
            question: "Text too short for flashcards.",
            answer: "Please use longer text."
        }];
    }

    const flashcards = [];
    const usedIdx = new Set();

    // Patterns to find interesting facts - cleaner questions
    const patterns = [
        // Country/Person + action verb
        {
            regex: /(Germany|Poland|Japan|France|Britain|Russia|China|America|United States|Italy)\s+(invaded|attacked|surrendered|joined|won|lost|started|ended|declared)/i,
            questionFn: (s, m) => ({ q: `What did ${m[1]} do?`, a: s.trim() })
        },
        // "The X did Y" pattern
        {
            regex: /The\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+(joined|started|ended|attacked|invaded|built|created)/i,
            questionFn: (s, m) => ({ q: `What did the ${m[1]} do?`, a: s.trim() })
        },
        // Number + million/billion people
        {
            regex: /(\d+(?:,\d+)?\s*million|\d+(?:,\d+)?\s*billion)\s*(people|soldiers|victims)/i,
            questionFn: (s, m) => ({ q: `How many ${m[2]}?`, a: `${m[1]} ${m[2]}` })
        },
        // "in YEAR" when pattern
        {
            regex: /in\s+(\d{4})/i,
            questionFn: (s, m) => ({ q: `When?`, a: m[1] })
        },
        // War lasted/ended
        {
            regex: /(war|conflict|battle)\s+(lasted|ended|started|began)/i,
            questionFn: (s, m) => ({ q: `When did the ${m[1]} ${m[2]}?`, a: s.trim() })
        },
    ];

    for (let i = 0; i < sentences.length && flashcards.length < count; i++) {
        if (usedIdx.has(i)) continue;

        const sentence = sentences[i].trim();
        if (sentence.length < 15) continue;

        for (const pattern of patterns) {
            const match = sentence.match(pattern.regex);
            if (match && !usedIdx.has(i)) {
                const qa = pattern.questionFn(sentence, match);
                if (qa.a && qa.a.length > 0) {
                    flashcards.push({ question: qa.q, answer: qa.a });
                    usedIdx.add(i);
                    break;
                }
            }
        }
    }

    // Fill remaining with simple fact cards
    for (let i = 0; i < sentences.length && flashcards.length < count; i++) {
        if (usedIdx.has(i)) continue;
        const sentence = sentences[i].trim();
        if (sentence.length < 20) continue;

        flashcards.push({
            question: `What happened?`,
            answer: sentence
        });
        usedIdx.add(i);
    }

    return flashcards.length > 0 ? flashcards : [{
        question: "Could not generate flashcards.",
        answer: "Please try with different text."
    }];
}

const MOCK_QUIZ = []; // Unused/Dynamic now

async function fetchAI(isPrefetch = false) {
    debugLog("WAIT", isPrefetch ? "Prefetching quiz in background..." : "Manual quiz request started...");

    // Reset status if this is a fresh fetch
    state.quizStatus = 'loading';
    state.currentQuizData = [];

    // If not a prefetch, show the modal immediately
    if (!isPrefetch) {
        ui.modal.style.display = 'flex';
        ui.modal.classList.add('visible');
        document.getElementById('ai-title').textContent = "Generating Quiz";
        document.getElementById('ai-body').innerHTML = `
            <div style="padding: 2rem;">
                <div class="spinner" style="border: 4px solid rgba(0,0,0,0.1); border-left-color: var(--accent-color); border-radius: 50%; width: 40px; height: 40px; animation: spin 1s linear infinite; margin: 0 auto 1rem;"></div>
                <p>Analyzing text and creating questions...</p>
            </div>
        `;
        ui.aiActions.classList.add('hidden');
    }

    if (state.words.length === 0) {
        state.quizStatus = 'error';
        if (!isPrefetch) alert("Please enter text first.");
        return;
    }

    // Get requested count
    const countInput = document.getElementById('quiz-count');
    const count = countInput ? parseInt(countInput.value) : 3;

    // Grab text sample (reduced size for safety)
    const textSample = state.words.join(' ').substring(0, 2000);

    const payload = {
        messages: [
            {
                role: "system",
                content: `You are a helper that generates flashcards.
Create ${count} flashcards from the user text.
Return ONLY raw JSON array. No markdown, no code blocks.

Format:
[
  { "question": "Question?", "answer": "Answer" }
]`
            },
            { role: "user", content: textSample }
        ],
        model: MODEL_NAME,
        temperature: 1,
        max_tokens: 4096,
        top_p: 1
    };

    debugLog("SEND", JSON.stringify(payload));

    try {
        const res = await fetch(AI_ENDPOINT, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${GITHUB_TOKEN}`
            },
            body: JSON.stringify(payload)
        });

        if (!res.ok) throw new Error("API Error: " + res.status);

        const data = await res.json();
        debugLog("RECV", JSON.stringify(data));
        let content = data.choices[0].message.content;

        content = content.replace(/```json/g, '').replace(/```/g, '').trim();
        const rawData = JSON.parse(content);

        if (!Array.isArray(rawData) || rawData.length === 0) throw new Error("Invalid JSON");

        state.currentQuizData = rawData.map(q => ({
            question: q.question,
            answer: q.answer || "No answer provided"
        }));

        state.quizStatus = 'ready';

        // If we were already waiting at the end of the text (stopped reading), show it now
        if (!isPrefetch || (state.index >= state.words.length && !state.isPlaying)) {
            startQuiz();
        }

    } catch (e) {
        debugLog("ERR", e.message);
        console.warn("Quiz generation failed:", e);
        // Fallback to local generation
        state.currentQuizData = fallbackQuizGenerator(state.text, count);
        state.quizStatus = 'ready';

        if (!isPrefetch || (state.index >= state.words.length && !state.isPlaying)) {
            startQuiz();
        }
    }
}

function handleReadingEnd() {
    if (state.quizStatus === 'ready') {
        startQuiz();
    } else {
        // Show loading state if it's still being fetched
        ui.modal.style.display = 'flex';
        ui.modal.classList.add('visible');
        document.getElementById('ai-title').textContent = "Almost Ready";
        document.getElementById('ai-body').innerHTML = `
            <div style="padding: 2rem;">
                <div class="spinner" style="border: 4px solid rgba(0,0,0,0.1); border-left-color: var(--accent-color); border-radius: 50%; width: 40px; height: 40px; animation: spin 1s linear infinite; margin: 0 auto 1rem;"></div>
                <p>Finishing quiz generation...</p>
            </div>
        `;
        ui.aiActions.classList.add('hidden');
    }
}

function startQuiz() {
    quizIndex = 0;
    quizScore = 0;
    quizData = state.currentQuizData; // Sync with state variable used by renderQuestion

    ui.modal.style.display = 'flex';
    ui.modal.classList.add('visible');
    ui.aiActions.classList.add('hidden');
    renderQuestion();
}

function renderQuestion() {
    if (quizIndex >= quizData.length) {
        showQuizResults();
        return;
    }

    const q = quizData[quizIndex];
    const container = document.getElementById('ai-body');
    const title = document.getElementById('ai-title');

    title.textContent = `Card ${quizIndex + 1} of ${quizData.length}`;

    container.innerHTML = `
        <div class="flashcard">
            <div class="flashcard-question">${q.question}</div>
            <div class="flashcard-answer hidden" id="flashcard-answer">
                <div class="answer-label">Answer:</div>
                <div class="answer-text">${q.answer}</div>
            </div>
            <button class="flashcard-reveal-btn" id="reveal-btn" onclick="revealAnswer()">Show Answer</button>
            <div class="flashcard-nav hidden" id="flashcard-nav">
                <button class="flashcard-btn wrong-btn" onclick="markCard(false)">❌ Didn't Know</button>
                <button class="flashcard-btn correct-btn" onclick="markCard(true)">✅ Knew It</button>
            </div>
        </div>
    `;
}

// Reveal answer on flashcard
window.revealAnswer = function () {
    document.getElementById('flashcard-answer').classList.remove('hidden');
    document.getElementById('reveal-btn').classList.add('hidden');
    document.getElementById('flashcard-nav').classList.remove('hidden');
}

// Mark card and go to next
window.markCard = function (knew) {
    if (knew) quizScore++;
    quizIndex++;
    renderQuestion();
}

function showQuizResults() {
    const title = document.getElementById('ai-title');
    const container = document.getElementById('ai-body');
    const actions = document.getElementById('ai-actions');

    title.textContent = "Review Complete";
    const percent = Math.round((quizScore / quizData.length) * 100);

    container.innerHTML = `
        <div class="results-card">
            <div class="results-score">${percent}%</div>
            <p class="results-text">You knew ${quizScore} out of ${quizData.length} cards.</p>
        </div>
    `;

    // Show close button
    actions.classList.remove('hidden');
}

function closeModal() {
    ui.modal.classList.remove('visible');
    setTimeout(() => {
        ui.modal.style.display = 'none';
        quizData = [];
    }, 300);
}

// --- REFINED TEXT FEATURE ---
async function refineText() {
    if (!confirm("Refine Text? This will rewrite content.")) return;
    if (!ui.textArea.value.trim()) {
        alert("Enter text first!");
        return;
    }

    const btn = document.getElementById('btn-refine');
    const originalText = btn.textContent;
    btn.textContent = "Refining...";
    btn.disabled = true;

    debugLog("WAIT", "Requesting text refinement...");

    // Limit to prevent huge tokens
    const textSample = ui.textArea.value.substring(0, 4000);

    const payload = {
        messages: [
            {
                role: "system",
                content: `You are a text refinement tool for speed reading (RSVP).
Your goal: Optimize text for word-by-word streaming.
1. Minimize use of dots, commas, and numbers where possible. Clean up the flow.
2. Ensure every sentence ends with a single period (.) to trigger reading pauses.
3. Remove abbreviations with dots (e.g. use 'USA' instead of 'U.S.A.') to avoid false pauses.
4. Return ONLY the clean text.`
            },
            { role: "user", content: textSample }
        ],
        model: MODEL_NAME,
        temperature: 0.7,
        max_tokens: 4096,
        top_p: 1
    };

    try {
        const res = await fetch(AI_ENDPOINT, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${GITHUB_TOKEN}`
            },
            body: JSON.stringify(payload)
        });

        if (!res.ok) throw new Error("API Error: " + res.status);
        const data = await res.json();
        debugLog("RECV", "Refinement complete.");

        let newText = data.choices[0].message.content.trim();
        // Remove markdown code blocks if any
        newText = newText.replace(/^```\w*\n?/, '').replace(/```$/, '');

        ui.textArea.value = newText;

        // Auto-update
        state.text = newText;
        state.words = parseWords(newText);
        state.index = 0;

    } catch (err) {
        console.error(err);
        debugLog("ERR", err.message);
        alert("Refinement failed. Check console.");
    } finally {
        btn.textContent = originalText;
        btn.disabled = false;
    }
}

// --- Event Listeners ---

const btnDebugClose = document.getElementById('btn-debug-close');
if (btnDebugClose) btnDebugClose.addEventListener('click', () => {
    ui.debugConsole.classList.add('hidden');
});

const btnRefine = document.getElementById('btn-refine');
if (btnRefine) btnRefine.addEventListener('click', refineText);

// Controls
if (ui.btnToggle) ui.btnToggle.addEventListener('click', () => state.isPlaying ? stop() : play());
if (ui.btnInput) ui.btnInput.addEventListener('click', edit);
if (ui.btnReset) ui.btnReset.addEventListener('click', reset);
if (ui.btnTheme) ui.btnTheme.addEventListener('click', toggleTheme);
if (ui.btnDebugToggle) ui.btnDebugToggle.addEventListener('click', () => {
    ui.debugConsole.classList.toggle('hidden');
});

// Speed
if (ui.slider) {
    ui.slider.addEventListener('input', (e) => {
        state.wpm = parseInt(e.target.value);
        updateUI();
    });
}

// Custom WPM
if (ui.display) {
    ui.display.addEventListener('click', () => {
        const input = prompt("Enter precise WPM (e.g. 450):", state.wpm);
        if (!input) return;

        const val = parseInt(input);
        if (!isNaN(val) && val > 0 && val <= 2000) {
            state.wpm = val;

            if (ui.slider) {
                if (val > parseInt(ui.slider.max)) ui.slider.max = val;
                ui.slider.value = val;
            }
            updateUI();

            if (state.isPlaying) {
                stop(); // Restart timer
                play();
            }
        }
    });
}

// AI
if (ui.btnNo) ui.btnNo.addEventListener('click', closeModal);

// Init
updateUI();
reinitUI();
debugLog("INFO", "=== API TERMINAL v2.1 READY ===");
debugLog("INFO", "If you see this, the terminal is working.");

// --- PDF Logic ---
const inputPDF = document.getElementById('pdf-upload');
const uploadStatus = document.getElementById('upload-status');

if (inputPDF) {
    inputPDF.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        if (file.type !== 'application/pdf') {
            alert('Please select a valid PDF file.');
            return;
        }

        try {
            uploadStatus.textContent = "Reading PDF...";
            const arrayBuffer = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

            let fullText = "";
            const totalPages = pdf.numPages;

            for (let i = 1; i <= totalPages; i++) {
                uploadStatus.textContent = `Reading page ${i} of ${totalPages}...`;
                const page = await pdf.getPage(i);
                const textContent = await page.getTextContent();
                const pageText = textContent.items.map(item => item.str).join(' ');
                fullText += pageText + "\n\n";
            }

            ui.textArea.value = fullText.trim();
            uploadStatus.textContent = "PDF Loaded!";

            // Auto-trigger parsing
            state.text = ui.textArea.value;
            state.words = parseWords(state.text);
            state.index = 0;

            setTimeout(() => {
                uploadStatus.textContent = "";
            }, 3000);

        } catch (err) {
            console.error(err);
            uploadStatus.textContent = "Error reading PDF";
            alert("Failed to parse PDF. See console for details.");
        }
    });
}

// Theme Toggle (Global)
window.toggleTheme = function () {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    document.body.dataset.theme = state.theme;
};

// WPM Input Listener
const wpmVal = document.getElementById('wpm-val');
if (wpmVal) {
    wpmVal.addEventListener('change', (e) => {
        let val = parseInt(e.target.value);
        if (isNaN(val) || val < 10) val = 10;
        state.wpm = val;

        const slider = document.getElementById('wpm-slider');
        if (slider) {
            if (val > parseInt(slider.max)) slider.max = val;
            slider.value = val;
        }

        if (state.isPlaying) {
            stop();
            play();
        }
    });

    const slider = document.getElementById('wpm-slider');
    if (slider) {
        slider.addEventListener('input', (e) => {
            state.wpm = parseInt(e.target.value);
            wpmVal.value = state.wpm;
        });
    }
}
