/* ============================================================================
   ИНСТРУМЕНТ «РАЗМЕР» — отдельный файл (по образцу contour-tool.js)
   Логика:
     • активируется кнопкой #btn-dim-toggle;
     • клик по контуру (магнит) — первая точка;
     • второй клик по контуру (магнит) — вторая точка;
     • между точками рисуется размерная линия (выносные + линия со стрелками + подпись «X,XX м»);
     • после второй точки инструмент ВЫКЛЮЧАЕТСЯ;
     • размер сохраняется в state.manualDimsSection / state.manualDimsLong (в метрах модели);
     • показывается только в том режиме, где проставлен.
   ============================================================================ */

import { state } from './state.js';

/* ===================== КОНСТАНТЫ ОФОРМЛЕНИЯ (менять здесь) ===================== */
const DIM_COLOR        = '#0f766e';   // цвет размерной линии и стрелок
const DIM_LINE_W_PX    = 1.5;         // толщина линии размера, px
const DIM_EXT_W_PX     = 1.2;         // толщина выносных линий, px
const DIM_EXT_LEN_PX   = 10;          // длина выносной линии за точкой, px
const DIM_ARROW_LEN_PX = 8;           // длина стрелки, px
const DIM_ARROW_HALF_PX= 3;           // полуширина стрелки, px
const DIM_FONT_PX      = 14;          // размер подписи, px
const DIM_FONT_FAMILY  = 'sans-serif';
const DIM_LABEL_GAP_PX = 6;           // отступ подписи от линии, px
const COLOR_SNAP       = '#10b981';   // цвет индикатора магнита (как у контура)
const SNAP_RADIUS_PX   = 12;          // радиус магнита, px

/* ===================== СОСТОЯНИЕ ИНСТРУМЕНТА ===================== */
let isActive = false;
let draftPoints = [];        // до двух точек (в метрах модели)
let mousePosModel = null;
let pendingDim = null;       // { a, b, value } — после 2-го клика, ждём 3-й клик (место линии)
let pendingShiftPx = 0;      // смещение линии от отрезка по нормали, px (следует за курсором)

/* ===================== ДОСТУП К SVG И ПРЕОБРАЗОВАНИЯМ ===================== */
const $ = id => document.getElementById(id);

function svgEl() { return $('svg-canvas'); }

/** Экранные координаты → метры модели (по сохранённым last* из draw.js) */
function screenToModel(clientX, clientY) {
    const svg = svgEl();
    if (!svg || !(state.lastScale > 0)) return null;
    const rect = svg.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    return {
        x: (px - state.lastOffsetX) / state.lastScale + state.lastMinX,
        y: state.lastMaxY - (py - state.lastOffsetY) / state.lastScale
    };
}

/** Метры модели → экранные координаты */
function modelToScreen(mx, my) {
    if (!(state.lastScale > 0)) return { x: 0, y: 0 };
    return {
        x: state.lastOffsetX + (mx - state.lastMinX) * state.lastScale,
        y: state.lastOffsetY + (state.lastMaxY - my) * state.lastScale
    };
}

/* ===================== МАГНИТ К КОНТУРУ ===================== */
function distToSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return { dist: Math.hypot(p.x - a.x, p.y - a.y), point: { x: a.x, y: a.y } };
    let u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
    u = Math.max(0, Math.min(1, u));
    const projX = a.x + u * dx, projY = a.y + u * dy;
    return { dist: Math.hypot(p.x - projX, p.y - projY), point: { x: projX, y: projY } };
}

/** Ищет ближайшую точку на контуре (union в сечении; кровля/почва/забой в разрезе) */
function findSnapTarget(pos) {
    if (!pos) return null;
    let bestDistPx = Infinity, bestPoint = null;

    const consider = (a, b, radiusPx) => {
        const r = distToSegment(pos, a, b);
        const dpx = r.dist * state.lastScale;
        if (dpx < radiusPx && dpx < bestDistPx) { bestDistPx = dpx; bestPoint = r.point; }
    };

    const isLong = (state.viewMode === 'longitudinal');

    // --- Разрез: union-контур «Разреза» или три линии (кровля/почва/забой) ---
    if (isLong) {
        const ul = state.unionLongPoly;
        if (Array.isArray(ul) && ul.length >= 3) {
            for (let i = 0; i < ul.length; i++) consider(ul[i], ul[(i + 1) % ul.length], SNAP_RADIUS_PX);
            return bestPoint ? { point: bestPoint } : null;
        }
        const H_m = state.H;
        const L_m = (typeof state.lastLongL === 'number' && state.lastLongL > 0) ? state.lastLongL : 0;
        const xLeft_m = -0.5;   // левый обрыв кровли (LG_TAIL_M = 0.5 в draw.js)
        consider({ x: xLeft_m, y: 0 },   { x: L_m, y: 0 },   SNAP_RADIUS_PX); // почва
        consider({ x: xLeft_m, y: H_m }, { x: L_m, y: H_m }, SNAP_RADIUS_PX); // кровля
        consider({ x: L_m, y: 0 },       { x: L_m, y: H_m }, SNAP_RADIUS_PX); // забой
        return bestPoint ? { point: bestPoint } : null;
    }

    // --- Сечение: union-контур (если есть) ---
    const up = state.unionPoly;
    if (Array.isArray(up) && up.length >= 3) {
        for (let i = 0; i < up.length; i++) consider(up[i], up[(i + 1) % up.length], SNAP_RADIUS_PX);
        return bestPoint ? { point: bestPoint } : null;
    }

    // --- Сечение без ручных контуров: базовая геометрия (почва, бока, свод) ---
    const hw = state.B / 2;
    const hWall = state.H - (state.arch === 'semi' ? hw : (state.arch === 'v3' ? state.B / 3 : state.B / 4));
    consider({ x: -hw, y: 0 }, { x: hw, y: 0 }, SNAP_RADIUS_PX);        // почва
    consider({ x: -hw, y: 0 }, { x: -hw, y: hWall }, SNAP_RADIUS_PX);   // левый бок
    consider({ x: hw, y: 0 },  { x: hw, y: hWall },  SNAP_RADIUS_PX);   // правый бок
    // Свод — по дугам (полуцирк / коробовый) — проверяем расстояние до дуги
    const archCheck = () => {
        if (state.arch === 'semi') {
            if (pos.y > hWall) {
                const dc = Math.hypot(pos.x, pos.y - hWall);
                const diff = Math.abs(dc - hw) * state.lastScale;
                if (diff < SNAP_RADIUS_PX && diff < bestDistPx) {
                    const ang = Math.atan2(pos.y - hWall, pos.x);
                    const pt = { x: hw * Math.cos(ang), y: hWall + hw * Math.sin(ang) };
                    if (pt.y >= hWall) { bestDistPx = diff; bestPoint = pt; }
                }
            }
            return;
        }
        // Коробовый свод: проверяем три дуги (по аналогии с contour-tool)
        const Rm = (state.arch === 'v3') ? 0.261 * state.B : 0.173 * state.B;
        const Rb = (state.arch === 'v3') ? 0.692 * state.B : 0.905 * state.B;
        const cx_m = hw - Rm, diffRad = Rb - Rm;
        let yCb_m = hWall;
        if (diffRad > 0 && Math.abs(cx_m) < diffRad) yCb_m = hWall - Math.sqrt(diffRad * diffRad - cx_m * cx_m);
        const x_j = cx_m * Rb / (Rb - Rm);
        const y_j = yCb_m + (hWall - yCb_m) * Rb / (Rb - Rm);
        const psi_j = Math.atan2(y_j - hWall, x_j - cx_m);
        const phi_j = Math.atan2(x_j, y_j - yCb_m);

        const distArc = (cx, cy, R, a0, a1) => {
            const dx = pos.x - cx, dy = pos.y - cy;
            let ang = Math.atan2(dy, dx);
            if (a1 < a0) { const t = a0; a0 = a1; a1 = t; }
            while (ang < a0 - Math.PI) ang += 2 * Math.PI;
            while (ang > a0 + Math.PI) ang -= 2 * Math.PI;
            const sa = (ang < a0) ? a0 : (ang > a1) ? a1 : ang;
            const p = { x: cx + R * Math.cos(sa), y: cy + R * Math.sin(sa) };
            return { dist: Math.hypot(pos.x - p.x, pos.y - p.y), point: p };
        };
        const arcs = [
            { cx: cx_m,  cy: hWall, R: Rm, a0: 0,            a1: psi_j },
            { cx: -cx_m, cy: hWall, R: Rm, a0: Math.PI - psi_j, a1: Math.PI },
            { cx: 0,     cy: yCb_m, R: Rb, a0: phi_j,        a1: Math.PI - phi_j }
        ];
        for (const a of arcs) {
            const r = distArc(a.cx, a.cy, a.R, a.a0, a.a1);
            const dpx = r.dist * state.lastScale;
            if (dpx < SNAP_RADIUS_PX && dpx < bestDistPx) { bestDistPx = dpx; bestPoint = r.point; }
        }
    };
    archCheck();

    return bestPoint ? { point: bestPoint } : null;
}

/* ===================== СЛОИ И ОТРИСОВКА ===================== */
function ensureLayer(id) {
    const svg = svgEl();
    if (!svg) return null;
    let layer = svg.querySelector('#' + id);
    if (!layer) {
        layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        layer.id = id;
        svg.appendChild(layer);
    }
    return layer;
}

/** Индикатор магнита (зелёный круг) */
function renderSnapIndicator(target) {
    const svg = svgEl();
    if (!svg) return;
    const old = svg.querySelector('#dim-snap-indicator');
    if (old) old.remove();
    if (!target || !isActive) return;
    const scr = modelToScreen(target.point.x, target.point.y);
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.id = 'dim-snap-indicator';
    c.setAttribute('cx', scr.x); c.setAttribute('cy', scr.y);
    c.setAttribute('r', 6);
    c.setAttribute('fill', 'transparent');
    c.setAttribute('stroke', COLOR_SNAP);
    c.setAttribute('stroke-width', '2');
    c.style.pointerEvents = 'none';
    svg.appendChild(c);
}

/** Черновик: первая точка + живая линия к курсору */
/** Черновик: фаза 1 — первая точка + живая линия; фаза 3 — размерная линия следует за курсором */
function renderDraft() {
    const svg = svgEl();
    if (!svg || !isActive) return;
    const layer = ensureLayer('dim-draft-layer');
    if (!layer) return;
    layer.innerHTML = '';

    // Фаза 3: есть pendingDim — рисуем предпросмотр размерной линии со смещением
    if (pendingDim) {
        const preview = { a: pendingDim.a, b: pendingDim.b, value: pendingDim.value, shiftPx: pendingShiftPx };
        layer.appendChild(buildDimElements(preview));
        return;
    }

    // Фаза 1: первая точка поставлена, живая линия к магниту
    if (draftPoints.length === 0) return;

    const p0 = modelToScreen(draftPoints[0].x, draftPoints[0].y);
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', p0.x); c.setAttribute('cy', p0.y);
    c.setAttribute('r', 3.5); c.setAttribute('fill', DIM_COLOR);
    c.style.pointerEvents = 'none';
    layer.appendChild(c);

    if (mousePosModel) {
        const p1 = modelToScreen(mousePosModel.x, mousePosModel.y);
        const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        ln.setAttribute('x1', p0.x); ln.setAttribute('y1', p0.y);
        ln.setAttribute('x2', p1.x); ln.setAttribute('y2', p1.y);
        ln.setAttribute('stroke', DIM_COLOR);
        ln.setAttribute('stroke-width', '1');
        ln.setAttribute('stroke-dasharray', '5,5');
        ln.style.pointerEvents = 'none';
        layer.appendChild(ln);
    }
}

/** Строит SVG-элементы одного размера (выносные, линия со стрелками, подпись) */
function buildDimElements(dim) {
    // dim = { a: {x,y}, b: {x,y}, value: метры, shiftPx: смещение линии по нормали (px) }
    const A0 = modelToScreen(dim.a.x, dim.a.y);
    const B0 = modelToScreen(dim.b.x, dim.b.y);

    const dx = B0.x - A0.x, dy = B0.y - A0.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;      // единичный вектор вдоль размера
    const nx = -uy, ny = ux;                 // перпендикуляр

    // Смещение размерной линии от отрезка (пользователь выбрал кликом)
    const shift = (typeof dim.shiftPx === 'number') ? dim.shiftPx : 0;
    const A = { x: A0.x + nx * shift, y: A0.y + ny * shift };
    const B = { x: B0.x + nx * shift, y: B0.y + ny * shift };

    const frag = document.createDocumentFragment();

    // 0) Выносные линии от точек контура до линии размера (соединяют отрезок и смещённую линию)
    if (Math.abs(shift) > 0.5) {
        [[A0, A], [B0, B]].forEach(([P0, P1]) => {
            const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            l.setAttribute('x1', P0.x); l.setAttribute('y1', P0.y);
            l.setAttribute('x2', P1.x); l.setAttribute('y2', P1.y);
            l.setAttribute('stroke', DIM_COLOR);
            l.setAttribute('stroke-width', DIM_EXT_W_PX);
            l.style.pointerEvents = 'none';
            frag.appendChild(l);
        });
    }

    // 1) Выносные линии (короткие, перпендикулярно отрезку, за точками)
    [A, B].forEach(P => {
        const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        l.setAttribute('x1', P.x - nx * DIM_EXT_LEN_PX * 0.5);
        l.setAttribute('y1', P.y - ny * DIM_EXT_LEN_PX * 0.5);
        l.setAttribute('x2', P.x + nx * DIM_EXT_LEN_PX * 0.5);
        l.setAttribute('y2', P.y + ny * DIM_EXT_LEN_PX * 0.5);
        l.setAttribute('stroke', DIM_COLOR);
        l.setAttribute('stroke-width', DIM_EXT_W_PX);
        l.style.pointerEvents = 'none';
        frag.appendChild(l);
    });

    // 2) Основная линия (между точками)
    const main = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    main.setAttribute('x1', A.x); main.setAttribute('y1', A.y);
    main.setAttribute('x2', B.x); main.setAttribute('y2', B.y);
    main.setAttribute('stroke', DIM_COLOR);
    main.setAttribute('stroke-width', DIM_LINE_W_PX);
    main.style.pointerEvents = 'none';
    frag.appendChild(main);

    // 3) Стрелки на концах (закрашенные треугольники)
    const arrow = (P, dirX, dirY) => {
        // Остриё в P, основание — на DIM_ARROW_LEN_PX назад по dir
        const bx = P.x - dirX * DIM_ARROW_LEN_PX;
        const by = P.y - dirY * DIM_ARROW_LEN_PX;
        const p1x = bx + (-dirY) * DIM_ARROW_HALF_PX;
        const p1y = by + (dirX) * DIM_ARROW_HALF_PX;
        const p2x = bx - (-dirY) * DIM_ARROW_HALF_PX;
        const p2y = by - (dirX) * DIM_ARROW_HALF_PX;
        const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        poly.setAttribute('points', `${P.x},${P.y} ${p1x},${p1y} ${p2x},${p2y}`);
        poly.setAttribute('fill', DIM_COLOR);
        poly.style.pointerEvents = 'none';
        frag.appendChild(poly);
    };
    arrow(A, -ux, -uy);   // стрелка на A смотрит наружу (в сторону -u)
    arrow(B,  ux,  uy);   // стрелка на B смотрит наружу (в сторону +u)

        // 4) Подпись по центру линии (с ореолом для читаемости)
        //    Для горизонтального размера подпись ставится НАД линией (по центру),
        //    а не сдвигается к низу. Смещение — по нормали от линии, но baseline = middle,
        //    поэтому текст центрируется относительно линии.
        const midX = (A.x + B.x) / 2, midY = (A.y + B.y) / 2;
        const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        txt.setAttribute('x', midX);
        txt.setAttribute('y', midY);
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('dominant-baseline', 'central');
    txt.setAttribute('font-family', DIM_FONT_FAMILY);
    txt.setAttribute('font-size', DIM_FONT_PX);
    txt.setAttribute('fill', DIM_COLOR);
    txt.setAttribute('stroke', '#ffffff');
    txt.setAttribute('stroke-width', '3');
    txt.setAttribute('paint-order', 'stroke');
    txt.style.pointerEvents = 'none';
    txt.textContent = `${dim.value.toFixed(2).replace('.', ',')} м`;
    frag.appendChild(txt);

    return frag;
}

/** Слой финальных размеров текущего режима. Вызывается на draw:rendered и после добавления. */
export function renderDimOverlay() {
    const svg = svgEl();
    if (!svg) return;
    const layer = ensureLayer('dim-overlay-layer');
    if (!layer) return;
    layer.innerHTML = '';

    const isLong = (state.viewMode === 'longitudinal');
    const dims = isLong
        ? (Array.isArray(state.manualDimsLong) ? state.manualDimsLong : [])
        : (Array.isArray(state.manualDimsSection) ? state.manualDimsSection : []);

    dims.forEach(d => layer.appendChild(buildDimElements(d)));
}

/* ===================== УПРАВЛЕНИЕ РЕЖИМОМ ===================== */
export function isDimModeActive() { return isActive; }

export function activateDimMode() {
    isActive = true;
    draftPoints = [];
    mousePosModel = null;
    const btn = $('btn-dim-toggle');
    if (btn) btn.classList.add('active');
    svgEl()?.style.setProperty('cursor', 'crosshair');
}

export function deactivateDimMode() {
    isActive = false;
    draftPoints = [];
    mousePosModel = null;
    pendingDim = null;
    pendingShiftPx = 0;
    const btn = $('btn-dim-toggle');
    if (btn) btn.classList.remove('active');
    // Убрать черновик и индикатор
    const svg = svgEl();
    if (svg) {
        svg.querySelector('#dim-draft-layer')?.remove();
        svg.querySelector('#dim-snap-indicator')?.remove();
    }
    svgEl()?.style.removeProperty('cursor');
}

export function toggleDimMode() {
    if (isActive) deactivateDimMode(); else activateDimMode();
}

/* ===================== ОБРАБОТЧИКИ СОБЫТИЙ ===================== */
function onMouseMove(e) {
    if (!isActive) return;
    const pos = screenToModel(e.clientX, e.clientY);
    if (!pos) return;

    // Фаза 3: размерная линия следует за курсором (смещение по нормали к отрезку)
    if (pendingDim) {
        const A = modelToScreen(pendingDim.a.x, pendingDim.a.y);
        const B = modelToScreen(pendingDim.b.x, pendingDim.b.y);
        const dx = B.x - A.x, dy = B.y - A.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;          // нормаль к отрезку (px)

        // Курсор в экранных px
        const svg = svgEl();
        const rect = svg.getBoundingClientRect();
        const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
        // Проекция (курсор − середина отрезка) на нормаль = нужное смещение
        const midX = (A.x + B.x) / 2, midY = (A.y + B.y) / 2;
        pendingShiftPx = (cx - midX) * nx + (cy - midY) * ny;

        renderSnapIndicator(null);
        renderDraft();
        return;
    }

        // Фаза 1: магнит к контуру; если не сработал — линия тянется к курсору как есть
        const target = findSnapTarget(pos);
        mousePosModel = target ? target.point : pos;
        renderSnapIndicator(target);
        renderDraft();
}

function onClick(e) {
    if (!isActive) return;
    if (e.button !== 0) return;

    // Фаза 3: третий клик — фиксируем место прорисовки размерной линии
    if (pendingDim) {
        const dim = {
            a: pendingDim.a,
            b: pendingDim.b,
            value: pendingDim.value,
            shiftPx: pendingShiftPx
        };
        const isLong = (state.viewMode === 'longitudinal');
        if (isLong) {
            if (!Array.isArray(state.manualDimsLong)) state.manualDimsLong = [];
            state.manualDimsLong.push(dim);
        } else {
            if (!Array.isArray(state.manualDimsSection)) state.manualDimsSection = [];
            state.manualDimsSection.push(dim);
        }

        pendingDim = null;
        pendingShiftPx = 0;
        renderDimOverlay();
        deactivateDimMode();   // обнуление команды
        return;
    }

        const pos = screenToModel(e.clientX, e.clientY);
        if (!pos) return;
        const target = findSnapTarget(pos);
        // Если магнит сработал — берём точку на контуре; иначе — точку клика как есть
        const pt = target ? target.point : pos;

        if (draftPoints.length === 0) {
            // Первая точка
            draftPoints.push({ x: pt.x, y: pt.y });
            renderDraft();
            return;
        }

        // Вторая точка — переходим в фазу выбора смещения (линия следует за курсором)
        const a = draftPoints[0];
        const b = { x: pt.x, y: pt.y };
    const value = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(value > 1e-6)) { deactivateDimMode(); return; }

    pendingDim = { a, b, value };
    pendingShiftPx = 0;
    renderDraft();
}

function onKeyDown(e) {
    if (!isActive) return;
    if (e.key === 'Escape') deactivateDimMode();
}

/* ===================== ИНИЦИАЛИЗАЦИЯ ===================== */
export function initDimTool() {
    const svg = svgEl();
    if (!svg) return;
    svg.addEventListener('mousemove', onMouseMove);
    svg.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeyDown);

    // После любой перерисовки чертежа восстанавливаем слой размеров
    document.addEventListener('draw:rendered', () => {
        renderDimOverlay();
        // если инструмент активен — перерисовать черновик (drawSVG стёр DOM-слой)
        if (isActive) { ensureLayer('dim-draft-layer'); renderDraft(); }
    });
}

/** Удаляет последний размер текущего режима. Возвращает true, если что-то удалил. */
export function undoLastDim() {
    const isLong = (state.viewMode === 'longitudinal');
    const arr = isLong
        ? (Array.isArray(state.manualDimsLong) ? state.manualDimsLong : null)
        : (Array.isArray(state.manualDimsSection) ? state.manualDimsSection : null);
    if (!arr || arr.length === 0) return false;
    arr.pop();
    renderDimOverlay();
    return true;
}