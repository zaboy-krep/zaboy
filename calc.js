import { state, fmt } from './state.js';
import { segmentIntersectsPolygon } from './geometry.js';
import { buildWorkingPolygon, unionWithContours, polygonArea, polygonPerimeter } from './geometry.js';

export function calculateAll() {
    let res = { B: state.B, H: state.H, arch: state.arch };

    if (state.arch === 'v3') { res.h_arch = state.B / 3; res.coef_S = 0.0706; }
    else if (state.arch === 'v4') { res.h_arch = state.B / 4; res.coef_S = 0.052; }
    else { res.h_arch = state.B / 2; res.coef_S = 0.11; }

    res.h_wall = state.H - res.h_arch;

        /* ===== ПЛОЩАДИ: с учётом ручных контуров «Сечения» (булев union) =====
           Если контуров нет — стандартный расчёт (как раньше).
           Если есть — объединяем полигон выработки со всеми контурами
           и считаем площадь/периметр по объединённому полигону. */
            /* Исходная площадь выработки (без контуров) — для объёма проходки.
               Объём проходки НЕ корректируется ручными контурами (по ТЗ). */
            res.S_pass_base = state.B * (state.H - res.coef_S * state.B);
            if (isNaN(res.S_pass_base) || res.S_pass_base < 0) res.S_pass_base = 0;

            const sectionContours = Array.isArray(state.mergedContoursSection)
            ? state.mergedContoursSection.filter(c => Array.isArray(c) && c.length >= 3)
            : [];
        const hasContours = sectionContours.length > 0;

        let unionPoly = null;
        if (hasContours) {
            // 1) Полигон исходной выработки (B, H, свод) — дуги аппроксимированы
            const workPoly = buildWorkingPolygon(state, res);
            // 2) Объединяем со всеми контурами «Сечения» (union)
                    unionPoly = unionWithContours(workPoly, sectionContours);
                    // ВРЕМЕННАЯ ДИАГНОСТИКА — удалить после отладки:
                    console.log('workPoly (до union):', JSON.stringify(workPoly));
                    console.log('unionPoly (после union):', JSON.stringify(unionPoly));
                    console.log('контуры:', JSON.stringify(sectionContours));
            // 3) Площадь и периметр объединённого полигона
            res.S_pass = polygonArea(unionPoly);
            if (isNaN(res.S_pass) || res.S_pass < 0) res.S_pass = 0;
            res.P = polygonPerimeter(unionPoly);
        } else {
            // Стандартный расчёт (без контуров) — как было
            res.S_pass = state.B * (state.H - res.coef_S * state.B);
            if (isNaN(res.S_pass) || res.S_pass < 0) res.S_pass = 0;

            let P = 0;
            if (state.arch === 'semi') P = 2 * res.h_wall + Math.PI * state.B / 2;
            else P = 2 * res.h_wall + (state.arch === 'v3' ? 2.33 * state.B : 2.57 * state.B);
            res.P = P;
        }

        /* Сечение в свету: приближение S_pass − P·t (площадь в проходке минус
           периметр × толщина набрызга). Толщина t берётся из набрызга (см → м). */
        let t = state.hasShot ? (state.shotT / 100) : 0;
        res.S_light = Math.max(0, res.S_pass - res.P * t);
        if (isNaN(res.S_light) || res.S_light < 0) res.S_light = 0;

           /* Сохраняем объединённый полигон для отрисовки (draw.js) и для магнита
              контур-инструмента (contour-tool.js — магнит только к видимой границе union). */
           res.unionPoly = unionPoly;
           state.unionPoly = unionPoly;   // null, если контуров нет

    res.N_section = 0;
    res.anchors_arr = [];
    res.factDistFloor = null;
    res.ext_len = 0;

    if (state.hasBolts && res.h_wall > 0) {
        res.anchors_arr = calculateAnchors(res, state.B / 2, res.h_wall);
        res.N_section = res.anchors_arr.length;
        // вылет хвостовика: 5 см в массиве остаются неизменными при утолщении
        res.ext_len = state.boltLen + 0.05;
    }

     res.mats = {};
     if (state.calcMaterials) {
         const L = state.len > 0 ? state.len : 0;           // длина выработки, м
         const s = state.boltStep > 0 ? state.boltStep : 0;  // сетка установки, м
         const N = res.N_section || 0;                       // анкеров в сечении
                  /* Объём проходки — по ИСХОДНОЙ площади (S_pass_base), без учёта контуров:
                     ручные контуры меняют только «Сечение в проходке/в свету», но не объём. */
                  const V_area = (typeof res.S_pass_base === 'number') ? res.S_pass_base : res.S_pass;
                  res.mats.V_pass = { m: V_area, total: V_area * L };

         /* АНКЕРЫ и зависящие позиции (ампулы, раствор) — только когда анкеры
            отмечены и посчитаны; иначе строки просто не создаются */
         if (state.hasBolts && N > 0 && s > 0) {
             const rows = Math.round(L / s);          // рядов на выработку
             const totalAnchors = rows * N;           // анкеров всего
             const a_m = N / s;                       // анкеров на 1 п.м
             res.mats.anchors = { m: a_m, total: totalAnchors };
             if (state.boltType === 'steel-poly') {
                 res.mats.amps = { m: a_m * state.ampCount, total: totalAnchors * state.ampCount };
             }
             if (state.boltType === 'concrete') {
                 const L_with_ank = state.boltLen * 1000 - 100;   // шпура без пера, мм
                 const L_per = 150;                               // перо, мм
                 const S_hole = Math.PI * Math.pow(state.holeD / 2, 2);
                 const S_ank = Math.PI * Math.pow(state.boltD / 2, 2);
                 const S_ring = Math.max(0, S_hole - S_ank);      // кольцо раствора, мм²
                 const V_l = ((S_ring * L_with_ank) + (S_hole * L_per)) / 1000000; // л на анкер
                 res.mats.mortar = { m: a_m * V_l, total: totalAnchors * V_l };
             }
         }

         /* АРМОКАРКАСЫ: ставятся по рядам сетки. С анкерами — как анкеры,
            без анкеров — 1 каркас на ряд сетки (1 / s на 1 п.м) */
         if (state.hasFrame && s > 0) {
             const f_m = (state.hasBolts && N > 0) ? (N / s) : (1 / s);
             res.mats.frames = { m: f_m, total: Math.round(L * f_m) };
         }

         /* СЕТКА: с анкерами — полоса вдоль анкеров сечения;
            без анкеров — полная длина контура без почвы (P − B) на 1 п.м */
         if (state.hasMesh) {
             const mesh_m = (state.hasBolts && N > 0 && s > 0)
                 ? ((N - 1) * s + 0.5)
                 : Math.max(0, res.P - state.B);
             res.mats.mesh = { m: mesh_m, total: mesh_m * L };
         }

         /* НАБРЫЗГБЕТОН: считается независимо от анкеров */
         if (state.hasShot && state.shotT > 0) {
             const v = res.P * (state.shotT / 100);   // м³ на 1 п.м
             res.mats.shotcrete = { m: v, total: v * L };
         }
     }
     return res;
}

export function calculateAnchors(res, hw, h_wall) {
    let s = state.boltStep;
    let anchors = [];
    if (!(s > 0)) return anchors;

    // ГЕОМЕТРИЯ КРОВЛИ: единая длина дуги от оси до пят свода
    let L_roof = 0, L_big = 0, psi_j = 0;
    let Rm = 0, Rb = 0, cx_m = 0, yCb_m = 0;

    if (state.arch === 'semi') {
        L_roof = Math.PI * hw / 2;
    } else {
        Rm = (state.arch === 'v3') ? 0.261 * state.B : 0.173 * state.B;
        Rb = (state.arch === 'v3') ? 0.692 * state.B : 0.905 * state.B;
        cx_m = hw - Rm;
        yCb_m = h_wall - Math.sqrt(Math.max(0, Math.pow(Rb - Rm, 2) - Math.pow(cx_m, 2)));
        let x_j = cx_m * Rb / (Rb - Rm);
        let y_j = yCb_m + (h_wall - yCb_m) * Rb / (Rb - Rm);
        let phi_j = Math.atan2(x_j, y_j - yCb_m);
        psi_j = Math.atan2(y_j - h_wall, x_j - cx_m);
        L_big = Rb * phi_j;
        L_roof = L_big + Rm * psi_j;
    }

    const roofPoint = (sLen) => {
        if (state.arch === 'semi') {
            let th = sLen / hw;
            return { x: hw * Math.sin(th), y: h_wall + hw * Math.cos(th), nx: Math.sin(th), ny: Math.cos(th) };
        }
        if (sLen <= L_big) {
            let phi = sLen / Rb;
            return { x: Rb * Math.sin(phi), y: yCb_m + Rb * Math.cos(phi), nx: Math.sin(phi), ny: Math.cos(phi) };
        }
        let psi = psi_j - (sLen - L_big) / Rm;
        return { x: cx_m + Rm * Math.cos(psi), y: h_wall + Rm * Math.sin(psi), nx: Math.cos(psi), ny: Math.sin(psi) };
    };

    const buildChain = (c, withWalls, stopY) => {
        let roof = [], wall = [];
        for (let k = 0; k < 500; k++) {
            let sLen = c + k * s;
            if (sLen <= L_roof + 1e-9) {
                let p = roofPoint(Math.min(sLen, L_roof));
                roof.push(p);
                if (sLen > 1e-9) roof.push({ x: -p.x, y: p.y, nx: -p.nx, ny: p.ny });
                if (sLen >= L_roof - 1e-9) break;
            } else {
                if (!withWalls) break;
                let y = h_wall - (sLen - L_roof);
                if (y < stopY - 1e-9) break;
                wall.push({ x: hw, y: y, nx: 1, ny: 0 });
                wall.push({ x: -hw, y: y, nx: -1, ny: 0 });
            }
        }
        return { roof: roof, wall: wall };
    };

    if (state.boltScheme === 'walls') {
        let stopY = 0.7;
        let best = null;
        [0, s / 2].forEach(c => {
            let ch = buildChain(c, true, stopY);
            if (ch.wall.length > 0) {
                // боковые анкеры лежат ПАРАМИ [правый, левый] — режем по целым парам
                let pairs = Math.floor(ch.wall.length / 2);
                let idxPair = 0;
                let bestD = Math.abs(ch.wall[0].y - state.distFloor);
                for (let p = 1; p < pairs; p++) {
                    let d = Math.abs(ch.wall[p * 2].y - state.distFloor);
                    if (d < bestD - 1e-9) { bestD = d; idxPair = p; }
                }
                ch.wall = ch.wall.slice(0, (idxPair + 1) * 2);
            }
            let yLow = ch.wall.length ? ch.wall[ch.wall.length - 1].y : null;
            let err = (yLow === null) ? Infinity : Math.abs(yLow - state.distFloor);
            if (!best || err < best.err - 1e-9) best = { ch: ch, err: err, yLow: yLow };
        });
        anchors = best.ch.roof.concat(best.ch.wall);
        res.factDistFloor = best.yLow;
    } else {
        let best = null;
        [0, s / 2].forEach(c => {
            let ch = buildChain(c, false, 0);
            if (!best || ch.roof.length > best.ch.roof.length) best = { ch: ch };
        });
        anchors = best.ch.roof.slice();
        res.factDistFloor = null;
        if (anchors.length < 3) {
            let needed = 3 - anchors.length;
            let added = [];
            let y_wall = h_wall - s;
            while (added.length < needed && y_wall > 0) {
                added.push({ x: -hw, y: y_wall, nx: -1, ny: 0 });
                added.push({ x: hw, y: y_wall, nx: 1, ny: 0 });
                y_wall -= s;
            }
            anchors = anchors.concat(added).slice(0, 3);
        }
    }
        /* ===== ФИЛЬТРАЦИЯ АНКЕРОВ ПО РУЧНЫМ КОНТУРАМ «СЕЧЕНИЯ» =====
           Анкер удаляется, если ЛЮБАЯ часть его тела (отрезок от точки установки
           в массив по нормали, длина boltExt) попадает в ручной контур или пересекает его.
           Проверяем именно РУЧНЫЕ контуры (state.mergedContoursSection), а не union —
           иначе анкер всегда «попадал» бы в выработку. */
        const manualContours = Array.isArray(state.mergedContoursSection)
            ? state.mergedContoursSection.filter(c => Array.isArray(c) && c.length >= 3)
            : [];
        if (manualContours.length > 0) {
            const boltExt = state.boltLen + 0.05;   // вылет/длина тела анкера, м (как в calculateAll)
            anchors = anchors.filter(a => {
                // Точка установки и остриё (в массив по нормали)
                const p0 = { x: a.x, y: a.y };
                const p1 = { x: a.x + a.nx * boltExt, y: a.y + a.ny * boltExt };
                // Если отрезок тела пересекает/попадает в любой ручной контур — анкер удаляем
                for (const c of manualContours) {
                    if (segmentIntersectsPolygon(p0, p1, c)) return false;
                }
                return true;
            });
        }

        return anchors;
}

export function renderTable(res) {
    const tbl = document.getElementById('tbl-materials');
    if (!tbl) return;
    const tbody = tbl.querySelector('tbody');
    if (!tbody) return;
    const m = res.mats;
    if (!m || !m.V_pass) { tbody.innerHTML = ''; return; }

    const f = (num, dec) => {
        if (isNaN(num) || num === Infinity || num === -Infinity) return '0,0';
        return Number(num).toFixed(dec).replace('.', ',');
    };

    let html = `<tr><td>Объём проходки</td><td>${f(m.V_pass.m, 1)} м³/п.м</td><td>${f(m.V_pass.total, 1)} м³</td></tr>`;
    if (m.anchors) {
        // количество анкеров в сечении — справочно, перед расходом комплектов
        html += `<tr><td>Количество анкеров в сечении</td><td>${res.N_section} шт.</td><td>—</td></tr>`;
        html += `<tr><td>Анкеры (компл.)</td><td>${fmt(m.anchors.m, 2)} шт./п.м</td><td>${fmt(m.anchors.total, 0)} шт.</td></tr>`;
    }
    if (m.frames) html += `<tr><td>Армокаркасы</td><td>${f(m.frames.m, 2)} шт./п.м</td><td>${f(m.frames.total, 0)} шт.</td></tr>`;
    if (m.mesh) html += `<tr><td>Сетка</td><td>${f(m.mesh.m, 1)} м²/п.м</td><td>${f(m.mesh.total, 1)} м²</td></tr>`;
    if (m.amps) html += `<tr><td>Ампулы</td><td>${f(m.amps.m, 1)} шт./п.м</td><td>${f(m.amps.total, 0)} шт.</td></tr>`;
    if (m.mortar) html += `<tr><td>Раствор</td><td>${f(m.mortar.m, 3)} л/п.м</td><td>${f(m.mortar.total, 1)} л (${f(m.mortar.total / 1000, 3)} м³)</td></tr>`;
    if (m.shotcrete) html += `<tr><td>Набрызгбетон</td><td>${f(m.shotcrete.m, 2)} м³/п.м</td><td>${f(m.shotcrete.total, 1)} м³</td></tr>`;
    tbody.innerHTML = html;
}