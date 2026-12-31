import { state, $, fmt } from './state.js';
import { buildWorkingPolygon, pointInPolygon, edgeOnUnionBoundary, unionWithContours, segmentIntersectsPolygon, clipPolyByRect, boundaryPathOnBase, offsetPathByNormal, offsetTopBoundary } from './geometry.js';
/* ============================================================================
ЗАБОЙ — ЧЕРТЁЖ. ВСЕ ПРИВЯЗКИ ПОЛЯ — В ПИКСЕЛЯХ, В ОДНОМ МЕСТЕ (раздел 1).
Метры остались только там, где это ГЕОМЕТРИЯ самой выработки и крепи
(свод, анкеры, набрызг, сетка, шайбы, шаг штрихов линейки) — разделы 2–8.

1.1 ОБЩЕЕ ДЛЯ ЛИНЕЕК И ПОЛЯ
1.2 СЕЧЕНИЕ БЕЗ КРЕПИ (NB_)
1.3 СЕЧЕНИЕ С АНКЕРАМИ (SB_)
1.4 РАЗРЕЗ (LG_*)
2   НАБРЫЗГ / СЕТКА / СВОД
3   АНКЕРЫ (тело)
4   ФОН / ТРЕЩИНЫ / КОНТУР
5   РАЗРЕЗ: шайбы, пунктир, штриховки
6   ПОДПИСИ РЕЖИМОВ
============================================================================ */

/* ===================== 1.1 ОБЩЕЕ (px) ===================== */
const TABLE_MAX_SHARE = 0.5;   // доля высоты поля: таблички ниже неё не учитываются — менять здесь
const TICK_STEP_M = 0.5;       // шаг штрихов линейки, м (геометрия, не привязка) — менять здесь
const TICK_BIG_PX = 7;        // длина штриха на целом метре, px — менять здесь
const TICK_SMALL_PX = 3;       // длина штриха на полу метре, px — менять здесь
const TICK_END_PX = 8;         // длина концевых засечек линейки, px — менять здесь
const TICK_W_PX = 1.5;         // толщина линий линейки, px — менять здесь
const TICK_COLOR = '#475569';  // цвет линеек — менять здесь
const DIM_FONT_PX = 16;        // кегль текста размеров, px — менять здесь
const DIM_COLOR = '#1e293b';   // цвет текста размеров — менять здесь
const HALO_COLOR = '#ffffff';  // цвет ореола текста — менять здесь
const HALO_W_PX = 0;           // толщина ореола, px — менять здесь
const HALO_OP = 0.5;           // прозрачность ореола — менять здесь
const H_TEXT_DX_PX = 10;       // отступ текста высоты влево от линейки высоты, px — менять здесь

/* ============ 1.2 СЕЧЕНИЕ БЕЗ КРЕПЛЕНИЯ / ТОЛЬКО НАБРЫЗГ (px) ============
   Бока, почва, линейка и текст стоят НАМЕРТВО при любом B и H.
   Меняется только масштаб (цена деления линейки ширины). */
const NB_SIDE_PX = 210;        // от боков выработки до границ поля, px — МЕНЯТЬ ЗДЕСЬ
const NB_BOT_TEXT_PX = 90;     // от низа поля до текста ширины, px — МЕНЯТЬ ЗДЕСЬ
const NB_TEXT_RAIL_PX = 20;    // от текста ширины вверх до линейки, px — МЕНЯТЬ ЗДЕСЬ
const NB_RAIL_GROUND_PX = 70;  // от линейки вверх до почвы выработки, px — МЕНЯТЬ ЗДЕСЬ
const NB_TOP_BTN_PX = 40;      // минимум от кровли до низа кнопок, px — МЕНЯТЬ ЗДЕСЬ
const NB_FB_SIDE_PX = 30;      // боковые отступы в fallback (когда кровля упёрлась), px — МЕНЯТЬ ЗДЕСЬ
const NB_H_RAIL_PX = 70;       // линейка высоты: отступ влево от левого бока, px — МЕНЯТЬ ЗДЕСЬ
const NB_H_MIN_PX = 34;        // линейка высоты: минимум от левого края поля, px — МЕНЯТЬ ЗДЕСЬ

/* ===================== 1.3 СЕЧЕНИЕ С АНКЕРАМИ (px) =====================
   Контент (выработка + тела анкеров) вписывается в поле по px-отступам
   и прижимается ВПРАВО; почва/линейка/текст — на фиксированных px от низа. */
const SB_LEFT_PX = 90;         // левое поле под линейку высоты и её текст, px — МЕНЯТЬ ЗДЕСЬ
const SB_RIGHT_PX = 60;        // от правого края поля до крайнего тела анкера, px — МЕНЯТЬ ЗДЕСЬ
const SB_TOP_PX = 10;          // от низа табличек/кнопок до верхнего тела анкера, px — МЕНЯТЬ ЗДЕСЬ
const SB_BOT_TEXT_PX = 90;     // от низа поля до текста ширины, px — МЕНЯТЬ ЗДЕСЬ
const SB_TEXT_RAIL_PX = 20;    // от текста ширины вверх до линейки, px — МЕНЯТЬ ЗДЕСЬ
const SB_RAIL_GROUND_PX = 50;  // от линейки вверх до почвы выработки, px — МЕНЯТЬ ЗДЕСЬ
const SB_H_RAIL_PX = 55;       // линейка высоты: расстояние от левого края поля, px — МЕНЯТЬ ЗДЕСЬ
const SB_FACT_INSET_M = 0.5;   // размер «от почвы»: отступ внутрь от правого бока, м — менять здесь
const SB_FACT_ROUND = 10;      // округление факта (10 = до 0,1 м) — менять здесь
const SB_FACT_GAP_PX = 10;     // зазор текста факта от линейки, px — менять здесь
const SB_FACT_CHAR_W = 0.6;    // ширина символа для расчёта переноса текста — менять здесь
const SB_FACT_BASELINE = 0.35; // доля кегля для центровки текста по вертикали — менять здесь
const SB_FACT_FLIP_PX = 4;     // запас при переносе текста на другую сторону, px — менять здесь

/* ========================= 1.4 РАЗРЕЗ (px) =========================
   Штриховка груди забоя прижата к правому краю (LG_RIGHT_PX),
   длина тянется влево; почва — на фиксированном px от низа поля. */
const LG_LEFT_PX = 120;        // левое поле: здесь начинается ЛЕВЫЙ БОК выработки, px — МЕНЯТЬ ЗДЕСЬ
const LG_RIGHT_PX = 0;         // от правого края поля до штриховки забоя, px — МЕНЯТЬ ЗДЕСЬ
const LG_TOP_PX = 40;          // от низа табличек до верхней точки контента, px — МЕНЯТЬ ЗДЕСЬ
const LG_BOT_PX = 200;         // от низа поля до линии почвы, px — МЕНЯТЬ ЗДЕСЬ

/* ЯВНЫЙ ЗАЗОР МЕЖДУ ВЫРАБОТКОЙ И ЛИНЕЙКОЙ ВЫСОТЫ */
const LG_GAP_FROM_VOID_PX = 40; // РАССТОЯНИЕ от левого бока выработки до линейки, px — МЕНЯТЬ ЗДЕСЬ

const LG_MIN_L_M = 8;          // минимальная длина выработки в разрезе, м — менять здесь
const LG_DEFAULT_L_M = 12;     // длина по умолчанию, если поле не задано, м — менять здесь
const LG_FACE_ROCK_M = 1.2;    // ширина массива за грудью забоя, м — менять здесь
const LG_TAIL_M = 0.5;         // обрыв линии кровли слева, м — менять здесь
const LG_LEFT_ROOF_M = -0.5;   // левый предел рядов анкеров, м — менять здесь
const LG_MAX_ROWS = 400;       // предохранитель числа рядов анкеров — менять здесь

// Вычисляем позицию линейки: левый бок + явный зазор
// Линейка теперь гарантированно стоит ЛЕВЕЕ выработки на заданное расстояние
const LG_H_RAIL_PX = LG_LEFT_PX - LG_GAP_FROM_VOID_PX;

/* ===================== 2 НАБРЫЗГ / СЕТКА / СВОД ===================== */
const SHOT_MIN_M = 0.10;       // минимальная толщина набрызга, м — менять здесь
const SHOT_MAX_M = 0.25;       // максимальная толщина набрызга, м — менять здесь
const SHOT_COLOR = '#a8a29e';  // цвет набрызга — менять здесь
const SHOT_OPACITY = 0.9;      // прозрачность набрызга — менять здесь
const SHOT_FIELD_RE = /shot|torcret|набрызг/i;
const SHOT_THICK_RE = /thick|толщ|_t\b|t$/i;
const SHOT_STATE_KEYS = ['shotT', 'shotThick', 'shotThickness', 'shot_t', 'shotcreteT', 'tShot'];

const MESH_THICK_M = 0.10;     // толщина ленты сетки/каркаса в сечении, м — менять здесь
const MESH_SAG_FRAME = 0.60;   // свисание каркаса ниже нижнего анкера, м — менять здесь
const MESH_SAG_MESH = 0.35;    // свисание сетки ниже нижнего анкера, м — менять здесь
const MESH_ROOF_TOL = 0.05;    // допуск «анкер на кровле», м — менять здесь
const MESH_CELL = 8;           // ячейка штриховки сетки в сечении, px — менять здесь
const MESH_STROKE = 1.5;       // толщина линии штриховки, px — менять здесь
const MESH_COLOR = '#475569';  // цвет сетки — менять здесь

const ARCH_V3_RM = 0.261, ARCH_V3_RB = 0.692;   // радиусы коробового свода B/3 (доли B)
const ARCH_V4_RM = 0.173, ARCH_V4_RB = 0.905;   // радиусы коробового свода B/4 (доли B)

/* ========================= 3 АНКЕРЫ (тело) ========================= */
const PLATE_INSET_M = 0.06;    // заглубление шайбы в массив, м — менять здесь
const TAIL_OUT_M = 0.08;       // вылет хвостовика наружу, м — менять здесь
const BODY_PLATE_STROKE_W = 1.5; // толщина обводки шайбы в сечении, px — менять здесь
const NUT_STROKE = 1;          // толщина обводки гайки, px — менять здесь
const FRICTION_TIP_RATIO = 0.6;  // сужение кончика фрикционного анкера (1 = без сужения) — менять здесь

const ANCHOR_COLORS_DEFAULT = { rod: '#475569', plate: '#cbd5e1', loop: '#334155' };
const ANCHOR_COLORS = {
    'friction':   { rod: '#0f172a', plate: '#60a5fa' },
    'hydro':      { rod: '#1e293b', plate: '#94a3b8' },
    'steel-poly': { rod: '#431407', plate: '#d6d3d1' },
    'concrete':   { rod: '#022c22', plate: '#6ee7b7', loop: '#022c22' }
};
const ANCHOR_GEOM = {
    'friction':   { rodD: 0.05, plateW: 0.01, plateH: 0.20, nutH: 0.03, nutD: 0.06, taper: 0.15 },
    'hydro':      { rodD: 0.045, plateW: 0.01, plateH: 0.15, nutH: 0.08, nutD: 0.03, head: 0.05, tipD: 0.03 },
    'steel-poly': { rodD: 0.03, plateW: 0.01, plateH: 0.15, nutH: 0.10, nutD: 0.04, ribEvery: 10, ribHalf: 2.5 },
    'concrete':   { rodD: 0.03, plateW: 0.01, plateH: 0.15, ribEvery: 5, ribHalf: 2.5, loopW: 0.20, loopH: 0.10, loopStroke: 0.5 }
};

/* ===================== 4 ФОН / ТРЕЩИНЫ / КОНТУР ===================== */
const ROCK_INNER = '#f5f3ef', ROCK_OUTER = '#a4a8b3';
const ROCK_SEED = 12345;
const SPECK_COUNT = 200;
const SPECK_DOT_SHARE = 0.4, SPECK_SHORT_SHARE = 0.8;
const SPECK_DOT_R = [0.5, 2.0], SPECK_DOT_OP = [0.1, 0.4];
const SPECK_SHORT_LEN = [5, 35], SPECK_LONG_LEN = [30, 130];
const SPECK_SHORT_COLOR = '#666', SPECK_LONG_COLOR = '#555', SPECK_WIDTH = 1;
const CRACK_T_COUNT = [1, 2];
const CRACK_COLOR = '#4d5259';
const CRACK_WIDTH = [1.3, 2.0];
const CRACK_MAIN_OP = 0.5, CRACK_BRANCH_OP = 0.45;
const CRACK_MAIN_SEGS = 7, CRACK_MAIN_JIT = 10;
const CRACK_BRANCH_SEGS = 5, CRACK_BRANCH_JIT = 7;
const CRACK_BRANCH_AT = [0.3, 0.7];
const CRACK_BRANCH_LEN = [0.35, 0.7];
const CRACK_EDGE_PAD = [0.15, 0.85];

const VOID_FILL = '#ffffff';                    // заливка выработки — менять здесь
const CONTOUR_COLOR = '#1e293b', CONTOUR_W_PX = 2;  // контур выработки — менять здесь
const CONTACT_WIDTH_M = 0.4, CONTACT_OPACITY = 0.9; // зона контакта, м и прозрачность
const CONTACT_INNER = '#8a8f99', CONTACT_INNER_OP = 0.8;
const FACE_CELL = 9, FACE_STROKE = 1.1, FACE_COLOR = '#5b6169', FACE_OPACITY = 0.55; // штриховка забоя

/* ===================== 5 РАЗРЕЗ: шайбы и пунктир ===================== */
const DASH_MESH = '8 4';        // пунктир СЕТКИ под набрызгом 'штрих пробел', px — менять здесь
const MESH_DASH_PX = 0.5;       // толщина пунктирной сетки, px — менять здесь
const DASH_FRAME = '6 3';       // пунктир АРМОКАРКАСА, px — менять здесь
const FRAME_DASH_PX = 1.0;      // толщина пунктирного каркаса, px — менять здесь
const FRAME_TICK_DASH_PX = 1.0; // толщина пунктирной обводки сечения рамы, px — менять здесь
const DASH_PLATE = '6 2';       // пунктир ШАЙБЫ, px — менять здесь
const PLATE_LINE_PX = 1.0;      // толщина обводки квадрата шайбы, px — менять здесь
const PLATE_CIRCLE_PX = 0.7;    // толщина окружности шайбы, px — менять здесь
const PLATE_SIZE_M = 0.18;      // сторона квадрата шайбы, м (180 мм) — менять здесь
const PLATE_CIRCLE_M = 0.05;    // диаметр окружности шайбы, м (50 мм) — менять здесь
const PLATE_FILL_COL = '#c2c8ce';   // заливка шайбы вне набрызга — менять здесь
const PLATE_STROKE_COL = '#475569'; // обводка шайбы — менять здесь
const PLATE_TAIL_M = 0.08;      // зона отсечения шайб у кровли, м — менять здесь
const LG_SHOT_COL = '#a8a29e', LG_SHOT_OP = 0.9;   // набрызг в разрезе
const LG_SHOT_LAG_M = 5;        // отставание набрызга по умолчанию, м — менять здесь
const LG_MESH_CELL_PX = 14, LG_MESH_W_PX = 1.5;    // сплошная сетка в разрезе
const LG_FRAME_CELL_PX = 24, LG_FRAME_W_PX = 2.0;  // сплошной каркас в разрезе
const LG_MESH_COL = '#475569';
const LG_MESH_SAG_M = 0.35, LG_FRAME_SAG_M = 0.60; // спуск сетки/каркаса в бока, м
const LG_MESH_OVERLAP_M = 0.3, LG_FRAME_OVERLAP_M = 0.5; // перехлёст за крайний анкер, м
const LG_FRAME_TICK_W_M = 0.06, LG_FRAME_TICK_H_M = 0.16; // сечение рамы, м
const LG_FRAME_TICK_COL = '#334155', LG_FRAME_TICK_OP = 0.85;
const LG_FACE_COL = '#0f172a', LG_FACE_W_PX = 3;   // линия груди забоя

/* ===== ЛИНИЯ ТОЛЩИНЫ НАБРЫЗГА В РАЗРЕЗЕ — МЕНЯТЬ ЗДЕСЬ ===== */
const LG_SHOT_LINE_COLOR = '#000000';      // цвет линии (черный) — менять здесь
const LG_SHOT_LINE_W_PX = 0.5;               // толщина линии, px — менять здесь
const LG_SHOT_LINE_OFFSET_PX = 25;         // максимальный визуальный отступ линии от кровли, px — менять здесь
/* ========================= 6 ПОДПИСИ РЕЖИМОВ ========================= */
const CAPTION_SECTION = 'Поперечное сечение выработки';
const CAPTION_LONG = 'Продольный разрез по оси выработки';
const CAPTION_X_PX = 14;        // отступ подписи от левого края, px — менять здесь
const CAPTION_DY_PX = 12;       // отступ подписи от низа поля, px — менять здесь
const CAPTION_FONT_PX = 13;     // кегль подписи, px — менять здесь
const CAPTION_COLOR = '#000000';
const CAPTION_ITALIC = true;

let _lastRes = null;
let _shotBound = false;

/* ===== толщина набрызга: ищем поле толщины, переводим см→м ===== */
function readShotThickness_m(res) {
    const toNum = v => (v === undefined || v === null || v === '') ? NaN : parseFloat(String(v).replace(',', '.'));
    let raw = NaN;
    const fields = Array.from(document.querySelectorAll('input, select'))
        .filter(el => el.type !== 'checkbox' && el.type !== 'radio')
        .filter(el => SHOT_FIELD_RE.test((el.id || '') + ' ' + (el.name || '')));
    const thick = fields.filter(el => SHOT_THICK_RE.test((el.id || '') + ' ' + (el.name || '')));
    for (const el of thick.concat(fields)) {
        const v = toNum(el.value);
        if (!isNaN(v) && v > 0) { raw = v; break; }
    }
    if (isNaN(raw)) {
        for (const k of SHOT_STATE_KEYS) {
            const v = toNum(state[k]);
            if (!isNaN(v) && v > 0) { raw = v; break; }
        }
    }
    if (isNaN(raw)) raw = toNum(res.shotT);
    if (isNaN(raw) || raw <= 0) return SHOT_MIN_M;
    const t = raw > 1 ? raw / 100 : raw;
    return Math.min(SHOT_MAX_M, Math.max(SHOT_MIN_M, t));
}

/* ===== геометрия свода ===== */
function archGeom(res, hw) {
    if (state.arch === 'semi') return { semi: true };
    const Rm = (state.arch === 'v3') ? ARCH_V3_RM * state.B : ARCH_V4_RM * state.B;
    const Rb = (state.arch === 'v3') ? ARCH_V3_RB * state.B : ARCH_V4_RB * state.B;
    const cx_m = hw - Rm;
    const yCb_m = res.h_wall - Math.sqrt(Math.max(0, Math.pow(Rb - Rm, 2) - Math.pow(cx_m, 2)));
    const x_j = cx_m * Rb / (Rb - Rm);
    const y_j = yCb_m + (res.h_wall - yCb_m) * Rb / (Rb - Rm);
    return { semi: false, Rm: Rm, Rb: Rb, cx_m: cx_m, yCb_m: yCb_m, x_j: x_j, y_j: y_j };
}

function roofArcs(g, hw, res, X, Y, px) {
    if (g.semi) return `A ${px(hw)} ${px(hw)} 0 0 1 ${X(hw)} ${Y(res.h_wall)}`;
    return `A ${px(g.Rm)} ${px(g.Rm)} 0 0 1 ${X(-g.x_j)} ${Y(g.y_j)}`
        + ` A ${px(g.Rb)} ${px(g.Rb)} 0 0 1 ${X(g.x_j)} ${Y(g.y_j)}`
        + ` A ${px(g.Rm)} ${px(g.Rm)} 0 0 1 ${X(hw)} ${Y(res.h_wall)}`;
}
/* ===== SVG-path из полигона [{x,y}] (для объединённого контура выработки) =====
   Использует X()/Y() — преобразователи метров модели в пиксели поля.
   Замыкает контур (Z). */
function polygonPath(poly, X, Y) {
    if (!Array.isArray(poly) || poly.length < 3) return '';
    let d = '';
    poly.forEach((p, i) => {
        d += (i === 0 ? 'M ' : ' L ') + X(p.x) + ' ' + Y(p.y);
    });
    return d + ' Z';
}
/* ===== тело анкера (сечение и разрез) ===== */
function anchorBody(type, len_px, px) {
    const G = ANCHOR_GEOM[type];
    if (!G) return '';
    const C = Object.assign({}, ANCHOR_COLORS_DEFAULT, ANCHOR_COLORS[type] || {});
    const rod = C.rod, plate = C.plate, loop = C.loop;
    let s = '';
    const plateX = -px(PLATE_INSET_M);
    const plateW = px(G.plateW), plateH = px(G.plateH), rodW = px(G.rodD);
    s += `<rect x="${plateX - plateW / 2}" y="-${plateH / 2}" width="${plateW}" height="${plateH}" fill="${plate}" stroke="${rod}" stroke-width="${BODY_PLATE_STROKE_W}"/>`;
    if (type === 'friction') {
        const nutH = px(G.nutH), nutD = px(G.nutD), taper = px(G.taper);
        const tip = rodW * FRICTION_TIP_RATIO;
        s += `<line x1="0" y1="0" x2="${len_px - taper}" y2="0" stroke="${rod}" stroke-width="${rodW}" stroke-linecap="round"/>`;
        s += `<polygon points="${len_px - taper},-${rodW / 2} ${len_px},-${tip / 2} ${len_px},${tip / 2} ${len_px - taper},${rodW / 2}" fill="${rod}"/>`;
        s += `<rect x="${plateX - plateW / 2 - nutH}" y="-${nutD / 2}" width="${nutH}" height="${nutD}" fill="${plate}" stroke="${rod}" stroke-width="${NUT_STROKE}"/>`;
    } else if (type === 'hydro') {
        const nutH = px(G.nutH), nutD = px(G.nutD), head = px(G.head);
        s += `<line x1="0" y1="0" x2="${len_px - head}" y2="0" stroke="${rod}" stroke-width="${rodW}" stroke-linecap="round"/>`;
        s += `<line x1="${len_px - head}" y1="0" x2="${len_px}" y2="0" stroke="${rod}" stroke-width="${px(G.tipD)}" stroke-linecap="round"/>`;
        s += `<polygon points="${len_px - head},-${rodW / 2} ${len_px},0 ${len_px - head},${rodW / 2}" fill="${rod}" opacity="0.5"/>`;
        s += `<rect x="${plateX - plateW / 2 - nutH}" y="-${nutD / 2}" width="${nutH}" height="${nutD}" fill="${rod}" stroke="${rod}" stroke-width="${NUT_STROKE}"/>`;
    } else if (type === 'steel-poly') {
        const nutH = px(G.nutH), nutD = px(G.nutD);
        s += `<line x1="0" y1="0" x2="${len_px}" y2="0" stroke="${rod}" stroke-width="${rodW}" stroke-linecap="round"/>`;
        const ribs = Math.max(1, Math.floor(len_px / G.ribEvery));
        for (let i = 1; i < ribs; i++) {
            const rx = i * (len_px / ribs);
            s += `<line x1="${rx - G.ribHalf}" y1="-${rodW / 2}" x2="${rx + G.ribHalf}" y2="${rodW / 2}" stroke="${rod}" stroke-width="1"/>`;
            s += `<line x1="${rx + G.ribHalf}" y1="-${rodW / 2}" x2="${rx - G.ribHalf}" y2="${rodW / 2}" stroke="${rod}" stroke-width="1"/>`;
        }
        s += `<rect x="${plateX - plateW / 2 - nutH}" y="-${nutD / 2}" width="${nutH}" height="${nutD}" fill="${plate}" stroke="${rod}" stroke-width="${NUT_STROKE}"/>`;
    } else if (type === 'concrete') {
        const loopExt = px(G.loopW), loopH = px(G.loopH);
        s += `<line x1="0" y1="0" x2="${len_px}" y2="0" stroke="${rod}" stroke-width="${rodW}" stroke-linecap="round"/>`;
        const ribs = Math.max(1, Math.floor(len_px / G.ribEvery));
        for (let i = 1; i < ribs; i++) {
            const rx = i * (len_px / ribs);
            s += `<line x1="${rx - G.ribHalf}" y1="-${rodW / 2}" x2="${rx + G.ribHalf}" y2="${rodW / 2}" stroke="${rod}" stroke-width="1"/>`;
            s += `<line x1="${rx + G.ribHalf}" y1="-${rodW / 2}" x2="${rx - G.ribHalf}" y2="${rodW / 2}" stroke="${rod}" stroke-width="1"/>`;
        }
        s += `<path d="M 0 0 C ${-loopExt} -${loopH / 2}, ${-loopExt} ${loopH / 2}, 0 ${px(0.04)}" fill="none" stroke="${loop}" stroke-width="${G.loopStroke}"/>`;
        s += `<path d="M 0 ${px(0.04)} C ${-loopExt * 1.1} ${px(0.04) + loopH / 2}, ${-loopExt * 1.1} ${px(0.04) - loopH / 2}, 0 0" fill="none" stroke="${loop}" stroke-width="${G.loopStroke}"/>`;
    }
    s += `<line x1="0" y1="0" x2="${-px(TAIL_OUT_M)}" y2="0" stroke="${rod}" stroke-width="${rodW}" stroke-linecap="round"/>`;
    return s;
}

/* ===== фон массива: крап и трещины ===== */
function rockLayer(W, H) {
    let seed = ROCK_SEED;
    const random = () => { const x = Math.sin(seed++) * 10000; return x - Math.floor(x); };
    const between = r => r[0] + random() * (r[1] - r[0]);
    let s = `<rect x="0" y="0" width="${W}" height="${H}" fill="url(#rock-bg)"/>`;
    for (let i = 0; i < SPECK_COUNT; i++) {
        const tx = random() * W, ty = random() * H, type = random();
        if (type < SPECK_DOT_SHARE) {
            s += `<circle cx="${tx}" cy="${ty}" r="${between(SPECK_DOT_R)}" fill="#777" opacity="${between(SPECK_DOT_OP)}"/>`;
        } else {
            const len = type < SPECK_SHORT_SHARE ? between(SPECK_SHORT_LEN) : between(SPECK_LONG_LEN);
            const a = random() * 360;
            const col = type < SPECK_SHORT_SHARE ? SPECK_SHORT_COLOR : SPECK_LONG_COLOR;
            s += `<line x1="${tx}" y1="${ty}" x2="${tx + Math.cos(a) * len}" y2="${ty + Math.sin(a) * len}" stroke="${col}" stroke-width="${SPECK_WIDTH}" opacity="${between(SPECK_DOT_OP)}"/>`;
        }
    }
    const crackLine = (x0, y0, x1, y1, segs, jit) => {
        let d = '';
        for (let k = 0; k <= segs; k++) {
            const t = k / segs;
            let mx = x0 + (x1 - x0) * t, my = y0 + (y1 - y0) * t;
            if (k > 0 && k < segs) {
                const pxl = -(y1 - y0), pyl = (x1 - x0), pl = Math.hypot(pxl, pyl) || 1;
                const j = (random() - 0.5) * 2 * jit;
                mx += (pxl / pl) * j; my += (pyl / pl) * j;
            }
            d += (k === 0 ? 'M ' : ' L ') + mx.toFixed(1) + ' ' + my.toFixed(1);
        }
        return d;
    };
    const edgePoint = sd => {
        const t = between(CRACK_EDGE_PAD);
        if (sd === 0) return { x: t * W, y: 0 };
        if (sd === 1) return { x: W, y: t * H };
        if (sd === 2) return { x: t * W, y: H };
        return { x: 0, y: t * H };
    };
    const nT = Math.round(between(CRACK_T_COUNT));
    for (let c = 0; c < nT; c++) {
        const s0 = Math.floor(random() * 4), s1 = (s0 + 1 + Math.floor(random() * 2)) % 4;
        const p0 = edgePoint(s0), p1 = edgePoint(s1);
        const dMain = crackLine(p0.x, p0.y, p1.x, p1.y, CRACK_MAIN_SEGS, CRACK_MAIN_JIT);
        const tB = between(CRACK_BRANCH_AT);
        const bx = p0.x + (p1.x - p0.x) * tB, by = p0.y + (p1.y - p0.y) * tB;
        const dx = p1.x - p0.x, dy = p1.y - p0.y, dl = Math.hypot(dx, dy) || 1;
        const nx = -dy / dl, ny = dx / dl, dir = random() < 0.5 ? 1 : -1;
        const bl = between(CRACK_BRANCH_LEN) * Math.min(W, H);
        const dBr = crackLine(bx, by, bx + nx * dir * bl, by + ny * dir * bl, CRACK_BRANCH_SEGS, CRACK_BRANCH_JIT);
        const w = between(CRACK_WIDTH);
        s += `<path d="${dMain}" fill="none" stroke="${CRACK_COLOR}" stroke-width="${w}" opacity="${CRACK_MAIN_OP}" stroke-linecap="round"/>`;
        s += `<path d="${dBr}" fill="none" stroke="${CRACK_COLOR}" stroke-width="${w * 0.85}" opacity="${CRACK_BRANCH_OP}" stroke-linecap="round"/>`;
    }
    return s;
}

function captionSVG(text, H) {
    const style = CAPTION_ITALIC ? ' font-style="italic"' : '';
    return `<text x="${CAPTION_X_PX}" y="${H - CAPTION_DY_PX}" font-family="system-ui, -apple-system, sans-serif" font-size="${CAPTION_FONT_PX}"${style} fill="${CAPTION_COLOR}" text-anchor="start">${text}</text>`;
}

function isWholeMeter(v) { return Math.abs(v - Math.round(v)) < 1e-9; }

/* ===== САНИТАР SVG: лечит «пробельные» дефекты строк =====
   Убирает брак вставки: `id= "rock-bg "`, `stop-color= "#… "/ >`, `</defs >`.
   Без этого браузер не находит фон/узоры по id — и массив с выработкой
   «исчезают» (белое на белом). Работает автоматически при каждой отрисовке. */
function sanitizeSVG(s) {
    return s
        .replace(/([A-Za-z][\w:-]*)\s*=\s*"/g, '$1="')
        .replace(/="\s*([^"]*?)\s"/g, '="$1"')
        .replace(/\/\s+>/g, '/>')
        .replace(/<\s*\/\s*([A-Za-z][\w-]*)\s*>/g, '</$1>');
}

export function drawSVG(res) {
    const svg = $('svg-canvas');
    if (!svg || !res) return;
    const container = svg.parentElement;
    const W = container.clientWidth, H = container.clientHeight;
    if (!W || !H) return;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    _lastRes = res;

    /* ===== ГЛОБАЛЬНЫЙ СЛУШАТЕЛЬ: обновляет режим вида перед перерисовкой ===== */
    if (!_shotBound) {
        _shotBound = true;
        document.addEventListener('input', e => {
            const el = e.target;
            if (!el || !el.tagName) return;
            const key = ((el.id || '') + ' ' + (el.name || '')).toLowerCase();
            if (SHOT_FIELD_RE.test(key) && _lastRes) {
                requestAnimationFrame(() => {
                    // Принудительно читаем текущий активный вид из DOM
                    const btns = Array.from(document.querySelectorAll('.view-switcher .view-btn'));
                    const activeBtn = btns.find(b => b.classList.contains('active'));
                    if (activeBtn && activeBtn.dataset.view === 'long') {
                        _lastRes.viewMode = 'long';
                    } else {
                        _lastRes.viewMode = 'section';
                    }
                    drawSVG(_lastRes);
                });
            }
        }, true);
    }

    const mode = res.viewMode === 'long' ? 'long' : 'section';
    const hw = state.B / 2;
    const hasBolts = !!state.hasBolts;
    const noBolts = (mode === 'section' && !hasBolts);
    const boltExt = (typeof res.ext_len === 'number' && res.ext_len > 0) ? res.ext_len : (state.boltLen || 0);
    const g = archGeom(res, hw);
    const ring = res.anchors_arr || [];
    const Hexc = Math.max(0.1, res.h_wall + res.h_arch);   // высота выработки, м
    let LONG_L = state.len > 0 ? state.len : LG_DEFAULT_L_M;

    /* ---- низ плашки табличек/кнопок (px от верха поля) ---- */
    let tB = 0;
    const cr = container.getBoundingClientRect();
    ['params-table', 'mats-mini', 'lag-table', 'tbl-materials', 'support-col', 'tables-row'].forEach(id => {
        const el = document.getElementById(id);
        if (!el || el.offsetParent === null) return;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        if (r.right <= cr.left || r.left >= cr.right) return;
        const b = r.bottom - cr.top;
        if (b > H * TABLE_MAX_SHARE) return;
        if (b > tB) tB = b;
    });
    tB = Math.max(0, Math.min(tB, H * TABLE_MAX_SHARE));

    /* ==================================================================
       РАСЧЁТ МАСШТАБА И ПОЛОЖЕНИЯ — ТРИ РЕЖИМА, ВСЕ ПРИВЯЗКИ В px
       ================================================================== */
    let scale = 1, offsetX = 0, offsetY = 0, minX = 0, maxY = Hexc;
    let floorY = H - 100;      // позиция почвы, px от верха (переопределяется ниже)
    let railY = H - 80;        // позиция линейки ширины, px
    let textY = H - 60;        // позиция текста ширины, px
    let xH = 60;               // позиция линейки высоты, px от левого края

    if (noBolts) {
        /* --- 1.2 СЕЧЕНИЕ БЕЗ КРЕПИ: бока и низ намертво в px --- */
        const Bm = Math.max(0.1, state.B);
        const spanPx = Math.max(10, W - 2 * NB_SIDE_PX);   // ширина выработки в px — фиксирована
        scale = spanPx / Bm;                               // меняется только цена деления линейки
        floorY = H - NB_BOT_TEXT_PX - NB_TEXT_RAIL_PX - NB_RAIL_GROUND_PX;
        railY = H - NB_BOT_TEXT_PX - NB_TEXT_RAIL_PX;
        textY = H - NB_BOT_TEXT_PX;
        const roofY = floorY - Hexc * scale;
        if (roofY < tB + NB_TOP_BTN_PX) {
            // fallback: кровля упёрлась в кнопки — сжимаем, почва остаётся на месте
            const sH = (floorY - tB - NB_TOP_BTN_PX) / Hexc;
            const sW = (W - 2 * NB_FB_SIDE_PX) / Bm;
            scale = Math.min(sH, sW);
        }
        if (!isFinite(scale) || scale <= 0) scale = 1;
        minX = 0; maxY = Hexc;
        offsetX = W / 2;                       // ось выработки строго по центру поля
        offsetY = floorY - Hexc * scale;
        xH = Math.max(NB_H_MIN_PX, offsetX - hw * scale - NB_H_RAIL_PX);

    } else if (mode === 'section') {
        /* --- 1.3 СЕЧЕНИЕ С АНКЕРАМИ: контент вписан по px и прижат вправо --- */
        let bx0 = -hw, bx1 = hw, by1 = Hexc;   // габариты контента с телами анкеров, м
        ring.forEach(a => {
            bx0 = Math.min(bx0, a.x + a.nx * boltExt);
            bx1 = Math.max(bx1, a.x + a.nx * boltExt);
            by1 = Math.max(by1, a.y + a.ny * boltExt);
        });
        floorY = H - SB_BOT_TEXT_PX - SB_TEXT_RAIL_PX - SB_RAIL_GROUND_PX;
        railY = H - SB_BOT_TEXT_PX - SB_TEXT_RAIL_PX;
        textY = H - SB_BOT_TEXT_PX;
        const availW = Math.max(10, W - SB_LEFT_PX - SB_RIGHT_PX);
        const availH = Math.max(10, floorY - tB - SB_TOP_PX);
        scale = Math.min(availW / Math.max(0.1, bx1 - bx0), availH / Math.max(0.1, by1));
        if (!isFinite(scale) || scale <= 0) scale = 1;
        minX = 0; maxY = by1;
        offsetX = W - SB_RIGHT_PX - bx1 * scale;   // прижим вправо
        offsetY = floorY - by1 * scale;            // почва на фиксированной px-позиции
                // Линейка высоты — на расстоянии SB_H_RAIL_PX от ЛЕВОГО края контента
                // (контент = выработка + тела анкеров; bx0 — левая граница контента в метрах).
                // Раньше xH был жёстко у края поля; теперь — привязан к анкерам/боку.
                const contentLeftPx = offsetX + (bx0 - minX) * scale;   // экранный X левой границы контента
                xH = Math.max(SB_H_RAIL_PX, contentLeftPx - SB_H_RAIL_PX);

    } else {
        /* --- 1.4 РАЗРЕЗ: забой прижат вправо, длина тянется влево --- */
        const cyTop = state.H + (hasBolts ? boltExt : 0);       // верх контента, м
        const availH = Math.max(10, H - tB - LG_TOP_PX - LG_BOT_PX);
        const sV = availH / Math.max(0.1, cyTop);               // масштаб по высоте
        const availW = Math.max(10, W - LG_LEFT_PX - LG_RIGHT_PX);
        const spanM = availW / sV;                              // сколько метров влезает по ширине
        LONG_L = Math.max(LG_MIN_L_M, spanM - LG_FACE_ROCK_M - LG_TAIL_M);
        scale = Math.min(sV, availW / (LONG_L + LG_FACE_ROCK_M + LG_TAIL_M));
        if (!isFinite(scale) || scale <= 0) scale = 1;
        minX = -LG_TAIL_M; maxY = cyTop;
        floorY = H - LG_BOT_PX;
        offsetX = LG_LEFT_PX;                    // левый обрыв кровли на границе левого поля
        offsetY = floorY - cyTop * scale;
        xH = LG_H_RAIL_PX;
    }

    const px = v => v * scale;
    const X = mm => offsetX + (mm - minX) * scale;
    const Y = mm => offsetY + (maxY - mm) * scale;
    const halo = `stroke="${HALO_COLOR}" stroke-width="${HALO_W_PX}" stroke-opacity="${HALO_OP}" paint-order="stroke"`;

    let svgHTML = `<defs>
<radialGradient id="rock-bg" cx="50%" cy="50%" r="75%">
<stop offset="0%" stop-color="${ROCK_INNER}"/><stop offset="100%" stop-color="${ROCK_OUTER}"/>
</radialGradient>
<radialGradient id="contact-zone" cx="50%" cy="50%" r="50%">
<stop offset="0%" stop-color="${CONTACT_INNER}" stop-opacity="${CONTACT_INNER_OP}"/><stop offset="100%" stop-color="${ROCK_OUTER}" stop-opacity="0"/>
</radialGradient>
<pattern id="mesh-pattern" width="${MESH_CELL}" height="${MESH_CELL}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
<path d="M 0 0 L ${MESH_CELL} ${MESH_CELL} M ${MESH_CELL} 0 L 0 ${MESH_CELL}" stroke="${MESH_COLOR}" stroke-width="${MESH_STROKE}"/>
</pattern>
<pattern id="face-hatch" width="${FACE_CELL}" height="${FACE_CELL}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
<line x1="0" y1="0" x2="0" y2="${FACE_CELL}" stroke="${FACE_COLOR}" stroke-width="${FACE_STROKE}" opacity="${FACE_OPACITY}"/>
</pattern>
</defs>`;
    svgHTML += rockLayer(W, H);

    /* ======================= СЕЧЕНИЕ ======================= */
    if (mode === 'section') {
        /* Контур выработки в сечении:
           • если есть объединённый полигон (выработка ∪ ручные контуры «Сечения») —
             рисуем его (шаг 2 сохранил его в res.unionPoly);
           • иначе — стандартный контур по B, H, своду (как раньше). */
        let pathD;
        if (Array.isArray(res.unionPoly) && res.unionPoly.length >= 3) {
            pathD = polygonPath(res.unionPoly, X, Y);
        } else {
            pathD = `M ${X(-hw)} ${Y(0)} L ${X(hw)} ${Y(0)} L ${X(hw)} ${Y(res.h_wall)}`;
            if (g.semi) pathD += ` A ${px(hw)} ${px(hw)} 0 0 0 ${X(-hw)} ${Y(res.h_wall)}`;
            else pathD += ` A ${px(g.Rm)} ${px(g.Rm)} 0 0 0 ${X(g.x_j)} ${Y(g.y_j)}`
                        + ` A ${px(g.Rb)} ${px(g.Rb)} 0 0 0 ${X(-g.x_j)} ${Y(g.y_j)}`
                        + ` A ${px(g.Rm)} ${px(g.Rm)} 0 0 0 ${X(-hw)} ${Y(res.h_wall)}`;
            pathD += ` L ${X(-hw)} ${Y(0)} Z`;
        }
        svgHTML += `<path d="${pathD}" fill="none" stroke="url(#contact-zone)" stroke-width="${px(CONTACT_WIDTH_M)}" opacity="${CONTACT_OPACITY}"/>`;
        svgHTML += `<path d="${pathD}" fill="${VOID_FILL}" stroke="none"/>`;

                /* Набрызг в сечении:
                   • есть ручные контуры → рисуем по boundaryPath (рёбра на границе union);
                   • нет контуров → старая логика: маска по всему pathD. */
                const sectionContoursDraw = Array.isArray(state.mergedContoursSection)
                    ? state.mergedContoursSection.filter(c => Array.isArray(c) && c.length >= 3)
                    : [];
                const hasManualContours = sectionContoursDraw.length > 0;

                                /* ===== ПУТЬ ДЛЯ НАБРЫЗГА/СЕТКИ ПО РУЧНЫМ КОНТУРАМ =====
                                   Используем сам unionPoly (единый замкнутый контур без самопересечений) —
                                   это устраняет швы/зубцы/висящие куски, которые были при сборке рёбер.
                                   Почву и (для сетки) участок ниже yEndMesh вырезаем МАСКОЙ. */

                                // Нижняя граница сетки (уровень нижнего анкера минус свисание)
                                const offMesh = state.hasFrame ? MESH_SAG_FRAME : MESH_SAG_MESH;
                                const minY_m = ring.length ? Math.min(...ring.map(a => a.y)) : 0;
                                const yEndMesh = Math.max(0, minY_m - offMesh);

                                // Путь union-полигона (единый замкнутый контур)
                                let unionPath = '';
                                if (hasManualContours && Array.isArray(res.unionPoly) && res.unionPoly.length >= 3) {
                                    unionPath = polygonPath(res.unionPoly, X, Y);
                                }

                        if (state.hasShot) {
                            const t_px = px(readShotThickness_m(res));
                            if (hasManualContours && unionPath) {
                                // Есть контуры: набрызг по unionPath (единый контур), маска — pathD (union),
                                // но вырезаем полосу почвы (прямоугольник под y = 0 на всю ширину поля).
                                                                const mid = "shot-mask-" + Math.random().toString(36).slice(2, 7);
                                                                // Вырезаем полосу НАД почвой (высотой t_m), но ТОЛЬКО по ширине почвы
                                                                // (от левого до правого края выработки на уровне y=0), чтобы:
                                                                //  • убрать набрызг, лежащий на почве (верхняя половина полосы);
                                                                //  • НЕ срезать вертикальные полосы набрызга по бокам (они выше/сбоку).
                                                                const t_m = readShotThickness_m(res);
                                                                // Ширина почвы: от min до max X среди точек union с y ≈ 0.
                                                                // Если таких нет — берём всю ширину выработки (±hw).
                                                                let soilMinX = -hw, soilMaxX = hw;
                                                                if (Array.isArray(res.unionPoly)) {
                                                                    const soilXs = res.unionPoly.filter(p => Math.abs(p.y) < 1e-6).map(p => p.x);
                                                                    if (soilXs.length >= 2) {
                                                                        soilMinX = Math.min(...soilXs);
                                                                        soilMaxX = Math.max(...soilXs);
                                                                    }
                                                                }
                                                                                // Отступ от краёв почвы, чтобы не задеть вертикальные полосы набрызга на боках.
                                                                                const SOIL_INSET_M = 0.1;   // отступ от боков почвы, м — менять здесь
                                                                                const soilRectX = X(soilMinX + SOIL_INSET_M);
                                                                                const soilRectW = Math.max(0, X(soilMaxX - SOIL_INSET_M) - soilRectX);
                                                                                svgHTML += `<defs><mask id="${mid}">`
                                                                                    + `<path d="${pathD}" fill="#fff"/>`
                                                                                    // вырезаем полосу от y=0 вверх на t_m, по ширине почвы (с отступом от боков)
                                                                                    + `<rect x="${soilRectX}" y="${Y(t_m)}" width="${soilRectW}" height="${Math.max(0, Y(0) - Y(t_m))}" fill="#000"/>`
                                                                                    + `</mask></defs>`;
                                                                svgHTML += `<g mask="url(#${mid})"><path d="${unionPath}" fill="none" stroke="${SHOT_COLOR}" stroke-width="${t_px * 2}" stroke-linejoin="round" stroke-linecap="butt" opacity="${SHOT_OPACITY}"/></g>`;
                            } else {
                                // Нет контуров: старая логика — по всему pathD
                                const mid = "shot-mask-" + Math.random().toString(36).slice(2, 7);
                                svgHTML += `<defs><mask id="${mid}"><path d="${pathD}" fill="#fff"/></mask></defs>`;
                                const sp = `M ${X(-hw)} ${Y(0)} L ${X(-hw)} ${Y(res.h_wall)}` + roofArcs(g, hw, res, X, Y, px) + ` L ${X(hw)} ${Y(0)}`;
                                svgHTML += `<g mask="url(#${mid})"><path d="${sp}" fill="none" stroke="${SHOT_COLOR}" stroke-width="${t_px * 2}" stroke-linejoin="round" stroke-linecap="butt" opacity="${SHOT_OPACITY}"/></g>`;
                            }
                        }
        svgHTML += `<path d="${pathD}" fill="none" stroke="${CONTOUR_COLOR}" stroke-width="${CONTOUR_W_PX}" stroke-linejoin="round"/>`;

                        if ((state.hasMesh || state.hasFrame) && hasBolts && ring.length > 0) {
                            const m_px = px(MESH_THICK_M);
                            if (hasManualContours && unionPath) {
                                // Есть контуры: сетка по unionPath, маска — pathD (union),
                                // вырезаем почву (ниже y=0) И участок ниже yEndMesh.
                                const mid = "mesh-mask-" + Math.random().toString(36).slice(2, 7);
                                svgHTML += `<defs><mask id="${mid}">`
                                    + `<path d="${pathD}" fill="#fff"/>`
                                    // вырезаем всё, что ниже уровня yEndMesh (включая почву, если yEndMesh >= 0)
                                    + `<rect x="0" y="${Y(yEndMesh)}" width="${W}" height="${H - Y(yEndMesh)}" fill="#000"/>`
                                    + `</mask></defs>`;
                                svgHTML += `<g mask="url(#${mid})"><path d="${unionPath}" fill="none" stroke="url(#mesh-pattern)" stroke-width="${m_px * 2}" stroke-linejoin="round" stroke-linecap="butt"/></g>`;
                            } else {
                                // Нет контуров: старая логика (по анкерам, маска по pathD) — без изменений
                                const off = state.hasFrame ? MESH_SAG_FRAME : MESH_SAG_MESH;
                                const minY_m = Math.min(...ring.map(a => a.y));
                                const yEnd = Math.max(0, minY_m - off);
                                const hasRoof = ring.some(a => a.y >= res.h_wall - MESH_ROOF_TOL);
                                const contourX = y => {
                                    if (y <= res.h_wall) return hw;
                                    if (g.semi) return Math.sqrt(Math.max(0, hw * hw - Math.pow(y - res.h_wall, 2)));
                                    if (y <= g.y_j) return g.cx_m + Math.sqrt(Math.max(0, g.Rm * g.Rm - Math.pow(y - res.h_wall, 2)));
                                    return Math.sqrt(Math.max(0, g.Rb * g.Rb - Math.pow(y - g.yCb_m, 2)));
                                };
                                const mid = "mesh-mask-" + Math.random().toString(36).slice(2, 7);
                                svgHTML += `<defs><mask id="${mid}"><path d="${pathD}" fill="#fff"/></mask></defs>`;
                                let mp = '';
                                if (hasRoof) {
                                    const xE = contourX(yEnd);
                                    if (yEnd <= res.h_wall) {
                                        mp = `M ${X(-hw)} ${Y(yEnd)} L ${X(-hw)} ${Y(res.h_wall)}` + roofArcs(g, hw, res, X, Y, px) + ` L ${X(hw)} ${Y(yEnd)}`;
                                    } else if (g.semi) {
                                        mp = `M ${X(-xE)} ${Y(yEnd)} A ${px(hw)} ${px(hw)} 0 0 1 ${X(xE)} ${Y(yEnd)}`;
                                    } else if (yEnd <= g.y_j) {
                                        mp = `M ${X(-xE)} ${Y(yEnd)} A ${px(g.Rm)} ${px(g.Rm)} 0 0 1 ${X(-g.x_j)} ${Y(g.y_j)}`
                                           + ` A ${px(g.Rb)} ${px(g.Rb)} 0 0 1 ${X(g.x_j)} ${Y(g.y_j)}`
                                           + ` A ${px(g.Rm)} ${px(g.Rm)} 0 0 1 ${X(xE)} ${Y(yEnd)}`;
                                    } else {
                                        mp = `M ${X(-xE)} ${Y(yEnd)} A ${px(g.Rb)} ${px(g.Rb)} 0 0 1 ${X(xE)} ${Y(yEnd)}`;
                                    }
                                } else {
                                    mp = `M ${X(-hw)} ${Y(yEnd)} L ${X(-hw)} ${Y(res.h_wall)} M ${X(hw)} ${Y(res.h_wall)} L ${X(hw)} ${Y(yEnd)}`;
                                }
                                svgHTML += `<g mask="url(#${mid})"><path d="${mp}" fill="none" stroke="url(#mesh-pattern)" stroke-width="${m_px * 2}" stroke-linejoin="round" stroke-linecap="butt"/></g>`;
                            }
                        }

        if (hasBolts) {
            ring.forEach(a => {
                const len_px = px(boltExt);
                const angle = Math.atan2(-a.ny, a.nx) * 180 / Math.PI;
                svgHTML += `<g transform="translate(${X(a.x)}, ${Y(a.y)}) rotate(${angle})">${anchorBody(state.boltType, len_px, px)}</g>`;
            });
        }

        /* ЛИНЕЙКА ШИРИНЫ — на фиксированной px-позиции (railY / textY) */
        svgHTML += `<line x1="${X(-hw)}" y1="${railY}" x2="${X(hw)}" y2="${railY}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        svgHTML += `<line x1="${X(-hw)}" y1="${railY - TICK_END_PX}" x2="${X(-hw)}" y2="${railY + TICK_END_PX}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        svgHTML += `<line x1="${X(hw)}" y1="${railY - TICK_END_PX}" x2="${X(hw)}" y2="${railY + TICK_END_PX}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        for (let i = 1; i * TICK_STEP_M < state.B; i++) {
            const d = i * TICK_STEP_M;
            const tl = isWholeMeter(d) ? TICK_BIG_PX : TICK_SMALL_PX;
            svgHTML += `<line x1="${X(-hw + d)}" y1="${railY}" x2="${X(-hw + d)}" y2="${railY - tl}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        }
        svgHTML += `<text x="${X(0)}" y="${textY}" font-family="sans-serif" font-size="${DIM_FONT_PX}" fill="${DIM_COLOR}" text-anchor="middle" ${halo}>${fmt(state.B, 3)} м</text>`;

        /* Геометрия линейки ширины для полей «Ориентировка» (читает app.js) */
        window.__orientationGeom = {
            leftX:  X(-hw),   // px-координата левого конца линейки ширины
            rightX: X(hw),    // px-координата правого конца линейки ширины
            railY:  railY     // px-координата самой линейки
        };

        /* ЛИНЕЙКА ВЫСОТЫ — на фиксированной px-позиции xH */
        svgHTML += `<line x1="${xH}" y1="${Y(0)}" x2="${xH}" y2="${Y(Hexc)}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        svgHTML += `<line x1="${xH - TICK_END_PX}" y1="${Y(0)}" x2="${xH + TICK_END_PX}" y2="${Y(0)}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        svgHTML += `<line x1="${xH - TICK_END_PX}" y1="${Y(Hexc)}" x2="${xH + TICK_END_PX}" y2="${Y(Hexc)}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        for (let i = 1; i * TICK_STEP_M < Hexc; i++) {
            const d = i * TICK_STEP_M;
            const tl = isWholeMeter(d) ? TICK_BIG_PX : TICK_SMALL_PX;
            svgHTML += `<line x1="${xH}" y1="${Y(d)}" x2="${xH + tl}" y2="${Y(d)}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        }
        svgHTML += `<text x="${xH - H_TEXT_DX_PX}" y="${Y(Hexc / 2)}" font-family="sans-serif" font-size="${DIM_FONT_PX}" fill="${DIM_COLOR}" text-anchor="middle" ${halo} transform="rotate(-90, ${xH - H_TEXT_DX_PX}, ${Y(Hexc / 2)})">${fmt(state.H, 3)} м</text>`;

        /* фактическое расстояние от почвы до нижнего анкера */
        if (hasBolts && state.boltScheme === 'walls' && typeof res.factDistFloor === 'number' && res.factDistFloor !== null) {
            const yDist = Math.round(res.factDistFloor * SB_FACT_ROUND) / SB_FACT_ROUND;
            const lineX = X(hw - SB_FACT_INSET_M), anchorY = Y(res.factDistFloor);
            svgHTML += `<line x1="${lineX}" y1="${Y(0)}" x2="${lineX}" y2="${anchorY}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
            svgHTML += `<line x1="${lineX - TICK_END_PX}" y1="${Y(0)}" x2="${lineX + TICK_END_PX}" y2="${Y(0)}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
            svgHTML += `<line x1="${lineX - TICK_END_PX}" y1="${anchorY}" x2="${lineX + TICK_END_PX}" y2="${anchorY}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
            const txt = `${fmt(yDist, 1)} м`;
            const aw = txt.length * DIM_FONT_PX * SB_FACT_CHAR_W;
            const yMid = (Y(0) + anchorY) / 2 + DIM_FONT_PX * SB_FACT_BASELINE;
            let ta = "end", tx = lineX - SB_FACT_GAP_PX;
            if (tx - aw < X(-hw) + SB_FACT_FLIP_PX) { ta = "start"; tx = lineX + SB_FACT_GAP_PX; }
            svgHTML += `<text x="${tx}" y="${yMid}" font-family="sans-serif" font-size="${DIM_FONT_PX}" fill="${DIM_COLOR}" text-anchor="${ta}">${txt}</text>`;
        }
        svgHTML += captionSVG(CAPTION_SECTION, H);
    }

    /* ======================= РАЗРЕЗ ======================= */
    if (mode === 'long') {
        const L = LONG_L, Hm = state.H;
        const x0 = X(-LG_TAIL_M), xL = X(L), yTop = Y(Hm), yBot = Y(0);
        const voidW = xL - x0, voidH = yBot - yTop;

        /* ===== ПАТТЕРНЫ СЕТКИ/КАРКАСА (как раньше) ===== */
        svgHTML += `<defs>
<pattern id="lg-mesh" width="${LG_MESH_CELL_PX}" height="${LG_MESH_CELL_PX}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
<path d="M 0 0 L ${LG_MESH_CELL_PX} ${LG_MESH_CELL_PX} M ${LG_MESH_CELL_PX} 0 L 0 ${LG_MESH_CELL_PX}" stroke="${LG_MESH_COL}" stroke-width="${LG_MESH_W_PX}"/>
</pattern>
<pattern id="lg-frame" width="${LG_FRAME_CELL_PX}" height="${LG_FRAME_CELL_PX}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
<path d="M 0 0 L ${LG_FRAME_CELL_PX} ${LG_FRAME_CELL_PX} M ${LG_FRAME_CELL_PX} 0 L 0 ${LG_FRAME_CELL_PX}" stroke="${LG_MESH_COL}" stroke-width="${LG_FRAME_W_PX}"/>
</pattern>
<pattern id="lg-mesh-dash" width="${LG_MESH_CELL_PX}" height="${LG_MESH_CELL_PX}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
<path d="M 0 0 L ${LG_MESH_CELL_PX} ${LG_MESH_CELL_PX} M ${LG_MESH_CELL_PX} 0 L 0 ${LG_MESH_CELL_PX}" stroke="${LG_MESH_COL}" stroke-width="${MESH_DASH_PX}" stroke-dasharray="${DASH_MESH}"/>
</pattern>
<pattern id="lg-frame-dash" width="${LG_FRAME_CELL_PX}" height="${LG_FRAME_CELL_PX}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
<path d="M 0 0 L ${LG_FRAME_CELL_PX} ${LG_FRAME_CELL_PX} M ${LG_FRAME_CELL_PX} 0 L 0 ${LG_FRAME_CELL_PX}" stroke="${LG_MESH_COL}" stroke-width="${FRAME_DASH_PX}" stroke-dasharray="${DASH_FRAME}"/>
</pattern>
</defs>`;

        /* ===== ОТСТАВАНИЯ ДЛЯ РИСОВКИ В РАЗРЕЗЕ ===== */
        const num = (v, d) => (isFinite(v) && v >= 0) ? v : d;
        const lagMode = !!res.lagMode;
        const lags = res.lags || {};
        let lagBolts, lagMesh, lagShot;
        if (lagMode) {
            lagBolts = num(+lags.bolts, state.boltStep > 0 ? state.boltStep : 0.9);
            if (state.hasFrame) {
                lagMesh = lagBolts;
            } else {
                let rawMesh = num(+lags.mesh, lagBolts);
                if (state.boltStep > 0) {
                    let k = Math.round((rawMesh - lagBolts) / state.boltStep);
                    if (k < 0) k = 0;
                    rawMesh = lagBolts + k * state.boltStep;
                }
                lagMesh = Math.round(rawMesh * 100) / 100;
            }
            let rawShot = num(+lags.shot, 5);
            if ((state.hasMesh || state.hasFrame) && rawShot < lagMesh) rawShot = lagMesh;
            lagShot = rawShot;
        } else {
            lagBolts = 2; lagMesh = 4; lagShot = 6;
        }

        /* ===== UNION: прямоугольник разреза ∪ ручные контуры «Разреза» ===== */
        const longContours = Array.isArray(state.mergedContoursLong)
            ? state.mergedContoursLong.filter(c => Array.isArray(c) && c.length >= 3)
            : [];
        const hasLongContours = longContours.length > 0;

        const longRectPoly = [
            { x: -LG_TAIL_M, y: 0 },
            { x: L,           y: 0 },
            { x: L,           y: Hm },
            { x: -LG_TAIL_M, y: Hm }
        ];

        let unionLongPoly = null;
        if (hasLongContours) {
            unionLongPoly = unionWithContours(longRectPoly, longContours);
            state.unionLongPoly = unionLongPoly;
        } else {
            state.unionLongPoly = null;
        }

        // Базовый полигон выработки в разрезе: union или прямоугольник
        const basePoly = (hasLongContours && unionLongPoly) ? unionLongPoly : longRectPoly;

        /* ===== ЗАЛИВКА ВЫРАБОТКИ ===== */
        let unionLongPath = '';
        if (hasLongContours && unionLongPoly) {
            unionLongPath = polygonPath(unionLongPoly, X, Y);
            svgHTML += `<path d="${unionLongPath}" fill="${VOID_FILL}" stroke="none"/>`;
        } else {
            svgHTML += `<rect x="${x0}" y="${yTop}" width="${voidW}" height="${voidH}" fill="${VOID_FILL}"/>`;
        }

                        /* ===== НАБРЫЗГ (полигонно) ===== */
                        const shotOn = !!state.hasShot;
                        const shotXMax_m = shotOn ? (L - lagShot) : -LG_TAIL_M;

                        // Максимальная Y контура (+ запас) — для верхних границ прямоугольников отсечения
                        // (набрызг, сетка, каркас). Объявлено ДО if(shotOn) — доступно везде в ветке разреза.
                        let maxY_base = Hm;
                        if (Array.isArray(basePoly)) basePoly.forEach(p => { if (p.y > maxY_base) maxY_base = p.y; });

                        // ЗАЛИВКА набрызга — полигон (пересечение basePoly с X-участком набрызга)
                        if (shotOn) {
                            const shotPoly = clipPolyByRect(basePoly, -LG_TAIL_M, shotXMax_m, 0, maxY_base + 0.5);
                            if (shotPoly.length >= 3) {
                                const shotPath = polygonPath(shotPoly, X, Y);
                                svgHTML += `<path d="${shotPath}" fill="${LG_SHOT_COL}" opacity="${LG_SHOT_OP}" stroke="none"/>`;
                            }
                        }

        /* ===== РЯДЫ АНКЕРОВ ===== */
        let rowsAll = [];
        if (hasBolts && state.boltStep > 0) {
            for (let k = 0; k < LG_MAX_ROWS; k++) {
                const xm = L - lagBolts - k * state.boltStep;
                if (xm < LG_LEFT_ROOF_M) break;
                rowsAll.push(xm);
            }
        }
                let rows = rowsAll.slice();
                        if (hasLongContours) {
                            const boltExtR = (typeof res.ext_len === 'number' && res.ext_len > 0) ? res.ext_len : (state.boltLen || 0);
                                        rows = rowsAll.filter(xm => {
                                            const p0 = { x: xm, y: Hm };
                                            const p1 = { x: xm, y: Hm - boltExtR };
                                            const mid = { x: xm, y: Hm - boltExtR / 2 };

                                            for (const c of longContours) {
                                                // 1) тело штыря (под кровлей) пересекает контур / внутри
                                                if (segmentIntersectsPolygon(p0, p1, c)) return false;
                                                if (pointInPolygon(p0, c) || pointInPolygon(p1, c) || pointInPolygon(mid, c)) return false;

                                                // 2) ГОРБ выше кровли: вертикаль x = xm пересекает контур
                                                //    (проверяем точки выше Hm — если какая-то внутри контура → удалить).
                                                //    Шаг 0.25 м — достаточно, чтобы поймать расширение горба.
                                                for (let yy = Hm + 0.1; yy <= Hm + 4; yy += 0.25) {
                                                    if (pointInPolygon({ x: xm, y: yy }, c)) return false;
                                                }
                                            }
                                            return true;
                                        });
                        }
                const rightAnchor = rowsAll.length ? rowsAll[0] : (L - lagBolts);

        /* ===== СЕТКА / АРМОКАРКАС (полигонно) ===== */
        if ((state.hasMesh || state.hasFrame) && hasBolts && ring.length > 0) {
            const minY_m = Math.min(...ring.map(a => a.y));
            const yEndMesh = Math.max(0, Math.min(Hm, minY_m - LG_MESH_SAG_M));
            const yEndFrame = Math.max(0, Math.min(Hm, minY_m - LG_FRAME_SAG_M));

            if (state.hasMesh) {
                const xEndMesh_m = Math.max(LG_LEFT_ROOF_M, Math.min(L, rightAnchor + LG_MESH_OVERLAP_M, (L - lagMesh) + LG_MESH_OVERLAP_M));
                const meshPoly = clipPolyByRect(basePoly, -LG_TAIL_M, xEndMesh_m, yEndMesh, maxY_base + 0.5);
                if (meshPoly.length >= 3) {
                    const meshPath = polygonPath(meshPoly, X, Y);
                    svgHTML += `<path d="${meshPath}" fill="url(#lg-mesh)" stroke="none"/>`;
                }
            }
            if (state.hasFrame) {
                const xEndFrame_m = Math.max(LG_LEFT_ROOF_M, Math.min(L, rightAnchor + LG_FRAME_OVERLAP_M));
                const framePoly = clipPolyByRect(basePoly, -LG_TAIL_M, xEndFrame_m, yEndFrame, maxY_base + 0.5);
                if (framePoly.length >= 3) {
                    const framePath = polygonPath(framePoly, X, Y);
                    svgHTML += `<path d="${framePath}" fill="url(#lg-frame)" stroke="none"/>`;
                }
                rows.forEach(xm => {
                    const cov = shotOn && X(xm) <= X(shotXMax_m);
                    svgHTML += `<rect x="${X(xm) - px(LG_FRAME_TICK_W_M) / 2}" y="${yTop}" width="${px(LG_FRAME_TICK_W_M)}" height="${px(LG_FRAME_TICK_H_M)}" fill="${cov ? 'none' : LG_FRAME_TICK_COL}" stroke="${LG_FRAME_TICK_COL}" stroke-width="${cov ? FRAME_TICK_DASH_PX : 0}"${cov ? ` stroke-dasharray="${DASH_FRAME}"` : ''} opacity="${LG_FRAME_TICK_OP}"/>`;
                });
            }
        }

        /* ===== ОБВОДКА КОНТУРА (без левого бока — обрыв) ===== */
        if (hasLongContours && unionLongPath) {
            const leftClipId = "long-contour-clip-" + Math.random().toString(36).slice(2, 7);
            const clipLeftX = X(-LG_TAIL_M) + CONTOUR_W_PX + 2;
            const clipRightX = X(L) + 1;
            svgHTML += `<defs><clipPath id="${leftClipId}"><rect x="${clipLeftX}" y="0" width="${Math.max(0, clipRightX - clipLeftX)}" height="${H}"/></clipPath></defs>`;
            svgHTML += `<g clip-path="url(#${leftClipId})"><path d="${unionLongPath}" fill="none" stroke="${CONTOUR_COLOR}" stroke-width="${CONTOUR_W_PX}" stroke-linejoin="round"/></g>`;
        } else {
            svgHTML += `<line x1="${x0}" y1="${yTop}" x2="${xL}" y2="${yTop}" stroke="${CONTOUR_COLOR}" stroke-width="${CONTOUR_W_PX}"/>`;
            svgHTML += `<line x1="${x0}" y1="${yBot}" x2="${xL}" y2="${yBot}" stroke="${CONTOUR_COLOR}" stroke-width="${CONTOUR_W_PX}"/>`;
        }

                /* ===== ШТРИХОВКА И ЛИНИЯ ЗАБОЯ =====
                   Если state.longNoFace (повторный клик по «Разрез») — штриховку и линию забоя НЕ рисуем.
                   Геометрию для «Ориентировки» сохраняем всегда (поле над забоем остаётся привязанным). */
                const noFace = !!state.longNoFace;
                if (!noFace) {
                    svgHTML += `<rect x="${xL}" y="${yTop}" width="${X(L + LG_FACE_ROCK_M) - xL}" height="${voidH}" fill="url(#face-hatch)"/>`;
                    svgHTML += `<line x1="${xL}" y1="${yTop}" x2="${xL}" y2="${yBot}" stroke="${LG_FACE_COL}" stroke-width="${LG_FACE_W_PX}"/>`;
                }

        /* Геометрия штриховки забоя для поля «Ориентировка» в «Разрезе» (читает app.js) */
        window.__orientationGeomLong = {
            faceLeftX:  xL,                              // px: левая граница штриховки забоя
            faceRightX: X(L + LG_FACE_ROCK_M),           // px: правая граница штриховки забоя
            faceTopY:   yTop,                            // px: верх штриховки забоя
            faceCenterX: (xL + X(L + LG_FACE_ROCK_M)) / 2 // px: центр по X — над ним ставим поле
        };

        /* ===== АНКЕРЫ: ШТЫРИ (rows) + ШАЙБЫ (rowsAll) ===== */
        if (hasBolts && rows.length) {
            const len_px = px(boltExt);
            rows.forEach(xm => {
                svgHTML += `<g transform="translate(${X(xm)}, ${yTop}) rotate(-90)">${anchorBody(state.boltType, len_px, px)}</g>`;
            });
                        if (ring.length) {
                            /* ===== УРОВНИ ШАЙБ =====
                               ys — уникальные уровни шайб из сечения (по Y), сверху вниз.
                               Если есть горб (контур выше Hm) — добавляем уровни ВВЕРХ с шагом
                               0.8 × (ys[0] − ys[1]), пока не дойдём до «свод − 0.35·PLATE_SIZE_M». */
                            const topY = res.h_wall + res.h_arch;
                            const ys = [];
                            ring.forEach(a => {
                                if (a.y >= topY - 0.01) return;
                                if (a.y + PLATE_SIZE_M / 2 >= topY - PLATE_TAIL_M) return;
                                const y = Math.round(a.y * 1000) / 1000;
                                if (!ys.some(v => Math.abs(v - y) < 0.001)) ys.push(y);
                            });
                            ys.sort((p, q) => q - p);   // сверху вниз

                            // Горб: точки basePoly выше Hm
                            const hasHump = Array.isArray(basePoly) && basePoly.some(p => p.y > Hm + 1e-9);

                            // Верх контура на X (максимальная Y basePoly в окрестности xm)
                            const topYAtX = (xm) => {
                                if (!Array.isArray(basePoly) || basePoly.length < 3) return Hm;
                                let best = Hm;
                                for (let i = 0; i < basePoly.length; i++) {
                                    const a = basePoly[i], b = basePoly[(i + 1) % basePoly.length];
                                    // Пересечение ребра a-b с вертикалью x = xm (если xm между a.x и b.x)
                                    const x1 = a.x, x2 = b.x;
                                    if ((xm >= Math.min(x1, x2) - 1e-9) && (xm <= Math.max(x1, x2) + 1e-9)) {
                                        const y = (Math.abs(x2 - x1) < 1e-9)
                                            ? Math.max(a.y, b.y)
                                            : a.y + (b.y - a.y) * (xm - x1) / (x2 - x1);
                                        if (y > best) best = y;
                                    }
                                }
                                return best;
                            };

                            // Новые уровни (вверх от ys[0]) — только если есть горб и есть два уровня
                            let ysAll = ys.slice();
                            if (hasHump && ys.length >= 2) {
                                const stepY = (ys[0] - ys[1]);
                                if (stepY > 1e-6) {
                                    // Верх горба (максимум Y контура) — до него добавляем уровни
                                    let maxHumpY = Hm;
                                    basePoly.forEach(p => { if (p.y > maxHumpY) maxHumpY = p.y; });
                                    const limitY = maxHumpY - 1.2 * PLATE_SIZE_M;
                                    let y = ys[0] + stepY;
                                    let guard = 0;
                                    while (y <= limitY + 1e-9 && guard < 200) {
                                        ysAll.push(Math.round(y * 1000) / 1000);
                                        y += stepY;
                                        guard++;
                                    }
                                }
                            }
                            ysAll.sort((p, q) => q - p);   // сверху вниз

                            const S = px(PLATE_SIZE_M), RC = px(PLATE_CIRCLE_M) / 2;

                            rowsAll.forEach(xm => {
                                const cov = shotOn && X(xm) <= X(shotXMax_m);
                                const fill = cov ? LG_SHOT_COL : PLATE_FILL_COL;
                                const dash = cov ? ` stroke-dasharray="${DASH_PLATE}"` : '';
                                const topHere = topYAtX(xm);
                                const isHumpRow = hasHump && topHere > Hm + 1e-9;

                                                                ysAll.forEach(y => {
                                                                    // Новые уровни (выше ys[0]) — только на рядах с горбом и
                                                                    // не выше «свод − зазор» (как раньше).
                                                                    const isNewLevel = ysAll.length > ys.length && !ys.some(v => Math.abs(v - y) < 0.001);
                                                                    if (isNewLevel) {
                                                                        if (!isHumpRow) return;
                                                                        if (y > topHere - 0.17 + 1e-9) return;   // зазор от контура (0.3 м)
                                                                    }
                                                                    // НЕ рисуем шайбу, если точка вне выработки (в массиве).
                                                                    // basePoly — контур выработки в разрезе (union или прямоугольник).
                                                                                                        // Контроль: шайба не рисуется, если её край ближе PLATE_SIZE_M к контуру.
                                                                                                        // Проверяем 4 угла «расширенной» шайбы (центр ± 1.5·PLATE_SIZE_M):
                                                                                                        // если ВСЕ 4 угла внутри basePoly → зазор ≥ PLATE_SIZE_M со всех сторон.
                                                                                                        if (Array.isArray(basePoly) && basePoly.length >= 3) {
                                                                                                            const d = 0.8 * PLATE_SIZE_M;   // половина стороны шайбы (0.5) + зазор (1.0) = 1.5
                                                                                                            const corners = [
                                                                                                                { x: xm - d, y: y - d },
                                                                                                                { x: xm + d, y: y - d },
                                                                                                                { x: xm + d, y: y + d },
                                                                                                                { x: xm - d, y: y + d }
                                                                                                            ];
                                                                                                                                                                                    const allInside = corners.every(c => {
                                                                                                                                                                                        // Левый обрыв (x < -LG_TAIL_M) — не считаем «вне контура»:
                                                                                                                                                                                        // это граница разреза (обрыв), а не контур выработки.
                                                                                                                                                                                        if (c.x < -LG_TAIL_M + 1e-9) return true;
                                                                                                                                                                                        return pointInPolygon(c, basePoly);
                                                                                                                                                                                    });
                                                                                                            if (!allInside) return;
                                                                                                        }
                                                                    svgHTML += `<g transform="translate(${X(xm)}, ${Y(y)})">`
                                                                        + `<rect x="${-S / 2}" y="${-S / 2}" width="${S}" height="${S}" fill="${fill}" stroke="${PLATE_STROKE_COL}" stroke-width="${PLATE_LINE_PX}"${dash}/>`
                                                                        + `<circle cx="0" cy="0" r="${RC}" fill="none" stroke="${PLATE_STROKE_COL}" stroke-width="${PLATE_CIRCLE_PX}"${dash}/>`
                                                                        + `</g>`;
                                                                });
                            });
                        }
        }

                        /* ===== РАЗМЕРЫ ОТСТАВАНИЙ КРЕПИ (ПОД ПОЧВОЙ, СПРАВА) =====
                           Если есть ручные контуры (в СЕЧЕНИИ или в РАЗРЕЗЕ) — тексты отставаний НЕ рисуем
                           (возвращаются только после «Обновить»). */
                        const hasAnyContoursLag =
                            (Array.isArray(state.mergedContoursSection) && state.mergedContoursSection.length > 0) ||
                            (Array.isArray(state.mergedContoursLong) && state.mergedContoursLong.length > 0);
                        const hasAnySupport = !hasAnyContoursLag && (state.hasBolts || state.hasFrame || state.hasMesh || state.hasShot);
        if (hasAnySupport) {
            const LAG_VYVODKA_X = xL;
            const LAG_LINE_LEN = 140;
            const LAG_STEP_Y = 30;
            const LAG_TEXT_DX = 10;
            const LAG_FONT_SIZE = 13;
            const LAG_TITLE_SIZE = 14;
            const LAG_COLOR = '#1e293b';
            const LAG_VYVODKA_H = 120;
            const LAG_START_GAP = 45;
            const LAG_DASH_PATTERN = '5 3';

            let lagCurrentY = yBot + LAG_START_GAP;
            svgHTML += `<line x1="${LAG_VYVODKA_X}" y1="${yBot}" x2="${LAG_VYVODKA_X}" y2="${yBot + LAG_VYVODKA_H}" stroke="${LAG_COLOR}" stroke-width="1" />`;
            svgHTML += `<text x="${LAG_VYVODKA_X - 20}" y="${lagCurrentY - 20}" font-family="sans-serif" font-size="${LAG_TITLE_SIZE}" fill="${LAG_COLOR}" font-weight="bold" text-anchor="end">Отставание крепи от забоя (на момент взрывных работ):</text>`;

            const drawLagLineLocal = (label, valueM, isNormative = false) => {
                if (valueM === undefined || valueM === null) return;
                let valText = fmt(valueM, 2) + ' м';
                if (isNormative) valText = 'не более ' + valText;
                const lineStartX = LAG_VYVODKA_X - LAG_LINE_LEN;
                svgHTML += `<line x1="${lineStartX}" y1="${lagCurrentY}" x2="${LAG_VYVODKA_X}" y2="${lagCurrentY}" stroke="${LAG_COLOR}" stroke-width="1" stroke-dasharray="${LAG_DASH_PATTERN}" />`;
                svgHTML += `<text x="${lineStartX - LAG_TEXT_DX}" y="${lagCurrentY + 4}" font-family="sans-serif" font-size="${LAG_FONT_SIZE}" fill="${LAG_COLOR}" text-anchor="end">${label}: ${valText}</text>`;
                lagCurrentY += LAG_STEP_Y;
            };

            const localLags = res.lags || {};
            const isLocalLagMode = !!res.lagMode;
            if (state.hasBolts) {
                if (isLocalLagMode) drawLagLineLocal('Анкеры', localLags.bolts);
                else drawLagLineLocal('Анкеры', 15, true);
            }
            if (state.hasFrame) {
                if (isLocalLagMode) drawLagLineLocal('Армокаркасы (совместно с анкерами)', localLags.mesh);
                else drawLagLineLocal('Армокаркасы (совместно с анкерами)', 15, true);
            } else if (state.hasMesh) {
                if (isLocalLagMode) drawLagLineLocal('Сетка', localLags.mesh);
                else drawLagLineLocal('Сетка', 30, true);
            }
            if (state.hasShot) {
                if (isLocalLagMode) drawLagLineLocal('Набрызгбетон (торкретбетон)', localLags.shot);
                else drawLagLineLocal('Набрызгбетон (торкретбетон)', 30, true);
            }
        }

        /* ===== ЛИНЕЙКА ВЫСОТЫ В РАЗРЕЗЕ ===== */
        const LG_NEW_GAP_FROM_VOID_PX = 50;
        const voidLeftPx = offsetX;
        const railX = voidLeftPx - LG_NEW_GAP_FROM_VOID_PX;
        const topY_line = Y(state.H);
        const botY_line = Y(0);
        svgHTML += `<line x1="${railX}" y1="${topY_line}" x2="${railX}" y2="${botY_line}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        svgHTML += `<line x1="${railX - TICK_END_PX}" y1="${topY_line}" x2="${railX + TICK_END_PX}" y2="${topY_line}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        svgHTML += `<line x1="${railX - TICK_END_PX}" y1="${botY_line}" x2="${railX + TICK_END_PX}" y2="${botY_line}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        for (let i = 1; i * TICK_STEP_M < state.H; i++) {
            const h_m = i * TICK_STEP_M;
            const isWholeMeter = Math.abs(h_m - Math.round(h_m)) < 1e-9;
            const tickLen = isWholeMeter ? TICK_BIG_PX : TICK_SMALL_PX;
            const y_tick = Y(h_m);
            svgHTML += `<line x1="${railX}" y1="${y_tick}" x2="${railX + tickLen}" y2="${y_tick}" stroke="${TICK_COLOR}" stroke-width="${TICK_W_PX}"/>`;
        }
        const txtY = (topY_line + botY_line) / 2 + DIM_FONT_PX * 0.35;
        const txtX = railX - H_TEXT_DX_PX;
        svgHTML += `<text x="${txtX}" y="${txtY}" font-family="system-ui, -apple-system, sans-serif" font-size="${DIM_FONT_PX}" fill="${DIM_COLOR}" text-anchor="middle" transform="rotate(-90, ${txtX}, ${txtY})" stroke="${HALO_COLOR}" stroke-width="${HALO_W_PX}" stroke-opacity="${HALO_OP}" paint-order="stroke">${fmt(state.H, 3)} м</text>`;

        svgHTML += captionSVG(CAPTION_LONG, H);
    }

        /* ============================================================================
           СОХРАНЕНИЕ ПАРАМЕТРОВ КАМЕРЫ ДЛЯ ИНСТРУМЕНТА КОНТУРА
           Эти переменные используются в contour-tool.js для перевода
           пикселей экрана в метры модели при рисовании вручную.
        ========================================================================== */
                state.lastScale   = scale;      // Масштаб: пиксели на метр
                state.lastOffsetX = offsetX;    // Смещение начала координат по X (px)
                state.lastOffsetY = offsetY;    // Смещение начала координат по Y (px)
                state.lastMinX    = minX;       // Минимальный X модели, который соответствует offsetX
                state.lastMaxY    = maxY;       // Максимальный Y модели, который соответствует offsetY

                /* Длина выработки в разрезе (в метрах модели) — нужна инструменту «Контур»,
                   чтобы магнит в разрезе цеплялся к линии забоя x = lastLongL.
                   Для режима «Сечение» это поле не используется. */
                state.lastLongL   = (mode === 'long') ? LONG_L : 0;

        svg.innerHTML = sanitizeSVG(svgHTML);
            /* Сообщаем подписчикам, что чертёж перерисован (нужно для полей «Ориентировка») */
            document.dispatchEvent(new CustomEvent('draw:rendered'));
}