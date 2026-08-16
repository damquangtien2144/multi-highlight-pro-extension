// State mặc định
const DEFAULT_LABELS = [
    { id: 'keyword1', title: "Từ khóa 1" },
    { id: 'keyword2', title: "Từ khóa 2" },
    { id: 'keyword3', title: "Từ khóa 3" }
];

const DEFAULT_HIGHLIGHT_SETTINGS = {
    style: 'background',
    opacity: 100
};

let labels = JSON.parse(JSON.stringify(DEFAULT_LABELS));
let highlightSettings = { ...DEFAULT_HIGHLIGHT_SETTINGS };
let subjects = [];
let isIframeMode = window.location.search.includes('mode=iframe');
let isPinned = false;
let currentLang = 'vi';
let translations = {};
let currentStreak = 1;
let lastActiveDate = null;
let notifications = []; // Lịch sử thông báo

// Lưu trữ match count cho mỗi subject (key: subjectId)
const matchCounts = {};

// DOM Elements
const mainView = document.getElementById('mainView');
const settingsView = document.getElementById('settingsView');
const btnSettings = document.getElementById('btnSettings');
const btnCloseSettings = document.getElementById('btnCloseSettings');
const btnSaveSettings = document.getElementById('btnSaveSettings');
const btnResetSettings = document.getElementById('btnResetSettings');

const subjectList = document.getElementById('subjectList');
const btnAdd = document.getElementById('btnAdd');
const btnClearAll = document.getElementById('btnClearAll');
const btnShowGuide = document.getElementById('btnShowGuide');
const btnImportCsv = document.getElementById('btnImportCsv');
const csvFileInput = document.getElementById('csvFileInput');

// UI Elements cho Thông báo
const btnNotifications = document.getElementById('btnNotifications');
const notifPanel = document.getElementById('notifPanel');
const notifBadge = document.getElementById('notifBadge');
const notifList = document.getElementById('notifList');
const btnClearNotifs = document.getElementById('btnClearNotifs');

const btnDownloadTemplate = document.getElementById('btnDownloadTemplate');
const btnScanAll = document.getElementById('btnScanAll');

// Khởi tạo
document.addEventListener('DOMContentLoaded', async () => {
    await loadData();
    if (isIframeMode) {
        updatePinButton();
        window.parent.postMessage({ action: 'PIN_STATE', isPinned }, '*');
    }
    await loadTranslations();
    updateStreak();
    renderLabels();
    renderSubjects();
    initHighlightSettingsUI();
    initExtraFeatures();
    initNotifications();
    checkOnboarding();
});

// Load dữ liệu từ storage
async function loadData() {
    const result = await chrome.storage.local.get(['subjects', 'labels', 'isPinned', 'highlightSettings', 'onboardingDone', 'lang', 'currentStreak', 'lastActiveDate', 'notifications']);
    
    if (result.lang) currentLang = result.lang;
    if (result.currentStreak) currentStreak = result.currentStreak;
    if (result.lastActiveDate) lastActiveDate = result.lastActiveDate;
    if (result.notifications) notifications = result.notifications;
    if (result.labels) {
        if (Array.isArray(result.labels)) {
            labels = result.labels;
        } else {
            labels = [
                { id: 'keyword1', title: result.labels.keyword1 || "Từ khóa 1" },
                { id: 'keyword2', title: result.labels.keyword2 || "Từ khóa 2" },
                { id: 'keyword3', title: result.labels.keyword3 || "Từ khóa 3" }
            ];
        }
    }

    if (result.subjects) {
        subjects = result.subjects.map(s => {
            if (s.fields) return s;
            return {
                id: s.id,
                color: s.color,
                isActive: s.isActive,
                isBlinking: s.isBlinking,
                tag: s.tag || '',
                fields: {
                    keyword1: s.keyword1 || '',
                    keyword2: s.keyword2 || '',
                    keyword3: s.keyword3 || ''
                }
            };
        });
    } else {
        subjects = [{ id: crypto.randomUUID(), color: '#ffff00', isActive: true, tag: '', fields: {} }];
    }
    
    if (result.isPinned) isPinned = result.isPinned;
    if (result.highlightSettings) highlightSettings = result.highlightSettings;
}

// Lưu dữ liệu vào storage
function saveData() {
    chrome.storage.local.set({ subjects, labels, highlightSettings, lang: currentLang, currentStreak, lastActiveDate });
}

function getTabAccessError(tab) {
    if (!tab || typeof tab.id !== 'number') {
        return 'Không tìm thấy tab đang hoạt động.';
    }

    try {
        const protocol = new URL(tab.url || '').protocol;
        if (!['http:', 'https:', 'file:'].includes(protocol)) {
            return 'Chrome không cho phép extension truy cập trang hệ thống này. Hãy mở một trang web http/https rồi thử lại.';
        }
    } catch (error) {
        return 'Không xác định được trang đang mở.';
    }

    return null;
}

function isMissingContentScriptError(error) {
    return /Receiving end does not exist|Could not establish connection/i.test(error?.message || '');
}

async function sendMessageToTab(tab, message) {
    const accessError = getTabAccessError(tab);
    if (accessError) throw new Error(accessError);

    try {
        return await chrome.tabs.sendMessage(tab.id, message);
    } catch (error) {
        if (!isMissingContentScriptError(error)) throw error;

        // Tab đã mở trước khi extension được nạp nên chưa có content script.
        await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['scripts/content.js']
        });
        return chrome.tabs.sendMessage(tab.id, message);
    }
}

function showTabActionError(error) {
    console.error(error);
    const message = error?.message || t('scan_error_alert');
    showDeepSearchToast(message);
}

// Cập nhật placeholder dựa trên labels
function renderLabels() {
    const container = document.getElementById('customLabelsContainer');
    if (container) {
        container.innerHTML = '';
        labels.forEach((label, index) => {
            const div = document.createElement('div');
            div.className = 'form-group';
            div.style.marginBottom = '10px';
            const escapedTitle = String(label.title).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            div.innerHTML = `
                <input type="text" class="label-title-input" data-index="${index}" value="${escapedTitle}" placeholder="Tên trường tìm kiếm" style="flex: 1; margin-right: 8px;">
                ${labels.length > 1 ? `<button class="btn btn-icon btn-delete-label" data-index="${index}" title="Xóa trường này" style="color: var(--danger-color); border-color: rgba(244, 63, 94, 0.3);">❌</button>` : ''}
            `;
            container.appendChild(div);
        });
    }

    // Tính toán lại biến grid-columns CSS
    document.documentElement.style.setProperty('--grid-columns', `repeat(${labels.length}, minmax(50px, 1fr)) 40px`);
    
    // Cập nhật Header màn hình chính
    const headerContainer = document.getElementById('inputsGridHeader');
    if (headerContainer) {
        headerContainer.innerHTML = '';
        labels.forEach(label => {
            const div = document.createElement('div');
            div.textContent = label.title;
            headerContainer.appendChild(div);
        });
        const colorDiv = document.createElement('div');
        colorDiv.textContent = 'Màu';
        headerContainer.appendChild(colorDiv);
    }
}

// ======= Feature #6: Cập nhật match counter cho 1 row =======
function updateMatchCounter(subjectId, current, total, hiddenCount = 0, isCurrentHidden = null) {
    matchCounts[subjectId] = { current, total, hiddenCount, isCurrentHidden };
    const rows = subjectList.querySelectorAll('.subject-row');
    rows.forEach((row, idx) => {
        if (subjects[idx] && String(subjects[idx].id) === String(subjectId)) {
            const counter = row.querySelector('.match-counter');
            if (counter) {
                if (total > 0) {
                    let prefix = '';
                    if (isCurrentHidden === true) {
                        prefix = '🔍 ';
                        counter.classList.add('current-hidden');
                        counter.classList.remove('current-visible');
                    } else if (isCurrentHidden === false && hiddenCount > 0) {
                        prefix = '✅ ';
                        counter.classList.add('current-visible');
                        counter.classList.remove('current-hidden');
                    } else {
                        counter.classList.remove('current-hidden', 'current-visible');
                    }
                    
                    let text = `${prefix}${current + 1}/${total}`;
                    if (hiddenCount > 0) {
                        text += ` (${hiddenCount} ẩn)`;
                        counter.classList.add('has-hidden');
                    } else {
                        counter.classList.remove('has-hidden');
                    }
                    counter.textContent = text;
                    counter.style.display = 'inline-flex';
                    counter.classList.remove('no-results');
                } else {
                    counter.textContent = '0';
                    counter.style.display = 'inline-flex';
                    counter.classList.add('no-results');
                    counter.classList.remove('has-hidden', 'current-hidden', 'current-visible');
                }
            }
        }
    });
}

// ======= Feature #8: Drag & Drop Logic =======
let dragSrcIndex = null;

function initDragAndDrop(row, index) {
    const handle = row.querySelector('.drag-handle');
    
    // Chỉ cho phép drag khi bắt đầu từ handle
    handle.addEventListener('mousedown', () => {
        row.setAttribute('draggable', 'true');
    });
    
    row.addEventListener('dragstart', (e) => {
        dragSrcIndex = index;
        row.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', index.toString());
    });

    row.addEventListener('dragend', () => {
        row.classList.remove('dragging');
        row.setAttribute('draggable', 'false');
        // Xóa tất cả drag-over state
        subjectList.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
    });

    row.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        // Chỉ highlight nếu khác row đang drag
        if (dragSrcIndex !== index) {
            row.classList.add('drag-over');
        }
    });

    row.addEventListener('dragleave', () => {
        row.classList.remove('drag-over');
    });

    row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('drag-over');
        
        const fromIndex = dragSrcIndex;
        const toIndex = index;
        
        if (fromIndex !== null && fromIndex !== toIndex) {
            // Swap trong mảng subjects
            const [moved] = subjects.splice(fromIndex, 1);
            subjects.splice(toIndex, 0, moved);
            saveData();
            renderSubjects();
        }
        dragSrcIndex = null;
    });
}

// Render danh sách môn học
function renderSubjects() {
    subjectList.innerHTML = '';
    const template = document.getElementById('subjectRowTemplate');

    subjects.forEach((subject, index) => {
        const clone = template.content.cloneNode(true);
        const row = clone.querySelector('.subject-row');
        row.setAttribute('draggable', 'false'); // Mặc định không drag
        
        const inputsGrid = row.querySelector('.inputs-grid');
        inputsGrid.innerHTML = ''; // Xóa hết
        
        // Render dynamic inputs
        labels.forEach(label => {
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'dynamic-input';
            input.dataset.fieldId = label.id;
            input.placeholder = label.title;
            input.value = subject.fields[label.id] || '';
            input.style.width = '100%';
            input.style.padding = '9px 12px';
            input.style.backgroundColor = 'var(--bg-sunken)';
            input.style.border = '1.5px solid var(--border-subtle)';
            input.style.borderRadius = 'var(--radius-sm)';
            input.style.fontSize = '13px';
            input.style.fontFamily = "'Inter', sans-serif";
            input.style.color = 'var(--text-primary)';
            input.style.outline = 'none';
            
            input.addEventListener('focus', () => {
                input.style.borderColor = 'var(--primary-color)';
                input.style.backgroundColor = '#ffffff';
                input.style.boxShadow = '0 0 0 3.5px rgba(99, 102, 241, 0.1)';
            });
            input.addEventListener('blur', () => {
                input.style.borderColor = 'var(--border-subtle)';
                input.style.backgroundColor = 'var(--bg-sunken)';
                input.style.boxShadow = 'none';
            });
            
            input.addEventListener('input', (e) => {
                subject.fields[label.id] = e.target.value;
                saveData();
                if (e.target.value.trim() === '') {
                    performSearch(subject);
                }
            });
            
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    row.querySelector('.btn-search').click();
                }
            });
            
            inputsGrid.appendChild(input);
        });
        
        // Color input
        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.className = 'input-color';
        colorInput.value = subject.color || '#ffff00';
        colorInput.title = 'Màu bôi đen';
        colorInput.addEventListener('input', (e) => {
            subject.color = e.target.value;
            saveData();
            performSearch(subject);
        });
        inputsGrid.appendChild(colorInput);

        // ======= Feature: Toggle Active =======
        const toggleActive = row.querySelector('.toggle-active');
        const isActive = subject.isActive !== false; // Mặc định là true
        toggleActive.checked = isActive;
        if (!isActive) {
            row.classList.add('disabled');
            inputsGrid.querySelectorAll('input').forEach(input => input.disabled = true);
        }

        toggleActive.addEventListener('change', async (e) => {
            subject.isActive = e.target.checked;
            if (subject.isActive) {
                row.classList.remove('disabled');
                inputsGrid.querySelectorAll('input').forEach(input => input.disabled = false);
                performSearch(subject);
            } else {
                row.classList.add('disabled');
                inputsGrid.querySelectorAll('input').forEach(input => input.disabled = true);
                try {
                    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                    if (tab) {
                        await sendMessageToTab(tab, {
                            action: subject.scanMode === 'deep' ? "DEEP_SEARCH" : "HIGHLIGHT",
                            subjectId: subject.id,
                            scanMode: subject.scanMode || 'normal',
                            queries: [],
                            color: subject.color,
                            highlightSettings: highlightSettings
                        });
                    }
                } catch (err) {
                    showTabActionError(err);
                }
                updateMatchCounter(subject.id, 0, 0);
            }
            saveData();
        });

        // Feature #13: Tag Selection
        const tagSelect = row.querySelector('.tag-select');
        if (tagSelect) {
            tagSelect.value = subject.tag || '';
            tagSelect.className = 'tag-select' + (subject.tag ? ` tag-${subject.tag}` : '');
            tagSelect.addEventListener('change', (e) => {
                subject.tag = e.target.value;
                tagSelect.className = 'tag-select' + (subject.tag ? ` tag-${subject.tag}` : '');
                saveData();
            });
        }

        // Feature: Scan Mode Selection
        const modeSelect = row.querySelector('.mode-select');
        if (modeSelect) {
            modeSelect.value = subject.scanMode && subject.scanMode !== 'both' ? subject.scanMode : 'normal';
            modeSelect.className = 'mode-select mode-' + modeSelect.value;
            modeSelect.addEventListener('change', (e) => {
                subject.scanMode = e.target.value;
                modeSelect.className = 'mode-select mode-' + subject.scanMode;
                
                // Reset kết quả khi chuyển chế độ
                if (matchCounts[subject.id]) {
                    delete matchCounts[subject.id];
                    updateMatchCounter(subject.id, 0, 0);
                }
                
                saveData();
            });
        }

        // Feature #3: Duplicate
        const btnDuplicate = row.querySelector('.btn-duplicate');
        if (btnDuplicate) {
            btnDuplicate.addEventListener('click', () => {
                const newSubject = JSON.parse(JSON.stringify(subject));
                newSubject.id = crypto.randomUUID();
                subjects.splice(index + 1, 0, newSubject);
                saveData();
                renderSubjects();
            });
        }

        // Khôi phục match counter nếu có
        const counter = row.querySelector('.match-counter');
        if (matchCounts[subject.id] && matchCounts[subject.id].total > 0) {
            const mc = matchCounts[subject.id];
            counter.textContent = `${mc.current + 1}/${mc.total}`;
            counter.style.display = 'inline-flex';
        }

        // Nút Xóa
        const btnDelete = row.querySelector('.btn-delete');
        btnDelete.addEventListener('click', async () => {
            subjects.splice(index, 1);
            delete matchCounts[subject.id];
            saveData();
            
            // Xóa highlight của subject này trên trang khi bị xóa khỏi danh sách
            try {
                const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
                if (tabs[0]) {
                    await sendMessageToTab(tabs[0], {
                        action: subject.scanMode === 'deep' ? "DEEP_SEARCH" : "HIGHLIGHT",
                        subjectId: subject.id,
                        scanMode: subject.scanMode,
                        queries: [],
                        color: subject.color,
                        highlightSettings: highlightSettings
                    });
                }
            } catch (err) { showTabActionError(err); }
            
            renderSubjects();
        });

        // Nút Tìm kiếm
        const btnSearch = row.querySelector('.btn-search');
        btnSearch.addEventListener('click', () => {
            performSearch(subject);
        });

        // Nút Nhấp nháy (Star)
        const btnStar = row.querySelector('.btn-star');
        if (btnStar) {
            btnStar.textContent = subject.isBlinking ? '⭐' : '☆';
            btnStar.addEventListener('click', async () => {
                subject.isBlinking = !subject.isBlinking;
                btnStar.textContent = subject.isBlinking ? '⭐' : '☆';
                saveData();
                try {
                    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
                    if (tabs[0]) {
                        await sendMessageToTab(tabs[0], {
                            action: "BLINK_HIGHLIGHT",
                            subjectId: subject.id,
                            isBlinking: subject.isBlinking
                        });
                    }
                } catch (err) { showTabActionError(err); }
            });
        }

        // Điều hướng (Next/Prev)
        const btnPrev = row.querySelector('.btn-prev');
        const btnNext = row.querySelector('.btn-next');
        
        btnPrev.addEventListener('click', () => {
            performNavigation(subject.id, 'prev');
        });
        
        btnNext.addEventListener('click', () => {
            performNavigation(subject.id, 'next');
        });

        // Feature #8: Init Drag & Drop
        initDragAndDrop(row, index);

        subjectList.appendChild(clone);
    });

    // Update master toggle state
    const toggleAll = document.getElementById('toggleAll');
    if (toggleAll) {
        const allDisabled = subjects.length > 0 && subjects.every(s => s.isActive === false);
        toggleAll.checked = !allDisabled;
    }
}

// Thêm môn học
const highlightColors = ['#ffff00', '#00ff00', '#00ffff', '#ff00ff', '#ff8800', '#ff0088', '#8800ff'];
btnAdd.addEventListener('click', () => {
    const nextColor = highlightColors[subjects.length % highlightColors.length];
    subjects.push({
        id: crypto.randomUUID(),
        fields: {},
        color: nextColor,
        isActive: true
    });
    saveData();
    renderSubjects();
    
    // Scroll to bottom
    setTimeout(() => {
        subjectList.scrollTop = subjectList.scrollHeight;
    }, 50);
});

// Hiển thị lại hướng dẫn
btnShowGuide?.addEventListener('click', () => {
    startOnboarding();
});

// Xóa tất cả
btnClearAll.addEventListener('click', async () => {
    if (confirm("Bạn chắc chưa? Hành động này sẽ xóa tất cả các môn học trong danh sách.")) {
        subjects = [];
        Object.keys(matchCounts).forEach(k => delete matchCounts[k]);
        saveData();
        
        // Xóa sạch highlight trên trang
        try {
            const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tabs[0]) {
                await sendMessageToTab(tabs[0], { action: "HIGHLIGHT_ALL", subjects: [], highlightSettings: highlightSettings });
            }
        } catch(err) { showTabActionError(err); }

        renderSubjects();
    }
});

// Master Toggle All logic
const toggleAll = document.getElementById('toggleAll');
if (toggleAll) {
    toggleAll.addEventListener('change', async (e) => {
        const isChecked = e.target.checked;
        subjects.forEach(subject => {
            subject.isActive = isChecked;
        });
        saveData();
        renderSubjects();
        
        if (isChecked) {
            performScanAll(); // Tự động quét lại
        } else {
            // Xóa tất cả highlight
            try {
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                if (tab) {
                    await sendMessageToTab(tab, { action: "HIGHLIGHT_ALL", subjects: [], highlightSettings: highlightSettings });
                }
            } catch (err) {
                showTabActionError(err);
            }
            Object.keys(matchCounts).forEach(id => updateMatchCounter(id, 0, 0));
        }
    });
}

// Chuyển đổi view Cài đặt
btnSettings.addEventListener('click', () => {
    mainView.classList.remove('active');
    settingsView.classList.add('active');
});

btnCloseSettings.addEventListener('click', () => {
    settingsView.classList.remove('active');
    mainView.classList.add('active');
});

// Lưu cài đặt
btnSaveSettings.addEventListener('click', () => {
    const inputs = document.querySelectorAll('.label-title-input');
    const newLabels = [];
    inputs.forEach((input, idx) => {
        const oldLabel = labels[idx];
        newLabels.push({
            id: oldLabel ? oldLabel.id : 'custom_' + Date.now() + '_' + idx,
            title: input.value.trim() || 'Trường mới'
        });
    });
    labels = newLabels;
    
    // Feature #14: Lưu highlight settings
    highlightSettings.style = document.getElementById('highlightStyle').value;
    highlightSettings.opacity = parseInt(document.getElementById('highlightOpacity').value);
    
    saveData();
    renderLabels();
    renderSubjects();
    alert("Đã lưu cài đặt!");
    btnCloseSettings.click();
});

// Khôi phục cài đặt gốc
btnResetSettings.addEventListener('click', () => {
    if (confirm("Bạn chắc chưa? Các nhãn và cài đặt highlight sẽ được khôi phục về mặc định.")) {
        labels = JSON.parse(JSON.stringify(DEFAULT_LABELS));
        highlightSettings = { ...DEFAULT_HIGHLIGHT_SETTINGS };
        renderLabels();
        initHighlightSettingsUI();
        renderSubjects();
        saveData();
    }
});

// Thêm nhãn mới
const btnAddLabel = document.getElementById('btnAddLabel');
if (btnAddLabel) {
    btnAddLabel.addEventListener('click', () => {
        labels.push({ id: 'custom_' + crypto.randomUUID(), title: 'Trường mới' });
        renderLabels();
    });
}

// Xóa nhãn
const customLabelsContainer = document.getElementById('customLabelsContainer');
if (customLabelsContainer) {
    customLabelsContainer.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-delete-label');
        if (btn) {
            const index = parseInt(btn.dataset.index);
            labels.splice(index, 1);
            renderLabels();
        }
    });
}

// --- Chức năng CSV ---
btnDownloadTemplate.addEventListener('click', () => {
    const headerRow = labels.map(l => `"${String(l.title).replace(/"/g, '""')}"`).join(',') + ',"Màu Highlight"';
    const sampleRow = labels.map(l => `""`).join(',');
    const csvContent = `${headerRow}\n${sampleRow},"#FFFF00"`;
    
    const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template_dang_ky_mon_hoc.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});

btnImportCsv.addEventListener('click', () => {
    csvFileInput.click();
});

csvFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(event) {
        const text = event.target.result;
        parseCSV(text);
        csvFileInput.value = ''; // Reset
    };
    reader.readAsText(file);
});

function parseCsvRows(text) {
    const rows = [];
    let row = [];
    let value = '';
    let inQuotes = false;
    const input = String(text).replace(/^\uFEFF/, '');

    for (let index = 0; index < input.length; index++) {
        const character = input[index];

        if (character === '"') {
            if (inQuotes && input[index + 1] === '"') {
                value += '"';
                index++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (character === ',' && !inQuotes) {
            row.push(value);
            value = '';
        } else if ((character === '\n' || character === '\r') && !inQuotes) {
            if (character === '\r' && input[index + 1] === '\n') index++;
            row.push(value);
            if (row.some(cell => cell.trim().length > 0)) rows.push(row);
            row = [];
            value = '';
        } else {
            value += character;
        }
    }

    if (inQuotes) return null;

    row.push(value);
    if (row.some(cell => cell.trim().length > 0)) rows.push(row);
    return rows;
}

function normalizeHighlightColor(value) {
    const color = String(value || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(color)) {
        return '#' + color.slice(1).split('').map(character => character + character).join('');
    }
    return '#ffff00';
}

function parseCSV(text) {
    const rows = parseCsvRows(text);
    if (!rows || rows.length <= 1) {
        alert("File CSV không có dữ liệu hợp lệ!");
        return;
    }

    let importedCount = 0;
    for (const row of rows.slice(1)) {
        const subject = {
            id: crypto.randomUUID(),
            fields: {},
            isActive: true
        };

        labels.forEach((label, idx) => {
            subject.fields[label.id] = (row[idx] || '').trim();
        });
        subject.color = normalizeHighlightColor(row[labels.length]);

        subjects.push(subject);
        importedCount++;
    }

    if (importedCount === 0) {
        alert("File CSV không có dữ liệu hợp lệ!");
        return;
    }

    saveData();
    renderSubjects();
    alert("Đã tải dữ liệu thành công!");
}


// --- Logic Gửi lệnh Tìm kiếm (Feature #6: nhận response cập nhật counter) ---
async function performSearch(subject) {
    if (subject.isActive === false) return; // Không tìm nếu đang tắt
    
    const queries = labels.flatMap(l => {
        const val = subject.fields[l.id];
        if (!val || val.trim().length === 0) return [];
        return val.split(',').map(v => v.trim()).filter(v => v.length > 0);
    });
        
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;

    try {
        const response = await sendMessageToTab(tab, {
            action: subject.scanMode === 'deep' ? "DEEP_SEARCH" : "HIGHLIGHT",
            subjectId: subject.id,
            scanMode: subject.scanMode || 'normal',
            queries: queries,
            color: subject.color,
            isBlinking: subject.isBlinking,
            highlightSettings: highlightSettings
        });
        if (response && response.success) {
            updateMatchCounter(subject.id, response.currentIndex || 0, response.count || 0);
            // Hiển thị hướng dẫn nếu không tìm thấy kết quả
            if ((response.count || 0) === 0 && queries.length > 0) {
                showScanGuidance(1, 1);
            }
        }
    } catch (err) {
        showTabActionError(err);
    }
}

// ======= Scan Results Summary =======
function updateScanResultsSummary(mode, totalCount, visibleCount, hiddenCount) {
    const summary = document.getElementById('scanResultsSummary');
    const modeEl = document.getElementById('scanResultsMode');
    const totalEl = document.getElementById('scanResultsTotal');
    const visibleEl = document.getElementById('scanResultsVisible');
    const hiddenEl = document.getElementById('scanResultsHidden');
    
    if (!summary) return;

    // Toggle active state on buttons
    document.querySelector('.scan-mode-normal')?.classList.toggle('active', mode === 'normal');
    document.querySelector('.scan-mode-deep')?.classList.toggle('active', mode === 'deep');

    summary.style.display = 'flex';
    summary.className = `scan-results-summary mode-${mode}`;
    
    if (mode === 'deep') {
        modeEl.textContent = '🔍 Quét sâu';
    } else if (mode === 'mixed') {
        modeEl.textContent = '✨ Quét tất cả';
    } else {
        modeEl.textContent = '⚡ Quét thường';
    }
    
    totalEl.textContent = `${totalCount} kết quả`;
    visibleEl.innerHTML = `<span class="scan-dot scan-dot-visible"></span> ${visibleCount} hiển thị`;
    
    if (hiddenCount > 0) {
        hiddenEl.style.display = 'flex';
        hiddenEl.innerHTML = `<span class="scan-dot scan-dot-hidden"></span> ${hiddenCount} ẩn`;
    } else {
        hiddenEl.style.display = 'none';
    }

    // Re-trigger animation
    summary.style.animation = 'none';
    void summary.offsetWidth;
    summary.style.animation = '';
}



// Toast notification cho Deep Search
function showDeepSearchToast(message) {
    // Xóa toast cũ nếu có
    const oldToast = document.querySelector('.vnu-deep-toast');
    if (oldToast) oldToast.remove();

    const toast = document.createElement('div');
    toast.className = 'vnu-deep-toast';
    toast.innerHTML = '';
    const span = document.createElement('span');
    span.style.fontSize = '14px';
    span.textContent = message;
    toast.appendChild(span);
    document.body.appendChild(toast);

    // Auto remove sau 4 giây
    setTimeout(() => {
        toast.classList.add('fade-out');
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// ======= Scan Guidance & Notifications =======
function initNotifications() {
    btnNotifications.addEventListener('click', (e) => {
        e.stopPropagation();
        notifPanel.classList.toggle('hidden');
        if (!notifPanel.classList.contains('hidden')) {
            renderNotifications();
        }
    });

    document.addEventListener('click', (e) => {
        if (!notifPanel.contains(e.target) && !btnNotifications.contains(e.target)) {
            notifPanel.classList.add('hidden');
        }
    });

    btnClearNotifs.addEventListener('click', () => {
        if (confirm(t('notif_clear_confirm'))) {
            notifications = [];
            chrome.storage.local.set({ notifications });
            renderNotifications();
            updateNotifBadge();
        }
    });

    updateNotifBadge();
}

function updateNotifBadge() {
    if (notifications.length > 0) {
        notifBadge.style.display = 'flex';
        notifBadge.textContent = notifications.length > 9 ? '9+' : notifications.length;
    } else {
        notifBadge.style.display = 'none';
    }
}

function renderNotifications() {
    notifList.innerHTML = '';
    
    if (notifications.length === 0) {
        notifList.innerHTML = `<div class="notif-empty">${t('notif_empty')}</div>`;
        return;
    }

    const reversed = [...notifications].reverse(); // Mới nhất lên đầu
    reversed.forEach(notif => {
        const item = document.createElement('div');
        item.className = 'notif-item';
        
        const time = new Date(notif.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        
        const safeCount = String(notif.zeroCount).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        item.innerHTML = `
            <span class="notif-time">${time}</span>
            <div class="notif-msg">
                <strong>💡 ${t('guidance_title')}</strong><br>
                ${t('guidance_desc').replace('{count}', safeCount)}
            </div>
            <ul class="scan-guidance-tips" style="margin-top: 6px; margin-bottom: 0;">
                <li>${t('guidance_tip1')}</li>
                <li>${t('guidance_tip2')}</li>
                <li>${t('guidance_tip3')}</li>
            </ul>
        `;
        notifList.appendChild(item);
    });
}

function showScanGuidance(zeroCount, totalCount) {
    if (zeroCount === 0) return;

    // Thêm vào mảng notifications
    notifications.push({
        time: Date.now(),
        zeroCount: zeroCount,
        totalCount: totalCount
    });

    // Giữ tối đa 50 thông báo gần nhất
    if (notifications.length > 50) {
        notifications = notifications.slice(notifications.length - 50);
    }

    chrome.storage.local.set({ notifications });
    updateNotifBadge();
    
    // Rung chuông hoặc hiệu ứng nhẹ (tùy chọn)
    btnNotifications.style.animation = 'pulse 0.5s ease 2';
    setTimeout(() => { btnNotifications.style.animation = ''; }, 1000);
}

// Logic Điều hướng (Feature #6: nhận response cập nhật counter)
async function performNavigation(subjectId, direction) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;

    try {
        const response = await sendMessageToTab(tab, {
            action: "NAVIGATE",
            subjectId: subjectId,
            direction: direction
        });
        if (response && response.success) {
            const storedHiddenCount = matchCounts[subjectId] ? matchCounts[subjectId].hiddenCount : 0;
            updateMatchCounter(subjectId, response.currentIndex || 0, response.totalCount || 0, storedHiddenCount, response.isCurrentHidden ?? null);
        }
    } catch (err) {
        showTabActionError(err);
    }
}

// --- Logic Quét tất cả (Scan All) ---
async function performScanAll() {
    const activeSubjects = subjects.filter(s => s.isActive !== false);
    if (activeSubjects.length === 0) {
        alert(t('scan_empty_alert'));
        return;
    }

    const subjectsData = activeSubjects.map(subject => {
        const queries = labels.flatMap(l => {
            const val = subject.fields[l.id];
            if (!val || val.trim().length === 0) return [];
            return val.split(',').map(v => v.trim()).filter(v => v.length > 0);
        });
        return {
            subjectId: subject.id,
            queries: queries,
            color: subject.color,
            scanMode: subject.scanMode || 'normal',
            isBlinking: subject.isBlinking
        };
    }).filter(s => s.queries.length > 0);

    if (subjectsData.length === 0) {
        alert(t('scan_no_valid_alert'));
        return;
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;

    try {
        const response = await sendMessageToTab(tab, {
            action: "SCAN_ALL",
            subjects: subjectsData,
            highlightSettings: highlightSettings
        });
        if (response && response.success) {
            let totalCount = 0;
            let totalHidden = 0;
            Object.keys(response.counts).forEach(id => {
                const count = response.counts[id];
                const hiddenCount = response.hiddenCounts[id] || 0;
                totalCount += count;
                totalHidden += hiddenCount;
                updateMatchCounter(id, 0, count, hiddenCount, response.firstHiddenFlags[id] ?? null);
            });
            updateScanResultsSummary('mixed', totalCount, totalCount - totalHidden, totalHidden);

            // Hiển thị hướng dẫn nếu có môn không tìm thấy
            let zeroCount = 0;
            Object.keys(response.counts).forEach(id => {
                if (response.counts[id] === 0) zeroCount++;
            });
            if (zeroCount > 0) {
                showScanGuidance(zeroCount, Object.keys(response.counts).length);
            }
        }
    } catch (err) {
        showTabActionError(err);
    }
}

// Click handlers cho nút quét
btnScanAll.addEventListener('click', () => performScanAll());

// --- Logic Floating Panel (Cửa sổ nổi) & Drag ---
const btnTogglePin = document.getElementById('btnTogglePin');

if (isIframeMode) {
    updatePinButton();

    btnTogglePin.addEventListener('click', () => {
        isPinned = !isPinned;
        chrome.storage.local.set({ isPinned });
        updatePinButton();
        
        // Báo cho parent window biết trạng thái ghim
        window.parent.postMessage({ action: 'PIN_STATE', isPinned }, '*');
    });

    // --- Draggable Logic (chỉ áp dụng khi ở mode iframe) ---
    const header = document.querySelector('.header');
    header.classList.add('draggable');

    header.addEventListener('mousedown', (e) => {
        if (e.target.closest('.header-actions')) return;
        
        document.body.classList.add('is-dragging');
        
        window.parent.postMessage({
            action: 'DRAG_START',
            iframeX: e.clientX,
            iframeY: e.clientY
        }, '*');
    });

    window.addEventListener('message', (event) => {
        if (event.source === window.parent && event.data && event.data.action === 'DRAG_END') {
            document.body.classList.remove('is-dragging');
        }
    });
} else {
    // Nếu là popup gốc
    btnTogglePin.addEventListener('click', async () => {
        const fallbackToWindow = () => {
            chrome.windows.create({
                url: chrome.runtime.getURL("popup/popup.html"),
                type: "popup",
                width: 820,
                height: 600
            });
            window.close();
        };

        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) {
            fallbackToWindow();
            return;
        }

        try {
            await sendMessageToTab(tab, { action: 'INJECT_PANEL' });
            window.close(); // Đóng popup gốc
        } catch (err) {
            console.warn("Không thể ghim vào trang hiện tại, chuyển sang chế độ cửa sổ mới.", err);
            fallbackToWindow();
        }
    });
}

// Meme Toggle
const btnToggleMeme = document.getElementById('btnToggleMeme');
const memeContainer = document.getElementById('memeContainer');
const memeContainerLeft = document.getElementById('memeContainerLeft');
const memeContainerCenter = document.getElementById('memeContainerCenter');

let isMemeActive = false;
if (btnToggleMeme) {
    btnToggleMeme.addEventListener('click', () => {
        isMemeActive = !isMemeActive;
        if (isMemeActive) {
            if (memeContainer) memeContainer.style.display = 'block';
            if (memeContainerLeft) memeContainerLeft.style.display = 'block';
            if (memeContainerCenter) memeContainerCenter.style.display = 'block';
            btnToggleMeme.classList.add('pinned');
        } else {
            if (memeContainer) memeContainer.style.display = 'none';
            if (memeContainerLeft) memeContainerLeft.style.display = 'none';
            if (memeContainerCenter) memeContainerCenter.style.display = 'none';
            btnToggleMeme.classList.remove('pinned');
        }
    });
}

function updatePinButton() {
    if (isPinned) {
        btnTogglePin.innerHTML = '📌 <span class="pin-text">Đã ghim</span>';
        btnTogglePin.classList.add('pinned');
    } else {
        btnTogglePin.innerHTML = '📌 <span class="pin-text">Ghim</span>';
        btnTogglePin.classList.remove('pinned');
    }
}

// --- Logic Modal Donate ---
const btnShowDonate = document.getElementById('btnShowDonate');
const donateModal = document.getElementById('donateModal');
const btnCloseDonate = document.getElementById('btnCloseDonate');

if (btnShowDonate) {
    btnShowDonate.addEventListener('click', () => {
        donateModal.classList.add('active');
    });
}

function closeDonateModal() {
    donateModal.classList.remove('active');
}

if (btnCloseDonate) {
    btnCloseDonate.addEventListener('click', closeDonateModal);
}

// Đóng modal khi click ra ngoài
window.addEventListener('click', (e) => {
    if (e.target === donateModal) {
        closeDonateModal();
    }
});

// ======= Feature #7: Phím tắt khi popup/cửa sổ nổi đang được focus =======
document.addEventListener('keydown', (e) => {
    // Onboarding keyboard navigation
    const onboardingOverlay = document.getElementById('onboardingOverlay');
    if (onboardingOverlay && onboardingOverlay.style.display !== 'none' && onboardingOverlay.style.display !== '') {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            e.preventDefault();
            document.getElementById('btnOnboardingNext')?.click();
            return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            e.preventDefault();
            document.getElementById('btnOnboardingPrev')?.click();
            return;
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            finishOnboarding();
            return;
        }
        return; // Block other shortcuts while onboarding is open
    }

    // Ctrl+Shift+S → Quét tất cả
    if (e.ctrlKey && e.shiftKey && e.key === 'S') {
        e.preventDefault();
        performScanAll();
        return;
    }

    // Ctrl+Shift+A → Thêm môn học
    if (e.ctrlKey && e.shiftKey && e.key === 'A') {
        e.preventDefault();
        btnAdd.click();
        return;
    }
    // Escape → Đóng modal/settings
    if (e.key === 'Escape') {
        if (donateModal.classList.contains('active')) {
            closeDonateModal();
        } else if (settingsView.classList.contains('active')) {
            btnCloseSettings.click();
        }
        return;
    }
});

// ======= Feature #14: Highlight Settings UI =======
function initHighlightSettingsUI() {
    const styleSelect = document.getElementById('highlightStyle');
    const opacitySlider = document.getElementById('highlightOpacity');
    const opacityValue = document.getElementById('opacityValue');
    const previewText = document.getElementById('previewText');

    if (!styleSelect || !opacitySlider) return;

    // Set current values
    styleSelect.value = highlightSettings.style;
    opacitySlider.value = highlightSettings.opacity;
    opacityValue.textContent = highlightSettings.opacity + '%';

    // Update preview
    function updatePreview() {
        const style = styleSelect.value;
        const opacity = opacitySlider.value / 100;
        const color = '#ffff00'; // Sample color

        // Reset styles
        previewText.style.cssText = '';
        
        switch (style) {
            case 'background':
                previewText.style.backgroundColor = color;
                previewText.style.opacity = opacity;
                previewText.style.padding = '4px 12px';
                previewText.style.borderRadius = '4px';
                previewText.style.color = '#000';
                break;
            case 'underline':
                previewText.style.textDecoration = `wavy underline ${color}`;
                previewText.style.textDecorationThickness = '3px';
                previewText.style.textUnderlineOffset = '4px';
                previewText.style.opacity = opacity;
                break;
            case 'border':
                previewText.style.borderBottom = `3px solid ${color}`;
                previewText.style.paddingBottom = '2px';
                previewText.style.opacity = opacity;
                break;
            case 'bold':
                previewText.style.fontWeight = 'bold';
                previewText.style.color = color;
                previewText.style.opacity = opacity;
                previewText.style.textShadow = `0 0 8px ${color}`;
                break;
        }
    }

    styleSelect.addEventListener('change', updatePreview);
    opacitySlider.addEventListener('input', () => {
        opacityValue.textContent = opacitySlider.value + '%';
        updatePreview();
    });

    updatePreview();
}

// ======= Feature #15: Onboarding Tour (Full-Screen Slides) =======
const ONBOARDING_STEPS = [
    { icon: '🎉', titleKey: 'onboarding_step1_title', descKey: 'onboarding_step1_desc' },
    { icon: '✏️', titleKey: 'onboarding_step2_title', descKey: 'onboarding_step2_desc' },
    { icon: '🔍', titleKey: 'onboarding_step3_title', descKey: 'onboarding_step3_desc' },
    { icon: '⚡', titleKey: 'onboarding_step4_title', descKey: 'onboarding_step4_desc' },
    { icon: '🔄', titleKey: 'onboarding_step5_title', descKey: 'onboarding_step5_desc' },
    { icon: '📁', titleKey: 'onboarding_step6_title', descKey: 'onboarding_step6_desc' },
    { icon: '📌', titleKey: 'onboarding_step7_title', descKey: 'onboarding_step7_desc' },
    { icon: '⚙️', titleKey: 'onboarding_step8_title', descKey: 'onboarding_step8_desc' },
    { icon: '⌨️', titleKey: 'onboarding_step9_title', descKey: 'onboarding_step9_desc' },
    { icon: '🎁', titleKey: 'onboarding_step11_title', descKey: 'onboarding_step11_desc' },
    { icon: '🚀', titleKey: 'onboarding_step10_title', descKey: 'onboarding_step10_desc' }
];

let currentOnboardingStep = 0;
let onboardingDirection = 'right'; // 'right' or 'left' for slide animation

function checkOnboarding() {
    chrome.storage.local.get(['onboardingDone'], (result) => {
        if (!result.onboardingDone) {
            setTimeout(() => startOnboarding(), 500);
        }
    });
}

function startOnboarding() {
    currentOnboardingStep = 0;
    onboardingDirection = 'right';
    showOnboardingStep();
}

function renderOnboardingDesc(rawText) {
    // Split by newlines, detect bullet lines (starting with •) and intro lines
    const lines = rawText.split('\n');
    let html = '';
    let hasBullets = false;

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
            html += '<br>';
            continue;
        }
        if (trimmed.startsWith('•')) {
            hasBullets = true;
            const content = trimmed.substring(1).trim();
            // Wrap keyboard shortcuts in <kbd> tags
            const formatted = content.replace(
                /(Ctrl\s*\+\s*Shift\s*\+\s*\w|Ctrl\s*\+\s*[↑↓]|Enter|ESC|Escape)/g,
                '<span class="onboarding-kbd">$1</span>'
            );
            html += `<div class="ob-bullet"><span class="ob-bullet-dot">•</span><span>${formatted}</span></div>`;
        } else {
            // Check if this is the last step (final message)
            if (!hasBullets && lines.length <= 3) {
                html += `<div class="ob-final">${trimmed}</div>`;
            } else {
                html += `<div class="ob-intro">${trimmed}</div>`;
            }
        }
    }
    return html;
}

function showOnboardingStep() {
    const overlay = document.getElementById('onboardingOverlay');
    const slide = document.getElementById('onboardingSlide');
    const iconEl = document.getElementById('onboardingIcon');
    const titleEl = document.getElementById('onboardingTitle');
    const descEl = document.getElementById('onboardingDesc');
    const progressBar = document.getElementById('onboardingProgressBar');
    const stepCounter = document.getElementById('onboardingStepCounter');
    const dotsContainer = document.getElementById('onboardingDots');
    const prevBtn = document.getElementById('btnOnboardingPrev');
    const nextBtn = document.getElementById('btnOnboardingNext');
    const skipBtn = document.getElementById('btnOnboardingSkip');

    if (currentOnboardingStep >= ONBOARDING_STEPS.length) {
        finishOnboarding();
        return;
    }

    const step = ONBOARDING_STEPS[currentOnboardingStep];
    const totalSteps = ONBOARDING_STEPS.length;

    // Show overlay
    overlay.style.display = 'flex';

    // Progress bar
    const progress = ((currentOnboardingStep + 1) / totalSteps) * 100;
    progressBar.style.width = progress + '%';

    // Step counter
    const stepOfTemplate = t('onboarding_step_of') || 'Bước {current} / {total}';
    stepCounter.textContent = stepOfTemplate
        .replace('{current}', currentOnboardingStep + 1)
        .replace('{total}', totalSteps);

    // Slide animation
    slide.classList.remove('slide-in-right', 'slide-in-left');
    // Force reflow to retrigger animation
    void slide.offsetWidth;
    slide.classList.add(onboardingDirection === 'right' ? 'slide-in-right' : 'slide-in-left');

    // Icon with pop animation
    iconEl.textContent = step.icon;
    iconEl.style.animation = 'none';
    void iconEl.offsetWidth;
    iconEl.style.animation = '';

    // Title & Description
    titleEl.textContent = t(step.titleKey) || step.titleKey;
    const rawDesc = t(step.descKey) || step.descKey;
    descEl.innerHTML = renderOnboardingDesc(rawDesc);

    // Dots
    dotsContainer.innerHTML = ONBOARDING_STEPS.map((_, i) =>
        `<span class="onboarding-dot ${i === currentOnboardingStep ? 'active' : ''}" data-step="${i}"></span>`
    ).join('');

    // Add click listeners to dots
    dotsContainer.querySelectorAll('.onboarding-dot').forEach(dot => {
        dot.addEventListener('click', () => {
            const targetStep = parseInt(dot.dataset.step);
            if (targetStep !== currentOnboardingStep) {
                onboardingDirection = targetStep > currentOnboardingStep ? 'right' : 'left';
                currentOnboardingStep = targetStep;
                showOnboardingStep();
            }
        });
    });

    // Prev button visibility
    if (currentOnboardingStep > 0) {
        prevBtn.style.display = 'inline-flex';
        prevBtn.textContent = t('onboarding_prev') || '← Quay lại';
    } else {
        prevBtn.style.display = 'none';
    }

    // Next button text
    if (currentOnboardingStep === totalSteps - 1) {
        nextBtn.textContent = t('onboarding_done') || '🚀 Bắt đầu sử dụng';
        nextBtn.style.minWidth = '170px';
        skipBtn.style.display = 'none';
    } else {
        nextBtn.textContent = t('onboarding_next') || 'Tiếp theo →';
        nextBtn.style.minWidth = '130px';
        skipBtn.style.display = 'inline-flex';
        skipBtn.textContent = t('onboarding_skip') || 'Bỏ qua';
    }
}

function finishOnboarding() {
    const overlay = document.getElementById('onboardingOverlay');
    overlay.style.display = 'none';
    chrome.storage.local.set({ onboardingDone: true });
}

// Onboarding event listeners
document.getElementById('btnOnboardingNext')?.addEventListener('click', () => {
    onboardingDirection = 'right';
    currentOnboardingStep++;
    showOnboardingStep();
});

document.getElementById('btnOnboardingPrev')?.addEventListener('click', () => {
    if (currentOnboardingStep > 0) {
        onboardingDirection = 'left';
        currentOnboardingStep--;
        showOnboardingStep();
    }
});

document.getElementById('btnOnboardingSkip')?.addEventListener('click', () => {
    finishOnboarding();
});

// ==========================================
// THÊM CÁC TÍNH NĂNG MỚI (EXTRA FEATURES)
// ==========================================

async function loadTranslations() {
    try {
        const url = chrome.runtime.getURL(`i18n/${currentLang}.json`);
        const response = await fetch(url);
        translations = await response.json();
        applyTranslations();
    } catch (err) {
        console.error("Failed to load i18n", err);
    }
}

function t(key) {
    return translations[key] || key;
}

function applyTranslations() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (translations[key]) {
            if (el.tagName === 'INPUT' && el.type === 'text') {
                el.placeholder = translations[key];
            } else {
                el.textContent = translations[key];
            }
        }
    });

    // Update labels array placeholders (chỉ khi labels chưa bị tùy chỉnh)
    if (labels && labels.length === DEFAULT_LABELS.length &&
        labels.every((l, i) => l.id === DEFAULT_LABELS[i].id)) {
        const defaultLabelKeys = ['label_name', 'label_code', 'label_day'];
        labels.forEach((label, index) => {
            label.title = t(defaultLabelKeys[index]);
        });
        renderLabels();
        renderSubjects(); // Update input placeholders
    }
}

function updateStreak() {
    const today = new Date().toISOString().split('T')[0];
    
    if (lastActiveDate !== today) {
        if (!lastActiveDate) {
            currentStreak = 1;
        } else {
            const last = new Date(lastActiveDate);
            const now = new Date(today);
            const diffTime = Math.abs(now - last);
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            
            if (diffDays === 1) {
                currentStreak++;
            } else {
                currentStreak = 1;
            }
        }
        lastActiveDate = today;
        saveData();
    }

    const streakText = document.getElementById('streakText');
    if (streakText) {
        if (currentStreak === 1) {
            streakText.textContent = t('streak_first_day');
        } else {
            streakText.textContent = t('streak_text').replace('{count}', currentStreak);
        }
    }
}

function initExtraFeatures() {
    // 1. Language Switch
    const btnLangSwitch = document.getElementById('btnLangSwitch');
    if (btnLangSwitch) {
        btnLangSwitch.addEventListener('click', () => {
            currentLang = currentLang === 'vi' ? 'en' : 'vi';
            saveData();
            loadTranslations();
        });
    }

    // 2. Export CSV
    const btnExportCsv = document.getElementById('btnExportCsv');
    if (btnExportCsv) {
        btnExportCsv.addEventListener('click', () => {
            if (subjects.length === 0) {
                alert(t('scan_empty_alert'));
                return;
            }
            let csvContent = "";
            const headerRow = labels.map(l => `"${String(l.title).replace(/"/g, '""')}"`).join(',') + ',"Color"';
            csvContent += headerRow + "\n";

            subjects.forEach(subject => {
                const row = labels.map(l => {
                    let val = subject.fields[l.id] || '';
                    val = String(val).replace(/"/g, '""');
                    if (/^[=+\-@]/.test(val)) val = "'" + val;
                    return `"${val}"`;
                }).join(',');
                csvContent += row + `,"${subject.color}"\n`;
            });

            const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'danh_sach_mon_hoc_export.csv';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
    }

    // 3. Search Filter
    const listSearchInput = document.getElementById('listSearchInput');
    if (listSearchInput) {
        listSearchInput.addEventListener('input', (e) => {
            const query = e.target.value.toLowerCase().trim();
            const rows = subjectList.querySelectorAll('.subject-row');
            
            rows.forEach((row, index) => {
                if (!subjects[index]) return;
                const subject = subjects[index];
                const textData = Object.values(subject.fields).join(' ').toLowerCase();
                
                if (textData.includes(query)) {
                    row.style.display = 'flex';
                } else {
                    row.style.display = 'none';
                }
            });
        });
    }

    // 4. QR Share Logic
    const btnShareQR = document.getElementById('btnShareQR');
    const qrModal = document.getElementById('qrModal');
    const btnCloseQr = document.getElementById('btnCloseQr');
    const btnCopyQr = document.getElementById('btnCopyQr');
    const btnImportQr = document.getElementById('btnImportQr');
    let qrCodeInstance = null;

    function createQrShareCode() {
        const payload = {
            version: 2,
            subjects: subjects.map(subject => ({
                values: labels.map(label => subject.fields[label.id] || ''),
                color: normalizeHighlightColor(subject.color),
                isActive: subject.isActive !== false,
                isBlinking: Boolean(subject.isBlinking),
                tag: subject.tag || '',
                scanMode: subject.scanMode || 'normal'
            }))
        };
        return btoa(encodeURIComponent(JSON.stringify(payload)));
    }

    function decodeQrShareCode(code) {
        const decoded = decodeURIComponent(atob(code));
        let payload;

        try {
            payload = JSON.parse(decoded);
        } catch (parseError) {
            // Giữ khả năng nhập các mã QR phiên bản cũ dùng dấu | và ||.
            if (decoded.trim().startsWith('{') || decoded.trim().startsWith('[')) throw parseError;
            return decoded.split('||').filter(Boolean).map(value => ({
                values: value.split('|'),
                color: '#ffff00',
                isActive: true,
                isBlinking: false,
                tag: '',
                scanMode: 'normal'
            }));
        }

        if (payload?.version !== 2 || !Array.isArray(payload.subjects) || payload.subjects.length === 0) {
            throw new Error('Unsupported QR payload');
        }
        return payload.subjects.map(entry => {
            if (!Array.isArray(entry.values)) throw new Error('Invalid QR subject');
            return entry;
        });
    }

    if (btnShareQR) {
        btnShareQR.addEventListener('click', () => {
            if (subjects.length === 0) {
                alert(t('scan_empty_alert'));
                return;
            }

            const encoded = createQrShareCode();
            document.getElementById('qrShareCode').value = encoded;

            const qrContainer = document.getElementById('qrcode');
            qrContainer.innerHTML = '';
            
            try {
                qrCodeInstance = new QRCode(qrContainer, {
                    text: encoded,
                    width: 200,
                    height: 200,
                    colorDark : "#0f172a",
                    colorLight : "#ffffff",
                    correctLevel : QRCode.CorrectLevel.L
                });
                qrModal.classList.add('active');
            } catch (e) {
                alert(t('qr_data_too_large'));
            }
        });
    }

    if (btnCloseQr) {
        btnCloseQr.addEventListener('click', () => {
            qrModal.classList.remove('active');
        });
    }

    if (btnCopyQr) {
        btnCopyQr.addEventListener('click', async () => {
            const input = document.getElementById('qrShareCode');
            try {
                await navigator.clipboard.writeText(input.value);
            } catch (e) {
                console.error('Copy failed:', e);
            }
            const originalText = btnCopyQr.textContent;
            btnCopyQr.textContent = t('qr_copied');
            setTimeout(() => { btnCopyQr.textContent = originalText; }, 2000);
        });
    }

    if (btnImportQr) {
        btnImportQr.addEventListener('click', () => {
            const input = document.getElementById('qrImportInput');
            const code = input.value.trim();
            if (!code) return;

            try {
                const importedSubjects = decodeQrShareCode(code);

                importedSubjects.forEach(entry => {
                    const subject = {
                        id: crypto.randomUUID(),
                        fields: {},
                        isActive: entry.isActive !== false,
                        isBlinking: Boolean(entry.isBlinking),
                        tag: entry.tag || '',
                        scanMode: entry.scanMode === 'deep' ? 'deep' : 'normal',
                        color: normalizeHighlightColor(entry.color)
                    };
                    labels.forEach((label, idx) => {
                        subject.fields[label.id] = entry.values[idx] || '';
                    });
                    subjects.push(subject);
                });
                
                saveData();
                renderSubjects();
                qrModal.classList.remove('active');
                input.value = '';
                alert(t('qr_import_success'));
            } catch (e) {
                alert(t('qr_import_error'));
            }
        });
    }

    // Đóng QR modal khi click ngoài
    window.addEventListener('click', (e) => {
        if (e.target === qrModal) {
            qrModal.classList.remove('active');
        }
    });
}
