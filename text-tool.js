/* ============================================================================
   text-tool.js — инструмент «Текст» (простой, изолированный)
   - кнопка «Текст» → режим → клик по месту → ввод → автоотключение
   - текст чёрный, без контура
   - тексты раздельно по режимам (сечение / разрез)
   - отмена — через существующую кнопку (undoLastTextOrContour)
   ========================================================================== */
import { state, $ } from './state.js';

let isActive = false;   // активен ли режим текста

/* ===== перевод экранных координат в метры модели ===== */
function screenToModel(clientX, clientY) {
    const svg = $('svg-canvas');
    if (!svg || state.lastScale <= 0) return null;
    const rect = svg.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    return {
        x: (px - state.lastOffsetX) / state.lastScale + state.lastMinX,
        y: state.lastMaxY - (py - state.lastOffsetY) / state.lastScale
    };
}

/* ===== массив текстов ТЕКУЩЕГО режима ===== */
function activeTexts() {
    const long = (state.viewMode === 'longitudinal');
    if (long) { if (!Array.isArray(state.manualTextsLong)) state.manualTextsLong = []; return state.manualTextsLong; }
    if (!Array.isArray(state.manualTextsSection)) state.manualTextsSection = [];
    return state.manualTextsSection;
}

/* ===== inline-редактор текста (прямо на чертеже) ===== */
let editorEl = null;   // текущее поле ввода (если открыто)

function closeEditor() {
    if (editorEl && editorEl.parentNode) editorEl.parentNode.removeChild(editorEl);
    editorEl = null;
}

function openEditor(pos) {
    closeEditor();

    const svg = $('svg-canvas');
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scr = {
        x: state.lastOffsetX + (pos.x - state.lastMinX) * state.lastScale,
        y: state.lastOffsetY + (state.lastMaxY - pos.y) * state.lastScale
    };

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'text-inline-editor';
    inp.placeholder = 'Текст…';
    inp.style.position = 'fixed';
    inp.style.left = (rect.left + scr.x) + 'px';
    inp.style.top  = (rect.top + scr.y - 20) + 'px';
    inp.style.zIndex = '10000';
        inp.style.font = '16px system-ui, -apple-system, sans-serif';   // шрифт поля — крупнее (под высоту текста)
        inp.style.padding = '6px 8px';                                  // отступы — поле выше
        inp.style.lineHeight = '1.2';
        inp.style.height = '30px';                                      // высота поля — менять здесь
    inp.style.border = '1px solid #0f766e';
    inp.style.borderRadius = '4px';
    inp.style.background = '#fff';
    inp.style.color = '#000';
    inp.style.minWidth = '120px';
    inp.style.outline = 'none';

    document.body.appendChild(inp);
    editorEl = inp;

    // Enter — сохранить, Esc — отмена
    inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const val = inp.value.trim();
            if (val) {
                activeTexts().push({ x: pos.x, y: pos.y, text: val });
                closeEditor();
                deactivate();
                document.dispatchEvent(new CustomEvent('text:changed'));
            } else {
                closeEditor();
                deactivate();
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeEditor();
            deactivate();
        }
    });
    // Потеря фокуса — закрыть (без добавления)
    inp.addEventListener('blur', () => {
        // Небольшая задержка: если blur из-за Enter — уже обработано
        setTimeout(() => { if (editorEl === inp) closeEditor(); }, 0);
    });

    // Фокус после вставки в DOM
    setTimeout(() => { inp.focus(); }, 0);
}

/* ===== клик по канвасу ===== */
function handleClick(e) {
    if (!isActive) return;
    if (e.button !== 0) return;
    const pos = screenToModel(e.clientX, e.clientY);
    if (!pos) return;

    // Открыть inline-редактор на месте клика (ввод прямо на чертеже)
    openEditor(pos);
}

function handleKeyDown(e) {
    if (isActive && e.key === 'Escape') {
        if (editorEl) { closeEditor(); return; }   // если открыт редактор — закрыть
        deactivate();
    }
}

/* ===== активация / деактивация ===== */
function activate() {
    isActive = true;
    const svg = $('svg-canvas');
    if (svg) svg.style.cursor = 'text';
    const btn = document.getElementById('btn-text-toggle');
    if (btn) btn.classList.add('active');
}

function deactivate() {
    isActive = false;
    const svg = $('svg-canvas');
    if (svg) svg.style.cursor = 'default';
    const btn = document.getElementById('btn-text-toggle');
    if (btn) btn.classList.remove('active');
}

/* ===== переключатель (по кнопке) ===== */
export function toggleTextMode() {
    if (isActive) deactivate(); else activate();
}
/* ===== принудительное выключение (для взаимоисключения кнопок) ===== */
export function deactivateTextMode() {
    if (isActive) {
        if (editorEl) closeEditor();   // если открыт inline-редактор — закрыть
        deactivate();
    }
}

/* ===== активен ли режим текста (для взаимоисключения) ===== */
export function isTextActive() {
    return isActive;
}
/* ===== отмена последнего текста текущего режима (для общей кнопки «Отмена») ===== */
export function undoLastText() {
    const arr = activeTexts();
    if (!arr.length) return false;             // нет текстов — вернуть false
    arr.pop();
    document.dispatchEvent(new CustomEvent('text:changed'));
    return true;
}

/* ===== отрисовка текстов ТЕКУЩЕГО режима (вызывать после drawSVG) =====
   Текст чёрный, без контура. Позиция — в метрах модели → через X()/Y() из draw.js
   не доступны; поэтому пересчитываем через state.last* (как в contour-tool). */
export function renderTextsOverlay() {
    const svg = $('svg-canvas');
    if (!svg) return;

    // Удаляем старый слой текстов
    let layer = svg.querySelector('#manual-texts-layer');
    if (layer) layer.remove();

    const arr = activeTexts();
    if (!arr.length) return;

    const m2s = (mx, my) => ({
        x: state.lastOffsetX + (mx - state.lastMinX) * state.lastScale,
        y: state.lastOffsetY + (state.lastMaxY - my) * state.lastScale
    });

    layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    layer.id = 'manual-texts-layer';
    layer.style.pointerEvents = 'none';

    arr.forEach(t => {
        const s = m2s(t.x, t.y);
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', s.x);
        text.setAttribute('y', s.y);
        text.setAttribute('fill', '#000000');           // чёрный текст
        text.setAttribute('stroke', 'none');            // без контура
        text.setAttribute('font-family', 'system-ui, -apple-system, sans-serif');
        text.setAttribute('font-size', '18');
        text.setAttribute('text-anchor', 'start');
        text.textContent = t.text;
        layer.appendChild(text);
    });

    svg.appendChild(layer);
}

/* ===== инициализация (один раз при старте) ===== */
export function initTextTool() {
    const svg = $('svg-canvas');
    if (!svg) return;
    svg.addEventListener('click', handleClick);
    window.addEventListener('keydown', handleKeyDown);
}