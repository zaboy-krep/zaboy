/* ============================================================================
   geometry.js — утилиты полигонов для объединения ручных контуров
   с выработкой (булев union через polygon-clipping).

   Формат полигона: массив точек [{x, y}, ...] в метрах модели.
   Для polygon-clipping используется формат MultiPolygon:
     [[ [ [x,y], [x,y], ... ] ]]   (полигон = кольцо, мультиполигон = массив колец)
   ========================================================================== */

/* Число сегментов аппроксимации одной дуги свода — менять здесь.
   Больше = точнее площадь, но тяжелее расчёт. 32 — разумный компромисс. */
export const ARCH_SEGMENTS = 32;

/* ===== Перевод нашего полигона [{x,y}] в формат polygon-clipping ===== */
export function toClipping(poly) {
    // Замкнутое кольцо: первая точка дублируется в конце (требование RFC 7946 / polygon-clipping)
    const ring = poly.map(p => [p.x, p.y]);
    if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) {
        ring.push([ring[0][0], ring[0][1]]);
    }
    return [[ring]];   // MultiPolygon: [ [ ring ] ]
}

/* ===== Обратный перевод: первый полигон из результата polygon-clipping ===== */
export function fromClipping(mp) {
    if (!Array.isArray(mp) || !mp.length) return [];
    const ring = mp[0][0] || [];           // первый полигон, внешнее кольцо
    const pts = ring.map(c => ({ x: c[0], y: c[1] }));
    // Убираем дублирующую замыкающую точку (она равна первой)
    if (pts.length > 1) {
        const a = pts[0], b = pts[pts.length - 1];
        if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) pts.pop();
    }
    return pts;
}

/* ===== Площадь полигона (формула шнурования, со знаком) ===== */
export function polygonArea(poly) {
    if (!Array.isArray(poly) || poly.length < 3) return 0;
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        s += a.x * b.y - b.x * a.y;
    }
    return Math.abs(s) / 2;
}

/* ===== Периметр полигона ===== */
export function polygonPerimeter(poly) {
    if (!Array.isArray(poly) || poly.length < 2) return 0;
    let p = 0;
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        p += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return p;
}

/* ===== Построение полигона ИСХОДНОЙ выработки (B, H, свод) =====
   Возвращает массив точек [{x,y}] в метрах, по часовой стрелке (или против — не важно).
   Свод аппроксимируется ARCH_SEGMENTS отрезками на каждую дугу. */
export function buildWorkingPolygon(state, res) {
    const B = state.B, H = state.H;
    const hw = B / 2;
    const hWall = res.h_wall;             // высота бока (до начала свода)
    const pts = [];

    // Обход ПРОТИВ ЧАСОВОЙ (единообразно для всех типов свода):
    // почва слева → направо; правый бок вверх; свод справа → налево; левый бок вниз.

    // 1) Почва: от (-hw, 0) к (hw, 0)
    pts.push({ x: -hw, y: 0 });
    pts.push({ x:  hw, y: 0 });

    // 2) Правый бок: (hw, 0) → (hw, hWall) — ЯВНО добавляем верх бока,
    //    чтобы стык с дугой был без скачка
    if (hWall > 1e-9) pts.push({ x: hw, y: hWall });

    if (state.arch === 'semi') {
        // Полуциркульный свод: центр (0, hWall), радиус hw, углы 0..PI (справа налево)
        for (let i = 1; i <= ARCH_SEGMENTS; i++) {
            const th = (Math.PI * i) / ARCH_SEGMENTS;
            pts.push({
                x: hw * Math.cos(th),          // от +hw к -hw
                y: hWall + hw * Math.sin(th)
            });
        }
    } else {
        // Коробовый свод (v3 / v4) — геометрия как в calc.js / draw.js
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
        const psi_j = Math.atan2(y_j - hWall, x_j - cx_m);   // угол стыка малой дуги (0..PI)
               // Угол стыка большой дуги от центра (0, yCb_m), ОТ ОСИ X:
               // atan2(dy, dx) — сначала y, потом x (как для cos/sin).
               // Раньше было atan2(x_j, y_j - yCb_m) — угол от оси Y, из-за чего
               // большая дуга начиналась не в точке стыка → «лучи».
               const phi_j = Math.atan2(y_j - yCb_m, x_j);

        // Правая малая дуга: центр (cx_m, hWall), радиус Rm.
        // Идёт от пяты (угол 0, точка (hw, hWall)) до стыка (psi_j).
        // Первую точку (i=0) пропускаем — она уже добавлена как (hw, hWall).
        for (let i = 1; i <= ARCH_SEGMENTS; i++) {
            const a = psi_j * i / ARCH_SEGMENTS;
            pts.push({ x: cx_m + Rm * Math.cos(a), y: hWall + Rm * Math.sin(a) });
        }
        // Большая дуга: центр (0, yCb_m), радиус Rb, от правого стыка (phi_j) до левого (PI - phi_j).
        // Первую точку (i=0) пропускаем — она совпадает с концом правой малой дуги.
        for (let i = 1; i <= ARCH_SEGMENTS; i++) {
            const a = phi_j + (Math.PI - 2 * phi_j) * i / ARCH_SEGMENTS;
            pts.push({ x: Rb * Math.cos(a), y: yCb_m + Rb * Math.sin(a) });
        }
        // Левая малая дуга: центр (-cx_m, hWall), радиус Rm, от стыка (PI - psi_j) до пяты (PI).
        // Первую точку (i=0) пропускаем — она совпадает с концом большой дуги.
        for (let i = 1; i <= ARCH_SEGMENTS; i++) {
            const a = (Math.PI - psi_j) + psi_j * i / ARCH_SEGMENTS;
            pts.push({ x: -cx_m + Rm * Math.cos(a), y: hWall + Rm * Math.sin(a) });
        }
    }

        // 3) Левый бок: (-hw, hWall) → (-hw, 0).
        //    Верх левого бока (-hw, hWall) уже добавлен последней точкой левой малой дуги
        //    (при i=ARCH_SEGMENTS она равна (-hw, hWall) с точностью аппроксимации).
        //    Поэтому добавляем ТОЛЬКО нижнюю точку (-hw, 0) — замыкание на первую.
        //    (Дубль (-hw, hWall) убран: он давал нулевое ребро.)
        pts.push({ x: -hw, y: 0 });

    return pts;
}

/* ===== Union полигонов: выработка ∪ контуры =====
   workPoly — полигон выработки ([{x,y}]);
   contours — массив контуров ([{x,y}] каждый).
   Возвращает объединённый полигон [{x,y}] (или workPoly, если контуров нет). */
export function unionWithContours(workPoly, contours) {
    if (typeof window === 'undefined' || !window.polygonClipping) return workPoly;
    const pc = window.polygonClipping;
    let acc = toClipping(workPoly);
    (contours || []).forEach(c => {
        if (!Array.isArray(c) || c.length < 3) return;
        try {
            acc = pc.union(acc, toClipping(c));
        } catch (e) {
            console.warn('union failed for contour', e);
        }
    });
    return fromClipping(acc);
}

/* ===== Точка внутри полигона (ray casting) ===== */
export function pointInPolygon(pt, poly) {
    if (!Array.isArray(poly) || poly.length < 3) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x, yi = poly[i].y;
        const xj = poly[j].x, yj = poly[j].y;
        const intersect = ((yi > pt.y) !== (yj > pt.y)) &&
            (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
}

/* ===== Отрезок (a-b) пересекает полигон (границу или лежит внутри) =====
   Возвращает true, если ЛЮБАЯ часть отрезка попадает внутрь полигона
   или пересекает его границу. Используется для фильтрации анкеров:
   если тело анкера задето добавленным контуром — анкер удаляется. */
export function segmentIntersectsPolygon(a, b, poly) {
    if (!Array.isArray(poly) || poly.length < 3) return false;
    // 1) концы отрезка внутри полигона
    if (pointInPolygon(a, poly) || pointInPolygon(b, poly)) return true;
    // 2) пересечение отрезка с любым ребром полигона
    for (let i = 0; i < poly.length; i++) {
        const c = poly[i], d = poly[(i + 1) % poly.length];
        if (segmentsIntersect(a, b, c, d)) return true;
    }
    return false;
}

/* Пересечение двух отрезков (включая касание) */
function segmentsIntersect(p1, p2, p3, p4) {
    const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
    if (Math.abs(d) < 1e-12) return false; // параллельны
    const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
    const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}
/* ===== Проверка: лежит ли ребро a-b на ГРАНИЦЕ union-полигона =====
   Метод: берём середину ребра M, смещаем её чуть НАРУЖУ от ребра
   (по нормали, на eps). Если смещённая точка СНАРУЖИ union → ребро на границе
   (рисуем). Если ВНУТРИ union → ребро поглощено объединением (не рисуем).

   eps — малое смещение в метрах (по умолчанию 0.02 = 2 см).
   Надёжнее, чем «середина внутри workPoly», т.к. корректно работает для рёбер,
   идущих вдоль границы. */
export function edgeOnUnionBoundary(a, b, unionPoly, epsMax = 0.02) {
    if (!Array.isArray(unionPoly) || unionPoly.length < 3) return false;

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;

    // Адаптивное смещение: не больше четверти длины ребра (чтобы не «перескочить»
    // короткие рёбра аппроксимации дуг), но не меньше 1 мм.
    const eps = Math.max(0.001, Math.min(epsMax, len * 0.25));

    const nx = -dy / len;
    const ny = dx / len;

    // Проверяем несколько точек вдоль ребра (1/4, 1/2, 3/4) — если ХОТЯ БЫ ОДНА
    // смещённая точка снаружи union → ребро на границе (рисуем).
    const ts = [0.25, 0.5, 0.75];
    for (const t of ts) {
        const px0 = a.x + dx * t;
        const py0 = a.y + dy * t;
        const pOut1 = { x: px0 + nx * eps, y: py0 + ny * eps };
        const pOut2 = { x: px0 - nx * eps, y: py0 - ny * eps };
        // Если хотя бы одна из двух смещённых точек СНАРУЖИ union → ребро на границе
        if (!pointInPolygon(pOut1, unionPoly) || !pointInPolygon(pOut2, unionPoly)) {
            return true;
        }
    }
    // Все проверенные точки с обеих сторон внутри union → ребро поглощено
    return false;
}
/* ===== Пересечение полигона с прямоугольником (clipPolyByRect) =====
   Возвращает полигон — часть `poly` внутри прямоугольника
   [xMin, xMax] × [yMin, yMax]. Через polygon-clipping.intersection.
   Если библиотека не загружена или результат пуст — возвращает []. */
export function clipPolyByRect(poly, xMin, xMax, yMin, yMax) {
    if (!Array.isArray(poly) || poly.length < 3) return [];
    if (typeof window === 'undefined' || !window.polygonClipping) return [];
    const pc = window.polygonClipping;
    // Прямоугольник как полигон (по часовой: левый низ → правый низ → правый верх → левый верх)
    const rectPoly = [
        { x: xMin, y: yMin },
        { x: xMax, y: yMin },
        { x: xMax, y: yMax },
        { x: xMin, y: yMax }
    ];
    try {
        const res = pc.intersection(toClipping(poly), toClipping(rectPoly));
        return fromClipping(res);
    } catch (e) {
        console.warn('clipPolyByRect failed', e);
        return [];
    }
}

/* ===== Путь по рёбрам полигона `poly`, лежащим на границе `base`, БЕЗ почвы =====
   Используется для линии набрызга в разрезе: идём по границе base (union),
   но только по тем рёбрам, которые принадлежат poly (набрызгу/сетке),
   и исключаем рёбра почвы (y ≈ 0 у обоих концов).

   Возвращает SVG-строку пути (M ... L ...), без замыкания.
   X(), Y() — преобразователи метров в px (передаются из draw.js). */
export function boundaryPathOnBase(poly, base, X, Y) {
    if (!Array.isArray(poly) || poly.length < 3) return '';
    if (!Array.isArray(base) || base.length < 3) return '';

    let d = '';
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
                // почву не рисуем: оба конца на y ≈ 0
                if (Math.abs(a.y) < 1e-9 && Math.abs(b.y) < 1e-9) continue;
                // ЛЕВЫЙ БОК (обрыв) не рисуем: оба конца на x ≈ -LG_TAIL_M (вертикаль).
                // LG_TAIL_M = 0.5 — левый обрыв кровли. Значение берём из base: minX по X.
                // Проще: если оба конца вертикали совпадают по x и это левый край base (min x) — пропускаем.
                // Определяем левый край base:
                let baseMinX = Infinity;
                for (const p of base) { if (p.x < baseMinX) baseMinX = p.x; }
                if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.x - baseMinX) < 1e-9) continue;
        // ребро poly должно лежать на границе base (не внутри)
        if (!edgeOnUnionBoundary(a, b, base)) continue;
        d += `M ${X(a.x)} ${Y(a.y)} L ${X(b.x)} ${Y(b.y)} `;
    }
    return d;
}
/* ===== Путь, смещённый по НОРМАЛИ внутрь от границы base =====
   Идёт по рёбрам `poly`, лежащим на границе `base` (без почвы и левого бока),
   и смещает их на `dist_m` (метры) по нормали ВНУТРЬ (в сторону выработки).
   Возвращает SVG-путь (M ... L ...), без замыкания.

   Нужно для линии набрызга: линия идёт параллельно контуру на глубине
   толщины набрызга, с ОДИНАКОВОЙ толщиной по нормали (а не по вертикали). */
export function offsetPathByNormal(poly, base, dist_m, X, Y) {
    if (!Array.isArray(poly) || poly.length < 3) return '';
    if (!Array.isArray(base) || base.length < 3) return '';

    // Центр base (для определения «внутрь»): среднее точек
    let cx = 0, cy = 0;
    base.forEach(p => { cx += p.x; cy += p.y; });
    cx /= base.length; cy /= base.length;

    // Левый край base (обрыв) — исключаем вертикаль на нём
    let baseMinX = Infinity;
    base.forEach(p => { if (p.x < baseMinX) baseMinX = p.x; });

    let d = '';
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];

        // Почва — не рисуем
        if (Math.abs(a.y) < 1e-9 && Math.abs(b.y) < 1e-9) continue;
        // Левый бок (обрыв) — не рисуем
        if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.x - baseMinX) < 1e-9) continue;
        // Ребро должно лежать на границе base
        if (!edgeOnUnionBoundary(a, b, base)) continue;

        // Нормаль к ребру
        const dx = b.x - a.x, dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        let nx = -dy / len, ny = dx / len;

        // Направление нормали — ВНУТРЬ (к центру base)
        const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
        const toCenterX = cx - midX, toCenterY = cy - midY;
        if (nx * toCenterX + ny * toCenterY < 0) { nx = -nx; ny = -ny; }

        // Смещённые точки
        const a2 = { x: a.x + nx * dist_m, y: a.y + ny * dist_m };
        const b2 = { x: b.x + nx * dist_m, y: b.y + ny * dist_m };

        d += `M ${X(a2.x)} ${Y(a2.y)} L ${X(b2.x)} ${Y(b2.y)} `;
    }
    return d;
}
/* ===== Смещение полигона ВНУТРЬ по нормали (по вершинам, стыкуется на углах) =====
   Для каждой вершины полигона (на границе base) вычисляет смещённую точку
   по биссектрисе нормалей соседних рёбер. Линия получается НЕПРЕРЫВНОЙ
   на углах (без зазоров и пересечений).

   Возвращает SVG-путь (замкнутый/незамкнутый — как poly), без почвы и левого бока.
   dist_m — глубина смещения (толщина набрызга), м. */
/* ===== Смещённая ВНУТРЬ верхняя граница base в пределах X-участка =====
   Идёт по верхней границе base (все рёбра, кроме почвы и левого бока),
   ограничивает по X ∈ [xMin, xMax], смещает по нормали внутрь на dist_m.
   Возвращает НЕПРЕРЫВНЫЙ SVG-путь (M ... L ...).

   Нужно для линии набрызга: линия идёт по всей верхней границе (кровля/горб)
   на участке набрызга, без разрывов. */
export function offsetTopBoundary(base, xMin, xMax, dist_m, X, Y) {
    if (!Array.isArray(base) || base.length < 3) return '';

    // Центр base (для «внутрь»)
    let cx = 0, cy = 0;
    base.forEach(p => { cx += p.x; cy += p.y; });
    cx /= base.length; cy /= base.length;

    // Левый край base
    let baseMinX = Infinity;
    base.forEach(p => { if (p.x < baseMinX) baseMinX = p.x; });

    // Отбираем верхние рёбра (не почва, не левый бок) в пределах X-участка.
    // Строим цепочку по порядку обхода base: вершины, у которых ребро «верхнее».
    const n = base.length;
    const isTop = (A, B) => {
        if (Math.abs(A.y) < 1e-9 && Math.abs(B.y) < 1e-9) return false;                    // почва
        if (Math.abs(A.x - B.x) < 1e-9 && Math.abs(A.x - baseMinX) < 1e-9) return false;   // левый бок
        // В пределах X-участка (хотя бы одна точка в диапазоне)
        if (Math.max(A.x, B.x) < xMin - 1e-9) return false;
        if (Math.min(A.x, B.x) > xMax + 1e-9) return false;
        return true;
    };

    // Смещение вершины по биссектрисе
    const shift = (i) => {
        const P = base[i];
        const A = base[(i - 1 + n) % n];
        const B = base[(i + 1) % n];
        const n1 = inwardNormal(A, P, cx, cy);
        const n2 = inwardNormal(P, B, cx, cy);
        let bx = n1.x + n2.x, by = n1.y + n2.y;
        const bl = Math.hypot(bx, by);
        if (bl < 1e-9) { bx = n1.x; by = n1.y; } else { bx /= bl; by /= bl; }
        const cosHalf = Math.max(0.3, n1.x * bx + n1.y * by);
        const len = dist_m / cosHalf;
        return { x: P.x + bx * len, y: P.y + by * len };
    };

        // Обрезка ребра A→B по X-диапазону [xMin, xMax] (точки пересечения с x=xMin/x=xMax).
        // Возвращает [A', B'] — часть ребра внутри диапазона, либо null (если ребро вне).
        const clipEdgeX = (A, B) => {
            let ax = A.x, ay = A.y, bx = B.x, by = B.y;
            // Если обе точки левее xMin или правее xMax — ребро вне
            if (Math.max(ax, bx) < xMin - 1e-9 || Math.min(ax, bx) > xMax + 1e-9) return null;
            // Обрезаем по xMin
            if (ax < xMin && bx > xMin) {
                const t = (xMin - ax) / (bx - ax);
                ay = ay + (by - ay) * t; ax = xMin;
            } else if (bx < xMin && ax > xMin) {
                const t = (xMin - bx) / (ax - bx);
                by = by + (ay - by) * t; bx = xMin;
            }
            // Обрезаем по xMax
            if (ax > xMax && bx < xMax) {
                const t = (xMax - ax) / (bx - ax);
                ay = ay + (by - ay) * t; ax = xMax;
            } else if (bx > xMax && ax < xMax) {
                const t = (xMax - bx) / (ax - bx);
                by = by + (ay - by) * t; bx = xMax;
            }
            return [{ x: ax, y: ay }, { x: bx, y: by }];
        };

        // Смещение точки по нормали внутрь (по биссектрисе) — используется для вершин,
        // но для обрезанных точек (на границе xMin/xMax) смещаем по нормали ребра.
        let d = '';
        let chain = [];
        const flush = () => {
            if (chain.length >= 2) {
                d += `M ${X(chain[0].x)} ${Y(chain[0].y)}`;
                for (let k = 1; k < chain.length; k++) d += ` L ${X(chain[k].x)} ${Y(chain[k].y)}`;
                d += ' ';
            }
            chain = [];
        };

        for (let i = 0; i < n; i++) {
            const A = base[i];
            const B = base[(i + 1) % n];
            // Верхнее ребро (не почва, не левый бок)
            if (Math.abs(A.y) < 1e-9 && Math.abs(B.y) < 1e-9) { flush(); continue; }
            if (Math.abs(A.x - B.x) < 1e-9 && Math.abs(A.x - baseMinX) < 1e-9) { flush(); continue; }
            // Обрезаем ребро по X-диапазону
            const clipped = clipEdgeX(A, B);
            if (!clipped) { flush(); continue; }
            const [cA, cB] = clipped;

            // Смещаем обрезанные концы по нормали ребра (внутрь)
            // Для внутренних вершин (совпадающих с base[i]/base[i+1]) — по биссектрисе (shift).
            // Для обрезанных концов (на xMin/xMax) — по нормали ребра.
            const dx = B.x - A.x, dy = B.y - A.y;
            const len = Math.hypot(dx, dy) || 1;
            let nx = -dy / len, ny = dx / len;
            const midX = (A.x + B.x) / 2, midY = (A.y + B.y) / 2;
            if (nx * (cx - midX) + ny * (cy - midY) < 0) { nx = -nx; ny = -ny; }

            // Точка A': если совпадает с A (не обрезана) — по биссектрисе shift(i); иначе — по нормали ребра
            const aShifted = (Math.abs(cA.x - A.x) < 1e-9 && Math.abs(cA.y - A.y) < 1e-9)
                ? shift(i)
                : { x: cA.x + nx * dist_m, y: cA.y + ny * dist_m };
            const bShifted = (Math.abs(cB.x - B.x) < 1e-9 && Math.abs(cB.y - B.y) < 1e-9)
                ? shift((i + 1) % n)
                : { x: cB.x + nx * dist_m, y: cB.y + ny * dist_m };

            if (chain.length === 0) chain.push(aShifted);
            chain.push(bShifted);
        }
        flush();

        return d;
}

/* Внутренняя нормаль к ребру A→B (в сторону центра cx,cy) */
function inwardNormal(A, B, cx, cy) {
    const dx = B.x - A.x, dy = B.y - A.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len, ny = dx / len;
    const midX = (A.x + B.x) / 2, midY = (A.y + B.y) / 2;
    if (nx * (cx - midX) + ny * (cy - midY) < 0) { nx = -nx; ny = -ny; }
    return { x: nx, y: ny };
}