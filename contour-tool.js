import { state, $ } from './state.js';

/* ============================================================================
   ИНСТРУМЕНТ «ПРОИЗВОЛЬНЫЙ КОНТУР»

   ЛОГИКА:
   1. Клик по кнопке -> Активация режима (курсор crosshair).
   2. Магнит ловит точки базового контура тоннеля ИЛИ уже нарисованного ручного контура.
   3. Старт: Клик по магниту (зеленая точка) -> фиксирует начало полигона.
   4. Изломы: Клики в свободном пространстве -> добавляют вершины ломаной линии.
   5. Финиш: Клик по магниту -> замыкает полигон и сохраняет его в state.mergedContour.
   6. Отмена: Esc или повторный клик по кнопке.
============================================================================ */

// --- КОНФИГУРАЦИЯ ---
const SNAP_RADIUS_PX = 12;        // Радиус захвата магнита к БАЗОВОЙ геометрии (почва/бока/свод), px — менять здесь
const SNAP_RADIUS_MANUAL_PX = 5;  // Радиус захвата магнита к РУЧНОМУ контуру (к его рёбрам), px — менять здесь
const MIN_DIST_M = 0.15;        // Минимальное расстояние между точками излома (метры модели)
const COLOR_ACTIVE = '#b91c1c'; // Цвет линии рисования (красный)
const COLOR_SNAP = '#1d4ed8';   // Цвет индикатора магнита (синий)

// --- ЛОКАЛЬНОЕ СОСТОЯНИЕ МОДУЛЯ ---
let isActive = false;           // Включен ли инструмент сейчас
let draftPoints = [];           // Массив точек текущего эскиза [{x, y}] в метрах
let mousePosModel = null;       // Текущая позиция мыши в метрах (для превью)

/* ===================== УТИЛИТЫ ПЕРЕСЧЕТА КООРДИНАТ ===================== */

/**
 * Переводит экранные координаты мыши (clientX/Y) в метры модели.
 * Использует глобальные переменные масштаба из state.lastScale...
 */
function screenToModel(clientX, clientY) {
    const svg = $('svg-canvas');
    if (!svg || state.lastScale <= 0) return null;

    const rect = svg.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;

    // Обратная формула преобразования из draw.js:
    // X_screen = offsetX + (X_model - minX) * scale
    // Y_screen = offsetY + (maxY - Y_model) * scale

    const modelX = (px - state.lastOffsetX) / state.lastScale + state.lastMinX;
    const modelY = state.lastMaxY - (py - state.lastOffsetY) / state.lastScale;

    return { x: modelX, y: modelY };
}

/**
 * Переводит метры модели обратно в пиксели SVG для отрисовки элементов.
 */
function modelToScreen(mx, my) {
    if (state.lastScale <= 0) return { x: 0, y: 0 };

    const sx = state.lastOffsetX + (mx - state.lastMinX) * state.lastScale;
    const sy = state.lastOffsetY + (state.lastMaxY - my) * state.lastScale;

    return { x: sx, y: sy };
}

/* ===================== ЛОГИКА МАГНИТОВ ===================== */

/**
 * Ищет ближайшую "привязываемую" точку.
 * 1. Точки уже сохраненного ручного контура (state.mergedContour).
 * 2. Геометрические углы базового тоннеля (стены/почва/кровля).
 * Возвращает объект {point} или null.
 */
/**
 * Ищет ближайшую "привязываемую" точку.
 * 1. Точки/отрезки уже сохраненного ручного контура (state.mergedContour).
 * 2. Геометрические элементы базового тоннеля (почва, бока, свод).
 * Возвращает объект {point} или null.
 */
/**
 * Возвращает контур ТЕКУЩЕГО режима вида (section / long).
 * Контур «Сечения» в «Разрезе» не показывается и наоборот.
 */
/**
 * Возвращает МАССИВ контуров ТЕКУЩЕГО режима вида (section / long).
 * Контуры «Сечения» в «Разрезе» не показываются и наоборот.
 */
function getActiveContours() {
    const mode = (state.viewMode === 'longitudinal') ? 'long' : 'section';
    const arr = (mode === 'long') ? state.mergedContoursLong : state.mergedContoursSection;
    return Array.isArray(arr) ? arr : [];
}

function findSnapTarget(posMeters) {
    if (!posMeters) return null;

    let bestDistPx = Infinity;
    let bestCandidate = null;

    // Вспомогательная функция: расстояние от точки P до отрезка AB
    const distToSegment = (p, a, b) => {
        const dx = b.x - a.x, dy = b.y - a.y;
        const l2 = dx * dx + dy * dy;
        if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y); // Отрезок вырожден в точку

        let u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
        u = Math.max(0, Math.min(1, u)); // Проекция на отрезок

        const projX = a.x + u * dx;
        const projY = a.y + u * dy;

        return {
            dist: Math.hypot(p.x - projX, p.y - projY),
            point: { x: projX, y: projY }
        };
    };

    // 1. Магнит к ВИДИМОЙ границе:
    //    • если есть объединённый контур (state.unionPoly) — цепляемся к его рёбрам
    //      (это и есть чёрная линия контура выработки после объединения);
    //    • иначе — к рёбрам ручных контуров текущего режима (как раньше).
    //    Радиус для ручных/union-рёбер — SNAP_RADIUS_MANUAL_PX (меньше, «туже»).
    const unionPoly = (state.viewMode === 'longitudinal') ? null : state.unionPoly;
    if (Array.isArray(unionPoly) && unionPoly.length >= 3) {
        // Магнит к рёбрам union-полигона (видимая граница)
        for (let i = 0; i < unionPoly.length; i++) {
            const ptA = unionPoly[i];
            const ptB = unionPoly[(i + 1) % unionPoly.length];
            const res = distToSegment(posMeters, ptA, ptB);
            const distPx = res.dist * state.lastScale;
            if (distPx < SNAP_RADIUS_MANUAL_PX && distPx < bestDistPx) {
                bestDistPx = distPx;
                bestCandidate = res.point;
            }
        }
    } else {
        // Контуров нет — магнит к рёбрам ручных контуров текущего режима (как раньше)
        const activeContours = getActiveContours();
        if (activeContours.length > 0) {
            for (const contour of activeContours) {
                if (!Array.isArray(contour) || contour.length < 2) continue;
                for (let i = 0; i < contour.length; i++) {
                    const ptA = contour[i];
                    const ptB = contour[(i + 1) % contour.length];
                    const res = distToSegment(posMeters, ptA, ptB);
                    const distPx = res.dist * state.lastScale;
                    if (distPx < SNAP_RADIUS_MANUAL_PX && distPx < bestDistPx) {
                        bestDistPx = distPx;
                        bestCandidate = res.point;
                    }
                }
            }
        }
    }

        // 2. Проверяем базовую геометрию тоннеля

        /* ===== ВЕТКА «РАЗРЕЗ»: магнит только к кровле, почве и забою =====
           В разрезе контур выработки — это три прямые линии:
             • почва  — y = 0, от x = -LG_TAIL_M до x = L
             • кровля — y = H, от x = -LG_TAIL_M до x = L
             • забой  — x = L, от y = 0 до y = H
           Свод сечения здесь НЕ используется (иначе магнит «уезжает» под кровлю).
           Длину L берём из state.lastLongL (сохраняется в draw.js при отрисовке разреза). */
            if (state.viewMode === 'longitudinal') {
                // Магнит в разрезе:
                //  • если есть объединённый контур «Разреза» (state.unionLongPoly) — цепляемся к его рёбрам
                //    (видимая граница после union);
                //  • иначе — к трём линиям: кровля, почва, забой (как раньше).
                const unionLong = state.unionLongPoly;
                if (Array.isArray(unionLong) && unionLong.length >= 3) {
                    for (let i = 0; i < unionLong.length; i++) {
                        const ptA = unionLong[i];
                        const ptB = unionLong[(i + 1) % unionLong.length];
                        const res = distToSegment(posMeters, ptA, ptB);
                        const distPx = res.dist * state.lastScale;
                        if (distPx < SNAP_RADIUS_MANUAL_PX && distPx < bestDistPx) {
                            bestDistPx = distPx;
                            bestCandidate = res.point;
                        }
                    }
                    return bestCandidate ? { point: bestCandidate } : null;
                }

                // Контуров «Разреза» нет — три линии (как раньше)
                const H_m = state.H;
                const L_m = (typeof state.lastLongL === 'number' && state.lastLongL > 0) ? state.lastLongL : 0;
                const xLeft_m = -0.5;   // левый обрыв кровли (совпадает с LG_TAIL_M в draw.js)

                const segsLong = [
                    { a: { x: xLeft_m, y: 0 },     b: { x: L_m, y: 0 } },     // почва
                    { a: { x: xLeft_m, y: H_m },   b: { x: L_m, y: H_m } },   // кровля
                    { a: { x: L_m, y: 0 },         b: { x: L_m, y: H_m } }    // забой
                ];

                for (const seg of segsLong) {
                    if (seg.a.x === seg.b.x && seg.a.x === L_m && L_m <= 0) continue;
                    const res = distToSegment(posMeters, seg.a, seg.b);
                    const distPx = res.dist * state.lastScale;
                    if (distPx < SNAP_RADIUS_PX && distPx < bestDistPx) {
                        bestDistPx = distPx;
                        bestCandidate = res.point;
                    }
                }

                return bestCandidate ? { point: bestCandidate } : null;
            }

    const hw = state.B / 2;
    // Высота боковой стенки (до начала свода)
    const hWall = state.H - (state.arch === 'semi' ? hw : (state.arch === 'v3' ? state.B / 3 : state.B / 4));

    // Определяем тип свода для проверки дуги
    const isSemi = (state.arch === 'semi');
    const Rm_ratio = (state.arch === 'v3') ? 0.261 : 0.173; // Доля B для малых радиусов
    const Rb_ratio = (state.arch === 'v3') ? 0.692 : 0.905; // Доля B для больших радиусов

    const Rm = state.B * Rm_ratio;
    const Rb = state.B * Rb_ratio;

    // Координаты центров дуг коробового свода
    // Для полуциркуля: центр в (0, hWall), радиус hw
    // Для коробового: сложные пересечения.
    // Упрощенно используем основные границы: Почва, Бока, Кровля (центр).

    const candidatesBase = [];

    // А. Почва (отрезок от -hw до hw при y=0)
    candidatesBase.push({ type: 'seg', a: {x: -hw, y: 0}, b: {x: hw, y: 0} });

    // Б. Левый бок (отрезок от (-hw, 0) до (-hw, hWall))
    candidatesBase.push({ type: 'seg', a: {x: -hw, y: 0}, b: {x: -hw, y: hWall} });

    // В. Правый бок (отрезок от (hw, 0) до (hw, hWall))
    candidatesBase.push({ type: 'seg', a: {x: hw, y: 0}, b: {x: hw, y: hWall} });

    // Г. Свод (Дуга или линия)
    if (isSemi) {
        // Полуциркульный свод: дуга с центром (0, hWall) и радиусом hw
        // Проверяем расстояние до центра, если точка выше hWall
        if (posMeters.y > hWall) {
             const distCenter = Math.hypot(posMeters.x, posMeters.y - hWall);
             const radius = hw;
             // Если мышь близко к дуге (разница радиуса меньше порога в метрах)
             const diffR = Math.abs(distCenter - radius);
             const distPxDiff = diffR * state.lastScale;

             if (distPxDiff < SNAP_RADIUS_PX) {
                 // Вычисляем точку на дуге, ближайшую к курсору
                 const angle = Math.atan2(posMeters.y - hWall, posMeters.x);
                 const snapPt = {
                     x: radius * Math.cos(angle),
                     y: hWall + radius * Math.sin(angle)
                 };
                 // Проверка, что точка действительно на верхней половине дуги
                 if (snapPt.y >= hWall) {
                     if (distPxDiff < bestDistPx) {
                         bestDistPx = distPxDiff;
                         bestCandidate = snapPt;
                     }
                 }
             }
        }
    } else {
        // Коробовый свод (V3/V4): проверяем ТОЛЬКО видимые сектора дуг.
        // Точки стыка (x_j, y_j) считаем так же, как в calc.js / draw.js,
        // чтобы границы магнита совпадали с реальным контуром.

        const Rm = (state.arch === 'v3') ? 0.261 * state.B : 0.173 * state.B; // радиус малых дуг
        const Rb = (state.arch === 'v3') ? 0.692 * state.B : 0.905 * state.B; // радиус большой дуги

        const hw = state.B / 2;
        const hWall = state.H - (state.arch === 'v3' ? state.B / 3 : state.B / 4);

        // Центры и точки стыка — как в calc.js / draw.js
        const cx_m = hw - Rm;
        const diffRad = Rb - Rm;
        let yCb_m = hWall;
        if (diffRad > 0 && Math.abs(cx_m) < diffRad) {
            yCb_m = hWall - Math.sqrt(diffRad * diffRad - cx_m * cx_m);
        }
        const x_j = cx_m * Rb / (Rb - Rm);
        const y_j = yCb_m + (hWall - yCb_m) * Rb / (Rb - Rm);
        const psi_j = Math.atan2(y_j - hWall, x_j - cx_m);   // угол стыка малой дуги (от центра малой)
        const phi_j = Math.atan2(x_j, y_j - yCb_m);          // угол стыка большой дуги (от центра большой)

        /* Проверка расстояния до ВИДИМОГО сектора дуги.
           centerX/centerY — центр окружности; radius — радиус;
           a0, a1 — углы сектора в радианах (от оси +X, против часовой).
           Возвращает расстояние (в метрах) до ближайшей точки именно сектора,
           либо Infinity, если курсор далеко. */
        const distToArcSector = (centerX, centerY, radius, a0, a1) => {
            const dx = posMeters.x - centerX;
            const dy = posMeters.y - centerY;
            const distC = Math.hypot(dx, dy) || 1;

            // Угол курсора от центра, приводим к диапазону [a0, a1] с учётом перехода через ±PI
            let ang = Math.atan2(dy, dx);
            // нормализуем сектор: a0 <= a1
            if (a1 < a0) { const t = a0; a0 = a1; a1 = t; }

            // Приводим ang к [a0 - PI, a0 + PI], чтобы корректно сравнивать
            while (ang < a0 - Math.PI) ang += 2 * Math.PI;
            while (ang > a0 + Math.PI) ang -= 2 * Math.PI;

            let snappedAng;
            if (ang < a0) snappedAng = a0;
            else if (ang > a1) snappedAng = a1;
            else snappedAng = ang;

            // Точка на окружности в подобранном угле — это и есть ближайшая точка сектора
            const snapPt = {
                x: centerX + radius * Math.cos(snappedAng),
                y: centerY + radius * Math.sin(snappedAng)
            };
            return {
                dist: Math.hypot(posMeters.x - snapPt.x, posMeters.y - snapPt.y),
                point: snapPt
            };
        };

        /* Видимые сектора коробового свода:

           Малая ПРАВАЯ дуга: центр (cx_m, hWall), радиус Rm.
             Идёт от правой пяты (угол 0, точка (hw, hWall)) ВВЕРХ-ВЛЕВО до стыка.
             Угол стыка от центра малой дуги: psi_j (положительный, вверх-влево).
             Сектор: [0, psi_j].

           Малая ЛЕВАЯ дуга: центр (-cx_m, hWall), радиус Rm.
             Идёт от левой пяты (угол PI, точка (-hw, hWall)) ВВЕРХ-ВПРАВО до стыка.
             Угол стыка от центра малой: PI - psi_j.
             Сектор: [PI - psi_j, PI].

           Большая дуга: центр (0, yCb_m), радиус Rb.
             Идёт от левого стыка (угол PI - phi_j) до правого стыка (угол phi_j) по верхней части.
             Сектор: [phi_j, PI - phi_j]. */

        const arcs = [
            // правая малая
            { cx: cx_m,  cy: hWall, R: Rm, a0: 0,           a1: psi_j },
            // левая малая (углы от PI)
            { cx: -cx_m, cy: hWall, R: Rm, a0: Math.PI - psi_j, a1: Math.PI },
            // большая (верхняя часть между стыками)
            { cx: 0,     cy: yCb_m, R: Rb, a0: phi_j,       a1: Math.PI - phi_j }
        ];

        let bestArcDist = Infinity;
        let bestArcPoint = null;
        for (const a of arcs) {
            const r = distToArcSector(a.cx, a.cy, a.R, a.a0, a.a1);
            if (r.dist < bestArcDist) {
                bestArcDist = r.dist;
                bestArcPoint = r.point;
            }
        }

        const minArcDist = bestArcDist;
        if (isFinite(minArcDist) && minArcDist * state.lastScale < SNAP_RADIUS_PX) {
            if (minArcDist * state.lastScale < bestDistPx) {
                bestDistPx = minArcDist * state.lastScale;
                bestCandidate = bestArcPoint;
            }
        }
}
    // Обрабатываем список кандидатов базовой геометрии
    for (const cand of candidatesBase) {
        let distRes = null;

        if (cand.type === 'seg') {
            distRes = distToSegment(posMeters, cand.a, cand.b);
        } else if (cand.type === 'pt') {
            const d = Math.hypot(posMeters.x - cand.p.x, posMeters.y - cand.p.y);
            distRes = { dist: d, point: cand.p };
        }

        if (distRes) {
            const distPx = distRes.dist * state.lastScale;
            if (distPx < SNAP_RADIUS_PX && distPx < bestDistPx) {
                bestDistPx = distPx;
                bestCandidate = distRes.point;
            }
        }
    }

    return bestCandidate ? { point: bestCandidate } : null;
}

/* ===================== ОТРИСОВКА (DOM MANIPULATION) ===================== */

/**
 * Создает или очищает группу <g> для черновика.
 */
function getDraftLayer(svg) {
    let layer = svg.querySelector('#contour-draft-layer');
    if (!layer) {
        layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        layer.id = 'contour-draft-layer';
        svg.appendChild(layer);
    }
    layer.innerHTML = ''; // Очищаем старое содержимое
    return layer;
}

/**
 * Рисует текущий эскиз (ломаную линию + кружки узлов + живую линию к курсору).
 */
function renderDraft() {
    const svg = $('svg-canvas');
    if (!svg || !isActive) return;

    const layer = getDraftLayer(svg);

    if (draftPoints.length === 0) return;

    // 1. Строим путь основной части эскиза
    let d = '';
    draftPoints.forEach((pt, i) => {
        const scr = modelToScreen(pt.x, pt.y);
        if (i === 0) d += `M ${scr.x} ${scr.y} `;
        else d += `L ${scr.x} ${scr.y} `;
    });

    // 2. Если есть позиция мыши, добавляем "живую" линию к курсору
    if (mousePosModel) {
        const lastScr = modelToScreen(draftPoints[draftPoints.length - 1].x, draftPoints[draftPoints.length - 1].y);
        const curScr = modelToScreen(mousePosModel.x, mousePosModel.y);
        d += ` L ${curScr.x} ${curScr.y}`;
    }

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', COLOR_ACTIVE);
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-dasharray', '5,5');
    path.style.pointerEvents = 'none';
    layer.appendChild(path);

    // 3. Рисуем маленькие кружки в местах кликов (узлах)
    draftPoints.forEach(pt => {
        const scr = modelToScreen(pt.x, pt.y);
        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', scr.x);
        circle.setAttribute('cy', scr.y);
        circle.setAttribute('r', 3);
        circle.setAttribute('fill', COLOR_ACTIVE);
        circle.style.pointerEvents = 'none';
        layer.appendChild(circle);
    });
}

/**
 * Рисует индикатор магнита (зеленый круг), если мышь близко к целевой точке.
 */
function renderSnapIndicator(target) {
    const svg = $('svg-canvas');
    if (!svg) return;

    // Удаляем старый индикатор
    let oldInd = svg.querySelector('#contour-snap-indicator');
    if (oldInd) oldInd.remove();

    if (!target || !isActive) return;

    const scr = modelToScreen(target.point.x, target.point.y);
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.id = 'contour-snap-indicator';
    circle.setAttribute('cx', scr.x);
    circle.setAttribute('cy', scr.y);
    circle.setAttribute('r', 6);
    circle.setAttribute('fill', 'transparent');
    circle.setAttribute('stroke', COLOR_SNAP);
    circle.setAttribute('stroke-width', '2');
    circle.style.pointerEvents = 'none';

    svg.appendChild(circle);
}

/* ===================== ОБРАБОТЧИКИ СОБЫТИЙ ===================== */

function handleMouseMove(e) {
    if (!isActive) return;

    const pos = screenToModel(e.clientX, e.clientY);
    if (!pos) return;

    mousePosModel = pos;

    // 1. Обновляем индикатор магнита
    const target = findSnapTarget(pos);
    renderSnapIndicator(target);

    // 2. Перерисовываем черновик (чтобы "живая" линия тянулась за мышью)
    renderDraft();
}

function handleClick(e) {
    if (!isActive) return;
    if (e.button !== 0) return; // Только ЛКМ

    const pos = screenToModel(e.clientX, e.clientY);
    if (!pos) return;

    const target = findSnapTarget(pos);

    if (target) {
        // КЛИК ПО МАГНИТУ

        // Случай А: Первая точка еще не поставлена -> Ставим старт
        if (draftPoints.length === 0) {
            draftPoints.push({ ...target.point });
            renderDraft();
            return;
        }

        // Случай Б: Замыкание контура
        finishDrawing(target.point);

    } else {
        // КЛИК В ПРОСТРАНСТВЕ (Излом)

        // Защита от слишком близких точек
        if (draftPoints.length > 0) {
            const last = draftPoints[draftPoints.length - 1];
            const dist = Math.hypot(pos.x - last.x, pos.y - last.y);
            if (dist < MIN_DIST_M) return; // Игнорируем микро-клики
        }

        draftPoints.push({ x: pos.x, y: pos.y });
        renderDraft();
    }
}

function handleKeyDown(e) {
    if (!isActive) return;
    if (e.key === 'Escape') {
        cancelMode();
    }
}

/* ===================== ФИНИШ И СОХРАНЕНИЕ ===================== */

function finishDrawing(closingPoint) {
    // 1. Формируем полный замкнутый полигон
    const finalPolygon = [...draftPoints, closingPoint].map(p => ({ x: p.x, y: p.y }));

    // 2. Добавляем контур в МАССИВ текущего режима вида (неограниченное количество):
    //    «Сечение» → mergedContoursSection, «Разрез» → mergedContoursLong
    if (state.viewMode === 'longitudinal') {
        if (!Array.isArray(state.mergedContoursLong)) state.mergedContoursLong = [];
        state.mergedContoursLong.push(finalPolygon);
    } else {
        if (!Array.isArray(state.mergedContoursSection)) state.mergedContoursSection = [];
        state.mergedContoursSection.push(finalPolygon);
    }

    // 3. Деактивируем режим рисования
    deactivateMode();

       // 4. Принудительно перерисовываем оверлей, чтобы показать результат
       renderFinalOverlay();

       // 5. Сообщаем приложению, что контур изменился → пересчёт площадей/таблиц онлайн
       document.dispatchEvent(new CustomEvent('contour:changed'));

       console.log("Контур добавлен (" + (state.viewMode === 'longitudinal' ? 'разрез' : 'сечение') + "):", finalPolygon);
}

function cancelMode() {
    draftPoints = [];
    mousePosModel = null;
    deactivateMode();

    // Чистим слои черновика
    const svg = $('svg-canvas');
    if (svg) {
        const draft = svg.querySelector('#contour-draft-layer');
        if (draft) draft.remove();
        const snap = svg.querySelector('#contour-snap-indicator');
        if (snap) snap.remove();
    }
}

function activateMode() {
    isActive = true;
    draftPoints = [];
    mousePosModel = null;

    const svg = $('svg-canvas');
    if (svg) svg.style.cursor = 'crosshair';

    const btn = document.getElementById('btn-contour-toggle');
    if (btn) btn.classList.add('active');

    console.log("Режим контура включен");
}

function deactivateMode() {
    isActive = false;
    draftPoints = [];
    mousePosModel = null;

    const svg = $('svg-canvas');
    if (svg) svg.style.cursor = 'default';

    const btn = document.getElementById('btn-contour-toggle');
    if (btn) btn.classList.remove('active');

    // Удаляем слои черновика
    if (svg) {
        const draft = svg.querySelector('#contour-draft-layer');
        if (draft) draft.remove();
        const snap = svg.querySelector('#contour-snap-indicator');
        if (snap) snap.remove();
    }
}

/* ===================== ЭКСПОРТ ДЛЯ ИНТЕГРАЦИИ ===================== */

/**
 * Вызывается один раз при старте приложения для навешивания слушателей.
 */
export function initContourTool() {
    const svg = $('svg-canvas');
    if (!svg) return;

    // Привязываем события к самому SVG элементу
    svg.addEventListener('mousemove', handleMouseMove);
    svg.addEventListener('click', handleClick);
    window.addEventListener('keydown', handleKeyDown);

    console.log("Contour Tool initialized");
}

/**
 * Переключатель режима (вызывается по клику на кнопку).
 */
export function toggleContourMode() {
    if (isActive) {
        cancelMode();
    } else {
        activateMode();
    }
}
/* ===== принудительное выключение (для взаимоисключения кнопок) ===== */
export function deactivateContourMode() {
    if (isActive) cancelMode();
}

/* ===== активен ли режим контура (для взаимоисключения) ===== */
export function isContourActive() {
    return isActive;
}
/**
 * Удаляет ПОСЛЕДНИЙ нарисованный контур текущего режима вида.
 * Вызывается по кнопке «Отмена» (btn-contour-undo).
 * Если контуров нет — ничего не делает.
 */
export function undoLastContour() {
    const mode = (state.viewMode === 'longitudinal') ? 'long' : 'section';
    const arr = (mode === 'long') ? state.mergedContoursLong : state.mergedContoursSection;
    if (!Array.isArray(arr) || arr.length === 0) return;
    arr.pop();                      // удаляем последний
    renderFinalOverlay();           // перерисовываем оверлей
    document.dispatchEvent(new CustomEvent('contour:changed'));   // → пересчёт онлайн
}
/**
 * Сброс незавершённого черновика при смене режима вида.
 * Вызывается из app.js при клике по кнопке «Сечение/Разрез».
 * Сохранённые контуры (mergedContourSection / mergedContourLong) НЕ трогаем.
 */
export function resetDraftOnModeChange() {
    if (!isActive) return;      // инструмент не активен — сбрасывать нечего
    draftPoints = [];
    mousePosModel = null;
    // Слой черновика очистится при следующем renderDraft; на всякий случай уберём сейчас
    const svg = $('svg-canvas');
    if (svg) {
        const draft = svg.querySelector('#contour-draft-layer');
        if (draft) draft.remove();
        const snap = svg.querySelector('#contour-snap-indicator');
        if (snap) snap.remove();
    }
}

/**
 * Отрисовка ФИНАЛЬНОГО контура (сохраненного в state.mergedContour).
 * Эту функцию нужно вызывать ПОСЛЕ каждого выполнения drawSVG(res),
 * так как drawSVG стирает innerHTML канваса.
 */
export function renderFinalOverlay() {
    const svg = $('svg-canvas');
    if (!svg) return;

    // Красный оверлей больше не рисуем ни в сечении, ни в разрезе:
    // контуры объединены с выработкой (union) и отрисованы в draw.js
    // (белая заливка + чёрная обводка).
    // Здесь только убираем старый слой, если он остался.
    let layer = svg.querySelector('#manual-contours-layer');
    if (layer) layer.remove();
}