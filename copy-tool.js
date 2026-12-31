/* ============================================================================
   ИНСТРУМЕНТ «КОПИРОВАТЬ» — снимок поля рисовки.
   Приоритет:
     1) есть Clipboard API (https/localhost, современный браузер) — копируем PNG в буфер;
     2) иначе (file://, нет Clipboard API) — скачиваем PNG-файл.
   html2canvas подключается ЛОКАЛЬНО (файл рядом с app.js) — сеть не нужна.
   ============================================================================ */

const IGNORE_SELECTORS = [
    '.tool-panel',          // панель инструментов
    '.view-switcher',       // кнопки сечение/разрез
    '#orientation-fields',  // поля «Ориентировка»
    '.copy-toast'           // всплывашка
];

function isIgnored(el) {
    for (const sel of IGNORE_SELECTORS) {
        if (el.matches && el.matches(sel)) return true;
        if (el.closest && el.closest(sel)) return true;
    }
    return false;
}

/** Всплывашка */
function showToast(text) {
    let t = document.querySelector('.copy-toast');
    if (!t) {
        t = document.createElement('div');
        t.className = 'copy-toast';
        document.body.appendChild(t);
    }
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2200);
}

/** Скачать PNG-файл (fallback без Clipboard API) */
function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Копирует поле рисовки: в буфер (если можно) или скачивает PNG */
async function copyDrawing() {
    const area = document.querySelector('.drawing-area');
    if (!area) return;

    if (typeof html2canvas !== 'function') {
        alert('html2canvas не подключён (файл html2canvas.min.js рядом с app.js?)');
        return;
    }

    try {
        const canvas = await html2canvas(area, {
            backgroundColor: '#ffffff',   // белый фон — для печати
            scale: 2,                     // 2x — приемлемое для печати на А4
            useCORS: true,
            logging: false,
            ignoreElements: isIgnored
        });

        const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
        if (!blob) throw new Error('Не удалось получить PNG');

        // Приоритет 1: Clipboard API
        const canClipboard = !!(navigator.clipboard && window.ClipboardItem);
        if (canClipboard) {
            try {
                await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                showToast('Скопировано в буфер обмена');
                return;
            } catch (clipErr) {
                console.warn('Clipboard write failed, fallback to download:', clipErr);
            }
        }

        // Приоритет 2 (fallback): скачать PNG
        downloadBlob(blob, 'zaboy-drawing.png');
        showToast('Буфер недоступен — файл сохранён (zaboy-drawing.png)');
    } catch (err) {
        console.error('copyDrawing error:', err);
        alert('Не удалось скопировать: ' + (err && err.message ? err.message : err));
    }
}

/** Инициализация кнопки «Копировать» */
export function initCopyTool() {
    const btn = document.getElementById('btn-copy-drawing');
    if (!btn) return;
    btn.addEventListener('click', () => { copyDrawing(); });
}