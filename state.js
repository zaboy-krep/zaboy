// Общее состояние + утилиты
export const $ = id => document.getElementById(id);

export const fmt = (num, dec) => {
    if (isNaN(num) || num === Infinity || num === -Infinity) return '0,0';
    return Number(num).toFixed(dec).replace('.', ',');
};

export let state = {
viewMode: 'section',          // 'section' | 'longitudinal'
    longNoFace: false,   // «Разрез без забоя»: true — скрыть штриховку и линию забоя (повторный клик по «Разрез»)
/* ===== ПАРАМЕТРЫ ВЫРАБОТКИ И КРЕПИ ===== */
 B: 4.5, H: 5.0, arch: 'v3',
 hasBolts: false, hasFrame: false, hasMesh: false, hasShot: false,
 boltLen: 2.4, boltStep: 0.8, boltType: 'friction', boltScheme: 'walls', distFloor: 1.2,
 shotT: 5,
 ampLen: 300, ampCount: 2, holeD: 43, boltD: 22,
 len: 100, calcMaterials: false,
 /* ===== ОТСТАВАНИЯ ===== */
 lagMode: false,
 lags: { bolts: 2.0, mesh: 4.0, shot: 6.0 },
 /* ===== РУЧНОЙ ТЕКСТ (инструмент «Текст») ===== */
 isDrawingText: false,
 manualTexts: [],              // массив {x, y, text} в метрах модели
 /* ===== ПАРАМЕТРЫ ПОСЛЕДНЕЙ ОТРИСОВКИ (для инструментов) ===== */
 lastScale: 0,
 lastOffsetX: 0,
 lastOffsetY: 0,
 lastMinX: 0,
 lastMaxY: 0,
 mergedContoursSection: [],   // Ручные контуры «Сечения» — массив массивов {x,y} в метрах (неограниченно)
 mergedContoursLong: [],      // Ручные контуры «Разреза» — массив массивов {x,y} в метрах (неограниченно)
 manualTextsSection: [],      // Тексты «Сечения» — массив {x, y, text} в метрах
 manualTextsLong: [],         // Тексты «Разреза» — массив {x, y, text} в метрах
 manualAnchorsSection: [],    // Анкеры «Сечения» — массив {x0, y0, x1, y1} в метрах (начало на контуре, конец в массиве)
 manualAnchorsLong: [],        // Анкеры «Разреза» — массив {x0, y0, x1, y1} в метрах
     manualDimsSection: [],
     manualDimsLong: [],
};

export let prevWarningsCount = 0;
export function setPrevWarningsCount(n) { prevWarningsCount = n; }