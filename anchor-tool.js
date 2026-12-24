/* ============================================================================
   anchor-tool.js — ручная рисовка анкеров (простой, изолированный)
   - кнопка «Анкер» → режим → клик начала (только магнит к контуру) →
     клик в массив (свободный) → анкер, автосброс.
   - рисуется толстой линией + плитка с гайкой на конце (в массиве).
   - раздельно по режимам (сечение / разрез).
   - отмена — через существующую кнопку.
   ========================================================================== */
import { state, $ } from './state.js';

let isActive = false;       // активен ли режим
let startPoint = null;      // точка начала (на контуре), метры модели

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

/* ===== массив анкеров ТЕКУЩЕГО режима ===== */
function activeAnchors() {
    const long = (state.viewMode === 'longitudinal');
    if (long) { if (!Array.isArray(state.manualAnchorsLong)) state.manualAnchorsLong = []; return state.manualAnchorsLong; }
    if (!Array.isArray(state.manualAnchorsSection)) state.manualAnchorsSection = [];
    return state.manualAnchorsSection;
}

/* ===== магнит: ближайшая точка на контуре (видимой границе) =====
   Возвращает {x,y} в метрах или null (если курсор далеко от контура). */
function snapToContour(pos, radiusPx = 12) {
    const union = (state.viewMode === 'longitudinal') ? state.unionLongPoly : state.unionPoly;

    // ===== 1) Есть ручной контур (union) — магнит к его рёбрам =====
    if (Array.isArray(union) && union.length >= 3) {
        let best = null, bestDist = Infinity;
        for (let i = 0; i < union.length; i++) {
            const a = union[i], b = union[(i + 1) % union.length];
            const dx = b.x - a.x, dy = b.y - a.y;
            const l2 = dx * dx + dy * dy;
            let u = (l2 === 0) ? 0 : ((pos.x - a.x) * dx + (pos.y - a.y) * dy) / l2;
            u = Math.max(0, Math.min(1, u));
            const px = a.x + u * dx, py = a.y + u * dy;
            const d = Math.hypot(pos.x - px, pos.y - py);
            if (d < bestDist) { bestDist = d; best = { x: px, y: py }; }
        }
        if (best && bestDist * state.lastScale <= radiusPx) return best;
        return null;
    }

    // ===== 2) Контура нет — магнит к базовой геометрии =====
    const B = state.B, H = state.H;
    const hw = B / 2;
    const hWall = H - (state.arch === 'semi' ? hw : (state.arch === 'v3' ? B / 3 : B / 4));

    let best = null, bestDist = Infinity;
    const distToSeg = (p, a, b) => {
        const dx = b.x - a.x, dy = b.y - a.y;
        const l2 = dx * dx + dy * dy;
        let u = (l2 === 0) ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
        u = Math.max(0, Math.min(1, u));
        const qx = a.x + u * dx, qy = a.y + u * dy;
        return { dist: Math.hypot(p.x - qx, p.y - qy), point: { x: qx, y: qy } };
    };

    if (state.viewMode === 'longitudinal') {
        // Разрез: почва, кровля, забой
        const L_m = (typeof state.lastLongL === 'number' && state.lastLongL > 0) ? state.lastLongL : 0;
        const segs = [
            { a: { x: -0.5, y: 0 },   b: { x: L_m, y: 0 } },
            { a: { x: -0.5, y: H },   b: { x: L_m, y: H } },
            { a: { x: L_m, y: 0 },    b: { x: L_m, y: H } }
        ];
        segs.forEach(s => {
            const r = distToSeg(pos, s.a, s.b);
            if (r.dist < bestDist) { bestDist = r.dist; best = r.point; }
        });
    } else {
        // Сечение: почва, бока, свод
        let r = distToSeg(pos, { x: -hw, y: 0 }, { x: hw, y: 0 });
        if (r.dist < bestDist) { bestDist = r.dist; best = r.point; }
        r = distToSeg(pos, { x: -hw, y: 0 }, { x: -hw, y: hWall });
        if (r.dist < bestDist) { bestDist = r.dist; best = r.point; }
        r = distToSeg(pos, { x: hw, y: 0 }, { x: hw, y: hWall });
        if (r.dist < bestDist) { bestDist = r.dist; best = r.point; }

        if (state.arch === 'semi') {
            // Полуциркульный свод: дуга радиуса hw с центром (0, hWall)
            if (pos.y > hWall) {
                const dc = Math.hypot(pos.x, pos.y - hWall);
                const diffR = Math.abs(dc - hw);
                if (diffR < bestDist) {
                    const ang = Math.atan2(pos.y - hWall, pos.x);
                    best = { x: hw * Math.cos(ang), y: hWall + hw * Math.sin(ang) };
                    bestDist = diffR;
                }
            }
        } else {
            // Коробовый (v3/v4): малые дуги + большая.
            const Rm = (state.arch === 'v3') ? 0.261 * B : 0.173 * B;
            const Rb = (state.arch === 'v3') ? 0.692 * B : 0.905 * B;
            const cx_m = hw - Rm;
            const diffRad = Rb - Rm;
            let yCb_m = hWall;
            if (diffRad > 0 && Math.abs(cx_m) < diffRad) {
                yCb_m = hWall - Math.sqrt(diffRad * diffRad - cx_m * cx_m);
            }
            const x_j = cx_m * Rb / (Rb - Rm);
            const y_j = yCb_m + (hWall - yCb_m) * Rb / (Rb - Rm);
            const psi_j = Math.atan2(y_j - hWall, x_j - cx_m);
            const phi_j = Math.atan2(y_j - yCb_m, x_j);

            const distToArcSector = (cx, cy, R, a0, a1) => {
                const dx = pos.x - cx, dy = pos.y - cy;
                const distC = Math.hypot(dx, dy) || 1;
                let ang = Math.atan2(dy, dx);
                if (a1 < a0) { const t = a0; a0 = a1; a1 = t; }
                while (ang < a0 - Math.PI) ang += 2 * Math.PI;
                while (ang > a0 + Math.PI) ang -= 2 * Math.PI;
                let sa;
                if (ang < a0) sa = a0;
                else if (ang > a1) sa = a1;
                else sa = ang;
                const sp = { x: cx + R * Math.cos(sa), y: cy + R * Math.sin(sa) };
                return { dist: Math.hypot(pos.x - sp.x, pos.y - sp.y), point: sp };
            };

            const arcs = [
                { cx: cx_m,  cy: hWall, R: Rm, a0: 0,               a1: psi_j },
                { cx: -cx_m, cy: hWall, R: Rm, a0: Math.PI - psi_j, a1: Math.PI },
                { cx: 0,     cy: yCb_m, R: Rb, a0: phi_j,           a1: Math.PI - phi_j }
            ];
            for (const a of arcs) {
                const res = distToArcSector(a.cx, a.cy, a.R, a.a0, a.a1);
                if (res.dist < bestDist) { bestDist = res.dist; best = res.point; }
            }
        }
    }

    if (best && bestDist * state.lastScale <= radiusPx) return best;
    return null;
}

/* ===== клик по канвасу ===== */
function handleClick(e) {
    if (!isActive) return;
    if (e.button !== 0) return;
    const pos = screenToModel(e.clientX, e.clientY);
    if (!pos) return;
        console.log('ANCHOR CLICK: active=' + isActive, 'startPoint=' + (startPoint ? 'set' : 'null'), 'pos=' + JSON.stringify(pos));

    if (!startPoint) {
        // 1) Начало — только по магниту (на контуре)
        const snapped = snapToContour(pos);
        console.log('ANCHOR SNAP:', JSON.stringify(snapped));
        if (!snapped) return;            // не на контуре — игнорируем
        startPoint = snapped;
        drawPreview(pos);                // предпросмотр (линия от начала к курсору)
    } else {
        // 2) Конец — свободный клик (в массиве) — завершаем анкер
        if (Math.hypot(pos.x - startPoint.x, pos.y - startPoint.y) < 0.05) return;  // слишком близко
        activeAnchors().push({ x0: startPoint.x, y0: startPoint.y, x1: pos.x, y1: pos.y });
        startPoint = null;
        clearPreview();
        deactivate();                    // автосброс
        document.dispatchEvent(new CustomEvent('anchor:changed'));
    }
}

/* ===== предпросмотр (линия от начала к курсору) ===== */
function drawPreview(pos) {
    const svg = $('svg-canvas');
    if (!svg) return;
    clearPreview();
    if (!startPoint) return;

    const m2s = (mx, my) => ({
        x: state.lastOffsetX + (mx - state.lastMinX) * state.lastScale,
        y: state.lastOffsetY + (state.lastMaxY - my) * state.lastScale
    });
    const a = m2s(startPoint.x, startPoint.y);
    const b = m2s(pos.x, pos.y);

    const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    layer.id = 'anchor-draft-layer';
    layer.style.pointerEvents = 'none';

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', a.x); line.setAttribute('y1', a.y);
    line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
    line.setAttribute('stroke', '#f59e0b');        // янтарь (предпросмотр)
    line.setAttribute('stroke-width', '3');
    line.setAttribute('stroke-dasharray', '5 4');
    line.setAttribute('stroke-linecap', 'round');
    layer.appendChild(line);
    svg.appendChild(layer);
}

function clearPreview() {
    const svg = $('svg-canvas');
    if (!svg) return;
    const layer = svg.querySelector('#anchor-draft-layer');
    if (layer) layer.remove();
}

/* ===== индикатор магнита (синий круг) ===== */
function renderSnapIndicator(target) {
    const svg = $('svg-canvas');
    if (!svg) return;
    let old = svg.querySelector('#anchor-snap-indicator');
    if (old) old.remove();
    if (!target || !isActive) return;
    const s = {
        x: state.lastOffsetX + (target.x - state.lastMinX) * state.lastScale,
        y: state.lastOffsetY + (state.lastMaxY - target.y) * state.lastScale
    };
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.id = 'anchor-snap-indicator';
    circle.setAttribute('cx', s.x);
    circle.setAttribute('cy', s.y);
    circle.setAttribute('r', 6);
    circle.setAttribute('fill', 'transparent');
    circle.setAttribute('stroke', '#2563eb');   // синий (как в контуре)
    circle.setAttribute('stroke-width', '2');
    circle.style.pointerEvents = 'none';
    svg.appendChild(circle);
}

function handleMouseMove(e) {
    if (!isActive) return;
    const pos = screenToModel(e.clientX, e.clientY);
    if (!pos) return;

    // индикатор магнита (круг) — всегда при движении в режиме
    const snapped = snapToContour(pos);
    renderSnapIndicator(snapped);

    // предпросмотр (линия) — только если startPoint задан
    if (startPoint) drawPreview(pos);
}

function handleKeyDown(e) {
    if (!isActive) return;
    if (e.key === 'Escape') {
        startPoint = null;
        clearPreview();
        deactivate();
    }
}

/* ===== активация / деактивация ===== */
function activate() {
    isActive = true;
    startPoint = null;
    const svg = $('svg-canvas');
    if (svg) svg.style.cursor = 'crosshair';
    const btn = document.getElementById('btn-anchor-toggle');
    if (btn) btn.classList.add('active');
}

function deactivate() {
    isActive = false;
    startPoint = null;
    clearPreview();
        const svg = $('svg-canvas');
        if (svg) { const ind = svg.querySelector('#anchor-snap-indicator'); if (ind) ind.remove(); }
    const btn = document.getElementById('btn-anchor-toggle');
    if (btn) btn.classList.remove('active');
}

/* ===== переключатель (по кнопке) ===== */
export function toggleAnchorMode() {
    if (isActive) deactivate(); else activate();
}
/* ===== принудительное выключение (для взаимоисключения кнопок) ===== */
export function deactivateAnchorMode() {
    if (isActive) deactivate();
}

/* ===== активен ли режим анкера (для взаимоисключения) ===== */
export function isAnchorActive() {
    return isActive;
}
/* ===== отмена последнего анкера текущего режима ===== */
export function undoLastAnchor() {
    const arr = activeAnchors();
    if (!arr.length) return false;
    arr.pop();
    document.dispatchEvent(new CustomEvent('anchor:changed'));
    return true;
}

/* ===== отрисовка анкеров ТЕКУЩЕГО режима (после drawSVG) =====
   Толстая линия (стержень) + плитка с гайкой на конце (в массиве).
   Позиция — в метрах модели → через state.last*. */
export function renderAnchorsOverlay() {
    const svg = $('svg-canvas');
    if (!svg) return;

    let layer = svg.querySelector('#manual-anchors-layer');
    if (layer) layer.remove();

    const arr = activeAnchors();
    if (!arr.length) return;

    const m2s = (mx, my) => ({
        x: state.lastOffsetX + (mx - state.lastMinX) * state.lastScale,
        y: state.lastOffsetY + (state.lastMaxY - my) * state.lastScale
    });

    layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    layer.id = 'manual-anchors-layer';
    layer.style.pointerEvents = 'none';

            arr.forEach(a => {
                const p0 = m2s(a.x0, a.y0);     // начало (на контуре) = оголовок
                const p1 = m2s(a.x1, a.y1);     // конец (в массиве) = остриё

                const dx = p1.x - p0.x, dy = p1.y - p0.y;
                const len = Math.hypot(dx, dy) || 1;
                const ux = dx / len, uy = dy / len;       // единичный вектор (контур → массив)
                const nx = -uy, ny = ux;                   // нормаль

                const ROD_COLOR = '#2563eb';               // синий цвет анкера — менять здесь
                const ROD_W = 4;                           // толщина стержня, px — менять здесь
                const TIP_LEN = 20;                         // торчащий кончик анкера (в массиве), px — менять здесь

                // ===== ПЛИТА (на контуре, со стороны выработки) =====
                // Поперечная черта шириной 0.2 м, толщиной 4 px, отступ от контура внутрь на 10 px.
                // Пересекает стержень (крест) — без гайки.
                const PLATE_W_M = 0.2;                     // ширина плиты, м — менять здесь
                const PLATE_W_PX = PLATE_W_M * state.lastScale;
                const PLATE_THICK_PX = 2;                  // толщина плиты, px — менять здесь
                const PLATE_OFFSET_PX = 6;                // отступ от контура внутрь выработки, px — менять здесь

                const plateCX = p0.x - ux * PLATE_OFFSET_PX;
                const plateCY = p0.y - uy * PLATE_OFFSET_PX;

                const plate = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                plate.setAttribute('x1', plateCX - nx * (PLATE_W_PX / 2));
                plate.setAttribute('y1', plateCY - ny * (PLATE_W_PX / 2));
                plate.setAttribute('x2', plateCX + nx * (PLATE_W_PX / 2));
                plate.setAttribute('y2', plateCY + ny * (PLATE_W_PX / 2));
                plate.setAttribute('stroke', ROD_COLOR);
                plate.setAttribute('stroke-width', PLATE_THICK_PX);
                plate.setAttribute('stroke-linecap', 'butt');
                layer.appendChild(plate);

                        // ===== СТЕРЖЕНЬ (от плиты — через плиту — в массив) =====
                        // Начало стержня — чуть ЗА плитой (внутрь выработки), чтобы стержень пересёк плиту (крест).
                        const rodStartX = plateCX - ux * 4;     // на 4 px за плитой (внутрь выработки)
                        const rodStartY = plateCY - uy * 4;
                        const rod = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                        rod.setAttribute('x1', rodStartX); rod.setAttribute('y1', rodStartY);
                        rod.setAttribute('x2', p1.x); rod.setAttribute('y2', p1.y);
                        rod.setAttribute('stroke', ROD_COLOR);
                        rod.setAttribute('stroke-width', ROD_W);
                        rod.setAttribute('stroke-linecap', 'round');
                        layer.appendChild(rod);

                // ===== ТОРЧАЩИЙ КОНЧИК (в массиве, на p1) — 5 px =====
                const tipBaseX = p1.x - ux * TIP_LEN;
                const tipBaseY = p1.y - uy * TIP_LEN;
                const halfW = ROD_W / 2;
                const tip = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
                tip.setAttribute('points',
                    `${tipBaseX + nx * halfW},${tipBaseY + ny * halfW} ` +
                    `${p1.x},${p1.y} ` +
                    `${tipBaseX - nx * halfW},${tipBaseY - ny * halfW}`);
                tip.setAttribute('fill', ROD_COLOR);
                layer.appendChild(tip);
            });

    svg.appendChild(layer);
}

/* ===== инициализация (один раз при старте) ===== */
export function initAnchorTool() {
    const svg = $('svg-canvas');
    if (!svg) return;
    svg.addEventListener('click', handleClick);
    svg.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('keydown', handleKeyDown);
}