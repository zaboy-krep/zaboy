import { state, $, fmt, prevWarningsCount, setPrevWarningsCount } from './state.js';
import { calculateAll, renderTable } from './calc.js';
import { drawSVG } from './draw.js';
import { initContourTool, toggleContourMode, renderFinalOverlay, resetDraftOnModeChange, undoLastContour, deactivateContourMode } from './contour-tool.js';
import { initTextTool, toggleTextMode, renderTextsOverlay, undoLastText, deactivateTextMode } from './text-tool.js';
import { initAnchorTool, toggleAnchorMode, renderAnchorsOverlay, undoLastAnchor, deactivateAnchorMode } from './anchor-tool.js';
import { initDimTool, toggleDimMode, deactivateDimMode, isDimModeActive, undoLastDim } from './dim-tool.js';
import { initCopyTool } from './copy-tool.js';

/* ============================================================================
   СТАРТОВЫЕ ЗНАЧЕНИЯ ПО УМОЛЧАНИЮ (ставятся при каждом открытии программы)
   1) выработка 4,5 x 5,0 м, БЕЗ крепления;
   2) заготовки под анкеры: шаг 0,80 м, схема «кровля + бока»;
   3) набрызгбетон 5 см (значение в поле, даже если галочка снята).
   ========================================================================== */
(function applyStartupDefaults() {
    const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
    const setChk = (id, on) => { const el = $(id); if (el) el.checked = on; };

    setVal('inp-b', '4,500');          // ширина выработки по умолчанию, м
    setVal('inp-h', '5,000');          // высота выработки по умолчанию, м
    setChk('chk-none', true);          // по умолчанию — БЕЗ крепления
    setChk('chk-bolts', false);
    setChk('chk-mesh', false);
    setChk('chk-frame', false);
    setChk('chk-shotcrete', false);

    setVal('inp-shotcrete-t', '5');    // набрызг по умолчанию, см
    setVal('inp-bolt-step', '0,80');   // сетка анкерования по умолчанию, м
    const scheme = $('sel-bolt-scheme');
    if (scheme) scheme.value = 'walls';// анкеры по умолчанию: кровля + бока
})();

/* ===== ЗНАЧЕНИЯ, КОТОРЫЕ ПОДСТАВЛЯЮТСЯ ПРИ ВКЛЮЧЕНИИ АНКЕРОВ =====
   Расстояние от почвы: целевое 1,6 м, но вписывается в реальную высоту бока
   текущей выработки (не ниже минимума бурения 0,7 м). */
function applyBoltDefaults() {
    const stepEl = $('inp-bolt-step');
    const schemeEl = $('sel-bolt-scheme');
    const distEl = $('inp-dist-floor');
    if (stepEl) stepEl.value = '0,80';              // сетка анкерования, м — менять здесь
    if (schemeEl) schemeEl.value = 'walls';         // схема по умолчанию — менять здесь
    if (distEl) {
        const B = parseNum($('inp-b').value) || 0;
        const H = parseNum($('inp-h').value) || 0;
        const arch = $('sel-arch').value;
        const hArch = (arch === 'v3') ? B / 3 : (arch === 'v4') ? B / 4 : B / 2;
        const hWall = H - hArch;                    // высота бока, м
        const TARGET = 1.6;                         // целевое расстояние от почвы, м — менять здесь
        const MIN_DRILL = 0.7;                      // минимум бурения, м (совпадает с проверкой)
        const cap = Math.max(MIN_DRILL, hWall - 0.3); // не выше бока с запасом 0,3 м
        let target = Math.min(TARGET, cap);
        target = Math.max(MIN_DRILL, target);
        distEl.value = fmt(target, 1);
    }
}

/* ===== ЧИСЛА: запятая как разделитель ===== */
function parseNum(v) {
    if (v === undefined || v === null || v === '') return NaN;
    return parseFloat(String(v).replace(',', '.'));
}
function dotToComma(el) {
    if (!el || typeof el.value !== 'string') return;
    if (el.value.indexOf('.') === -1) return;
    const pos = el.selectionStart;
    el.value = el.value.replace(/\./g, ',');   // экранированная точка — только точка
    if (pos !== null && el.setSelectionRange) { try { el.setSelectionRange(pos, pos); } catch (e) {} }
}

const NUM_IDS = ['inp-b', 'inp-h', 'inp-bolt-len', 'inp-bolt-step', 'inp-dist-floor',
    'inp-len', 'inp-shotcrete-t', 'inp-amp-len', 'inp-amp-count', 'inp-hole-d', 'inp-bolt-d'];
const LAG_IDS = ['inp-lag-bolts', 'inp-lag-mesh', 'inp-lag-shot'];

const SPIN_CFG = {
    'inp-b': { step: 0.1, dec: 3 }, 'inp-h': { step: 0.1, dec: 3 },
    'inp-bolt-len': { step: 0.1, dec: 1 }, 'inp-bolt-step': { step: 0.05, dec: 2 },
    'inp-dist-floor': { step: 0.1, dec: 1 }, 'inp-len': { step: 1, dec: 1 },
    'inp-shotcrete-t': { step: 1, dec: 0 }, 'inp-amp-len': { step: 10, dec: 0 },
    'inp-amp-count': { step: 1, dec: 0 }, 'inp-hole-d': { step: 1, dec: 0 }, 'inp-bolt-d': { step: 1, dec: 0 },
    'inp-lag-bolts': { step: 0.05, dec: 2 }, 'inp-lag-mesh': { step: 0.05, dec: 2 }, 'inp-lag-shot': { step: 0.5, dec: 2 }
};

/* ===== СТРЕЛКИ ВНУТРИ ПОЛЯ, ЕДИНИЦА СНАРУЖИ ===== */
function addSpinner(id) {
    const el = $(id);
    if (!el || el._spin) return;
    el._spin = true;
    const cfg = SPIN_CFG[id] || { step: 1, dec: 0 };
    const group = el.closest('.input-group') || el.parentElement;
    if (getComputedStyle(group).position === 'static') group.style.position = 'relative';

    const unit = group.querySelector('.unit');
    if (unit) {
        unit.style.position = 'static';
        unit.style.top = unit.style.right = unit.style.bottom = unit.style.left = 'auto';
        unit.style.transform = 'none';
        unit.style.flex = '0 0 auto';
        unit.style.whiteSpace = 'nowrap';
    }
    el.style.flex = '1 1 auto';
    el.style.minWidth = '0';
    el.style.width = 'auto';
    el.style.paddingRight = '26px';

    const box = document.createElement('span');
    box.className = 'spin-btns';
    const up = document.createElement('button');
    up.type = 'button'; up.className = 'spin-btn'; up.textContent = '▲'; up.tabIndex = -1;
    const dn = document.createElement('button');
    dn.type = 'button'; dn.className = 'spin-btn'; dn.textContent = '▼'; dn.tabIndex = -1;
    box.appendChild(up); box.appendChild(dn);
    group.appendChild(box);

    const place = () => {
        const er = el.getBoundingClientRect();
        if (!er.width || !er.height) return;
        const pr = group.getBoundingClientRect();
        box.style.left = Math.round(er.right - pr.left - 21) + 'px';
        box.style.top = Math.round(er.top - pr.top + 2) + 'px';
        box.style.width = '17px';
        box.style.height = Math.round(er.height - 4) + 'px';
    };
    place();
    requestAnimationFrame(place);
    if (window.ResizeObserver) { const ro = new ResizeObserver(place); ro.observe(el); ro.observe(group); }
    window.addEventListener('resize', place);

    const bump = dir => {
        if (el.readOnly) return;
        let v = parseNum(el.value);
        if (isNaN(v)) v = 0;
        el.value = fmt(Math.max(0, v + dir * cfg.step), cfg.dec);
        handleChange();
    };
    [[up, 1], [dn, -1]].forEach(pair => {
        const btn = pair[0], dir = pair[1];
        let t1 = null, t2 = null;
        btn.addEventListener('mousedown', e => {
            e.preventDefault();
            t1 = setTimeout(() => { t2 = setInterval(() => bump(dir), 90); }, 450);
        });
        const stop = () => { clearTimeout(t1); clearInterval(t2); };
        btn.addEventListener('mouseup', stop);
        btn.addEventListener('mouseleave', stop);
        btn.addEventListener('click', () => bump(dir));
    });
    el.addEventListener('keydown', e => {
        if (e.key === 'ArrowUp') { e.preventDefault(); bump(1); }
        if (e.key === 'ArrowDown') { e.preventDefault(); bump(-1); }
    });
}

function enforceFormat(el, dec) {
    if (!el) return;
    el.addEventListener('blur', function () {
        let v = parseNum(this.value);
        if (isNaN(v)) v = 0;
        this.value = fmt(v, dec);
        handleChange();
    });
}

/* ===== ОТСТАВАНИЯ ===== */
function isLagMode() { const c = $('chk-lag'); return !!(c && c.checked); }

function readLags() {
    const p = id => { const el = $(id); return el ? parseNum(el.value) : NaN; };
    const step = (state.boltStep > 0) ? state.boltStep : 0.9;
    const b = p('inp-lag-bolts'), m = p('inp-lag-mesh'), sh = p('inp-lag-shot');
    const bolts = (isNaN(b) || b < 0) ? step : b;

    let mesh;
    if (state.hasFrame) mesh = bolts;                        // каркасы жёстко = анкеры
    else {
        const raw = (isNaN(m) || m < 0) ? bolts : m;
        let k = Math.round((raw - bolts) / step);
        if (k < 0) k = 0;
        mesh = Math.round((bolts + k * step) * 100) / 100;   // сетка на узлах шага
    }
    let shot = (isNaN(sh) || sh < 0) ? 5 : sh;
    if ((state.hasMesh || state.hasFrame) && shot < mesh) shot = mesh;
    return { bolts: bolts, mesh: mesh, shot: shot };
}

function validateLags() {
    const warns = [];
    const bEl = $('inp-lag-bolts'), mEl = $('inp-lag-mesh'), sEl = $('inp-lag-shot');
    if (!bEl || !mEl) return warns;
    SPIN_CFG['inp-lag-mesh'].step = (state.boltStep > 0) ? state.boltStep : 0.9;

    if (state.hasFrame) {
        if (mEl.value !== bEl.value) mEl.value = bEl.value;
        mEl.readOnly = true;
    } else if (state.hasMesh) {
        mEl.readOnly = false;
        const mv = parseNum(mEl.value), bv = parseNum(bEl.value);
        if (!isNaN(mv) && !isNaN(bv) && mv < bv) {
            mEl.value = fmt(bv, 2);
            warns.push('Отставание сетки не может быть меньше отставания анкеров');
        }
    }
    if (sEl && state.hasShot && (state.hasMesh || state.hasFrame)) {
        const eff = readLags().mesh, sv = parseNum(sEl.value);
        if (!isNaN(sv) && sv < eff) {
            sEl.value = fmt(eff, 2);
            warns.push('Отставание набрызгбетона (торкретбетона) не может быть меньше отставания сетки');
        }
    }
    return warns;
}

/* ===== ТАБЛИЦА ПАРАМЕТРОВ КРЕПИ (над чертежом) ===== */
function renderParamsTable(res) {
    const tbody = $('params-tbody'), box = $('params-table');
    let html = '';

    if (state.hasBolts) {
        // ЕСТЬ КРЕПЬ: выводим параметры анкеров
                // Количество анкеров в сечении = анкеры выработки (N_section) + ручные (из инструмента «Анкер», только сечение)
                const manualAnchorsCount = Array.isArray(state.manualAnchorsSection) ? state.manualAnchorsSection.length : 0;
                const totalAnchors = (res.N_section || 0) + manualAnchorsCount;
                html += `<tr><td>Количество анкеров в сечении</td><td>${totalAnchors} шт.</td></tr>`;
        html += `<tr><td>Длина анкера</td><td>${fmt(state.boltLen, 1)} м</td></tr>`;
        html += `<tr><td>Сетка анкерования</td><td>${fmt(state.boltStep, 2)} м</td></tr>`;

        // Фактическое расстояние от почвы (только для схемы "бока")
        if (state.boltScheme === 'walls' && typeof res.factDistFloor === 'number' && res.factDistFloor !== null) {
            html += `<tr><td>От почвы до нижнего анкера (факт)</td><td>${fmt(Math.round(res.factDistFloor * 10) / 10, 1)} м</td></tr>`;
        }
        } else {
            // НЕТ КРЕПИ: заглушку «Выработка без крепления» показываем,
            // только если нет ни набрызгбетона, ни сетки, ни армокаркаса.
            // Если активен набрызгбетон (или другой вид крепи) — строку не выводим.
            if (!state.hasShot && !state.hasMesh && !state.hasFrame) {
                html += `<tr><td colspan="2" style="text-align:left; color:var(--text-muted); font-weight:400;">Выработка без крепления</td></tr>`;
            }
        }

    // Добавляем набрызгбетон, если он включен (даже без анкеров)
    if (state.hasShot) {
        html += `<tr><td>Толщина набрызга</td><td>≥ ${Math.round(state.shotT)} см</td></tr>`;
    }

    tbody.innerHTML = html;

    // Таблицу показываем всегда, если есть хоть какие-то данные (анкеры ИЛИ набрызг ИЛИ режим "без крепи")
    // Но если вообще ничего нет (ни анкеров, ни набрызга), можно скрыть.
    // По вашему ТЗ: "оставлять", значит показываем всегда.
    box.style.display = '';
}

function renderMatsMini(res) {
    const m = (res && res.mats) || {}, rows = [];
    if (m.anchors) rows.push(['Анкеры', fmt(m.anchors.m, 2) + ' шт./п.м']);
    if (m.frames) rows.push(['Армокаркасы', fmt(m.frames.m, 2) + ' шт./п.м']);
    if (m.mesh) rows.push(['Сетка', fmt(m.mesh.m, 1) + ' м²/п.м']);
    if (m.amps) rows.push(['Ампулы', fmt(m.amps.m, 1) + ' шт./п.м']);
    if (m.mortar) rows.push(['Раствор', fmt(m.mortar.m, 3) + ' л/п.м']);
    if (m.shotcrete) rows.push(['Набрызгбетон', fmt(m.shotcrete.m, 2) + ' м³/п.м']);
    $('mats-tbody').innerHTML = rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('');
    $('mats-mini').style.display = (state.calcMaterials && rows.length) ? '' : 'none';
}

/* одна ширина таблички отставаний для обоих вариантов содержимого */
function fixLagTableWidth(lag) {
    if (!lag || lag.offsetParent === null) return;
    const ghost = lag.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;width:auto;min-width:0;max-width:none;white-space:nowrap;pointer-events:none;';
    const gi = ghost.querySelector('table'); if (gi) gi.style.width = 'auto';
    const gt = ghost.querySelector('tbody');
    if (gt) gt.innerHTML = '<tr><td>Отставание набрызгбетона (торкретбетона)</td><td>совместно с анкерами</td></tr>';
    document.body.appendChild(ghost);
    const w = Math.ceil(ghost.offsetWidth);
    ghost.remove();
    if (w > 0) {
        lag.style.width = w + 'px';
        lag.style.minWidth = w + 'px';
        lag.style.maxWidth = w + 'px';
        lag.style.whiteSpace = 'nowrap';
        const inner = lag.querySelector('table'); if (inner) inner.style.width = '100%';
    }
}

/* ===== РЕЖИМЫ ВИДА ===== */
function getViewMode() {
    const btns = Array.from(document.querySelectorAll('.view-switcher .view-btn'));
    if (!btns.length) return 'section';
    let i = btns.findIndex(b => b.classList.contains('active'));
    if (i < 0) i = 0;
    return btns[i].dataset.view === 'long' ? 'long' : 'section';
}

function applyViewMode(res) {
    const long = getViewMode() === 'long';

    /* поля отставаний — только по выбранным элементам крепи */
    const wB = $('wrap-lag-bolts'), wM = $('wrap-lag-mesh'), wS = $('wrap-lag-shot');
    if (wB) wB.style.display = state.hasBolts ? '' : 'none';
    if (wM) {
        const lbl = $('label-lag-mesh'), mi = $('inp-lag-mesh'), bi = $('inp-lag-bolts');
        if (state.hasFrame) {
            if (lbl) lbl.textContent = 'Отставание армокаркасов';
            if (mi && bi) mi.value = bi.value;
            if (mi) mi.readOnly = true;
            wM.style.display = '';
        } else if (state.hasMesh) {
            if (lbl) lbl.textContent = 'Отставание сетки';
            if (mi) mi.readOnly = false;
            wM.style.display = '';
        } else wM.style.display = 'none';
    }
    if (wS) wS.style.display = state.hasShot ? '' : 'none';

    const any = state.hasBolts || state.hasMesh || state.hasFrame || state.hasShot;
    $('lag-empty').style.display = any ? 'none' : 'block';
    document.querySelectorAll('#fields-lag .form-row').forEach(row => {
        const vis = Array.from(row.querySelectorAll('.field')).some(f => f.style.display !== 'none');
        row.style.display = vis ? '' : 'none';
    });

      /* таблички над чертежом */
      const params = $('params-table'), mats = $('mats-mini'), lag = $('lag-table'), col = $('support-col');

      // Есть ли нарисованные ручные контуры (в сечении ИЛИ в разрезе)?
      // Если да — таблицы скрываются ВЕЗДЕ (и в сечении, и в разрезе),
      // карточка «Отставание крепи» блокируется. Возвращаются только после «Обновить».
      const hasContours =
          (Array.isArray(state.mergedContoursSection) && state.mergedContoursSection.length > 0) ||
          (Array.isArray(state.mergedContoursLong) && state.mergedContoursLong.length > 0);

      if (hasContours) {
          // Скрыть все таблицы и колонку
          params.style.display = 'none';
          mats.style.display = 'none';
          lag.style.display = 'none';
          col.style.display = 'none';
      } else {
          // Обычная логика показа таблиц
          params.style.display = (!long && $('params-tbody').children.length) ? '' : 'none';
          mats.style.display = (!long && state.calcMaterials && $('mats-tbody').children.length) ? '' : 'none';
          // lag показывается только в разрезе (ниже, в ветке long) — тут не трогаем
      }

             // Карточка «Отставание крепи» при контурах НЕ блокируется —
             // значения можно менять (рисовка пересчитывается),
             // но тексты отставаний в разрезе не выводятся (см. draw.js).
             const lagCard = $('card-lag');
             if (lagCard) {
                 // на случай, если ранее была заблокирована — снять блокировку
                 lagCard.classList.remove('locked');
                 lagCard.querySelectorAll('input, select, textarea').forEach(el => { el.disabled = false; });
             }

          // Карточка «Рассчитать материалы» (#card-materials) при наличии контуров:
          //   • галочка #chk-materials снимается (state.calcMaterials = false);
          //   • блок материалов (#materials-block) пустеет;
          //   • карточка блокируется (серая, неактивная).
          // Возвращается после «Обновить» (сброс контуров).
          const matCard = $('card-materials');
          const matChk = $('chk-materials');
          if (matCard && matChk) {
              if (hasContours) {
                  // обнулить
                  if (state.calcMaterials) state.calcMaterials = false;
                  matChk.checked = false;
                  const matBlock = $('materials-block');
                  if (matBlock) matBlock.style.display = 'none';
                  // заблокировать
                  matCard.classList.add('locked');
                  matCard.querySelectorAll('input, select, textarea').forEach(el => { el.disabled = true; });
              } else {
                  // разблокировать (галочку и блок не трогаем — пользователь сам решит)
                  matCard.classList.remove('locked');
                  matCard.querySelectorAll('input, select, textarea').forEach(el => { el.disabled = false; });
              }
          }

    if (long) {
        const rows = [];
        if (isLagMode()) {
            const l = res.lags;
            if (state.hasBolts) rows.push(['Отставание анкеров', fmt(l.bolts, 2) + ' м']);
            if (state.hasFrame) rows.push(['Отставание армокаркасов', fmt(l.mesh, 2) + ' м']);
            else if (state.hasMesh) rows.push(['Отставание сетки', fmt(l.mesh, 2) + ' м']);
            if (state.hasShot) rows.push(['Отставание набрызгбетона (торкретбетона)', fmt(l.shot, 2) + ' м']);
            if (!rows.length) rows.push(['Отставания не заданы', '—']);
        } else {
            if (state.hasBolts) rows.push(['Анкеры', 'не более 15 м']);
            if (state.hasFrame) rows.push(['Армокаркасы', 'совместно с анкерами']);
            if (state.hasMesh) rows.push(['Сетка', 'не более 30 м']);
            if (state.hasShot) rows.push(['Набрызгбетон (торкретбетон)', 'не более 30 м']);
            if (!rows.length) rows.push(['Выработка без крепления', '—']);
        }
               $('lag-tbody').innerHTML = rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('');
               lag.style.display = hasContours ? 'none' : '';   // при контурах — скрыта
               fixLagTableWidth(lag);
    } else {
        lag.style.display = 'none';
        lag.style.width = lag.style.minWidth = lag.style.maxWidth = '';
    }

        // Колонка таблиц видна, только если есть хоть одна видимая таблица И нет контуров
        const anyTable = [params, mats, lag].some(t => t && t.style.display !== 'none');
        col.style.display = (anyTable && !hasContours) ? 'flex' : 'none';
}

/* ===== ПРЕДУПРЕЖДЕНИЯ ===== */
// ============================================================
// ПРЕДУПРЕЖДЕНИЯ: КАЖДОЕ — ПОД СВОЕЙ КАРТОЧКОЙ
// Правила привязки сообщения к полю (проверяются по порядку,
// первое совпадение выигрывает). Чтобы добавить новое правило,
// допишите строку { re: /фрагмент текста/, id: 'id-поля' }.
// ============================================================
const WARN_TARGET = [
  { re: /ширин/i,                              id: 'inp-b' },           // ширина → «Геометрия»
  { re: /Длина анкера/i,                       id: 'inp-bolt-len' },     // длина анкера → «Параметры анкеров»
  { re: /Сетка анкерования/i,                  id: 'inp-bolt-step' },    // сетка анкерования → «Параметры анкеров»
  { re: /почв/i,                               id: 'inp-dist-floor' },   // расстояние от почвы → «Параметры анкеров»
  { re: /высот/i,                              id: 'inp-h' },            // высота → «Геометрия»
  { re: /ампул/i,                              id: 'inp-amp-count' },    // ампулы → карточка набрызга (блок материалов)
  { re: /Диаметр шпура/i,                      id: 'inp-hole-d' },       // диаметр шпура → карточка набрызга
  { re: /Толщина крепи|Достигнута предельная/i, id: 'inp-shotcrete-t' }, // толщина набрызга → «Параметры набрызгбетона»
  { re: /Отставание/i,                         id: 'inp-lag-bolts' }     // отставания → карточка отставаний
];

// контейнер предупреждений ПОД карточкой: создаётся по требованию
function warnSlotForCard(card) {
  let slot = card.nextElementSibling;
  if (!slot || !slot.classList.contains('warning-slot')) {
    slot = document.createElement('div');
    slot.className = 'warnings warning-slot';   // .warnings даёт колонку, отступы и стиль
    slot.style.marginTop = '-6px';              // компенсация зазора flex-колонки, чтобы прижаться к карточке
    card.parentNode.insertBefore(slot, card.nextSibling);
  }
  return slot;
}

function renderWarnings(msgs) {
  // 1) чистим всё: верхний контейнер и все подкарточные слоты
  const top = $('warnings-container');
  if (top) top.innerHTML = '';
  document.querySelectorAll('.warning-slot').forEach(s => s.remove());

  // 2) раскладываем уникальные сообщения по карточкам
  const uniqueMsgs = [...new Set(msgs)];
  const usedSlots = [];
  uniqueMsgs.forEach(msg => {
    const rule = WARN_TARGET.find(r => r.re.test(msg));
    const field = rule ? document.getElementById(rule.id) : null;
    const card = field ? field.closest('.card') : null;   // карточка, где лежит поле
    const host = card ? warnSlotForCard(card) : top;      // нет карточки — резервно сверху
    if (!host) return;
    const div = document.createElement('div');
    div.className = 'warning';
    div.innerHTML = `<span>${msg}</span>`;
    host.appendChild(div);
    if (usedSlots.indexOf(host) === -1) usedSlots.push(host);
  });

  // 3) убираем пустые слоты (если сообщение ушло наверх)
  document.querySelectorAll('.warning-slot').forEach(s => { if (!s.children.length) s.remove(); });

  // 4) первый показ — плавно прокрутить к первому блоку предупреждений
  if (uniqueMsgs.length > 0 && prevWarningsCount === 0 && usedSlots.length) {
    setTimeout(() => usedSlots[0].scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  }
  setPrevWarningsCount(uniqueMsgs.length);
}

/* ===== ЧТЕНИЕ ПОЛЕЙ ===== */
function readInputs() {
    state.B = parseNum($('inp-b').value) || 0;
    state.H = parseNum($('inp-h').value) || 0;
    state.arch = $('sel-arch').value;
    state.noSupport = $('chk-none').checked;
    state.hasBolts = $('chk-bolts').checked;
    state.hasShot = $('chk-shotcrete').checked;
    state.hasMesh = $('chk-mesh').checked;
    state.hasFrame = $('chk-frame').checked;
    state.boltLen = parseNum($('inp-bolt-len').value) || 0;
    state.boltStep = parseNum($('inp-bolt-step').value) || 0;
    state.boltType = $('sel-bolt-type').value;
    state.boltScheme = $('sel-bolt-scheme').value;
    state.distFloor = parseNum($('inp-dist-floor').value) || 0;
    state.ampLen = parseNum($('inp-amp-len').value) || 0;
    state.ampCount = parseInt(String($('inp-amp-count').value).replace(',', '.')) || 0;
    state.holeD = parseNum($('inp-hole-d').value) || 0;
    state.boltD = parseNum($('inp-bolt-d').value) || 0;
    state.calcMaterials = $('chk-materials').checked;
            // Проверка режима работы для блокировки ручных инструментов
            const modeRadios = document.querySelectorAll('input[name="mode"]');
            let isManualMode = false;
            modeRadios.forEach(r => { if (r.checked && r.value === 'manual') isManualMode = true; });

            const toolBtns = document.querySelectorAll('.tool-btn');
            toolBtns.forEach(btn => {
                if (isManualMode) {
                    btn.classList.remove('disabled');
                    btn.style.pointerEvents = 'auto';
                    btn.style.opacity = '1';
                    btn.title = btn.dataset.title || ''; // Восстанавливаем подсказку
                } else {
                    btn.classList.add('disabled');
                    btn.style.pointerEvents = 'none';
                    btn.style.opacity = '0.5';
                    btn.title = 'Доступно только в режиме "Указать параметры"';
                }
            });

            // Расчет
            const res = calculateAll();
    state.len = parseNum($('inp-len').value) || 0;
}

function updateUiState() {
    const meshLbl = $('lbl-mesh'), frameLbl = $('lbl-frame');
    const meshInp = $('chk-mesh'), frameInp = $('chk-frame');
    if (state.hasBolts) {
        meshLbl.classList.remove('disabled'); frameLbl.classList.remove('disabled');
        meshInp.disabled = false; frameInp.disabled = false;
    } else {
        meshLbl.classList.add('disabled'); frameLbl.classList.add('disabled');
        meshInp.disabled = true; frameInp.disabled = true;
        meshInp.checked = false; frameInp.checked = false;
        state.hasMesh = false; state.hasFrame = false;
    }
    $('card-bolts').style.display = state.hasBolts ? 'block' : 'none';
    $('card-shotcrete').style.display = state.hasShot ? 'block' : 'none';
    $('field-dist-floor').style.display = (state.hasBolts && state.boltScheme === 'walls') ? 'block' : 'none';
    $('materials-block').style.display = state.calcMaterials ? 'block' : 'none';
    $('fields-steel-poly-mat').style.display = (state.calcMaterials && state.hasBolts && state.boltType === 'steel-poly') ? 'block' : 'none';
    $('fields-concrete-mat').style.display = (state.calcMaterials && state.hasBolts && state.boltType === 'concrete') ? 'block' : 'none';
    $('card-lag').classList.toggle('on', isLagMode());
        // ===== «Рассчитать материалы…»: при наличии контуров «Сечения» — чекбокс заблокирован =====
        const hasSectionContours = Array.isArray(state.mergedContoursSection) && state.mergedContoursSection.length > 0;
        const chkMat = $('chk-materials');
        if (chkMat) {
            chkMat.disabled = hasSectionContours;
            if (hasSectionContours) chkMat.checked = false;   // принудительно выключить
        }
}

/* ===== ПРОВЕРКИ С АВТОИСПРАВЛЕНИЕМ ===== */
function validateAndCorrect() {
    const w = [];
    let rawShot = parseNum($('inp-shotcrete-t').value);
    if (isNaN(rawShot)) rawShot = 0;

    if (state.hasBolts && state.boltScheme === 'walls' && state.distFloor < 0.7) {
        state.distFloor = 0.7;
        $('inp-dist-floor').value = '0,7';
        w.push('На указанном расстоянии от почвы невозможно произвести бурение шпуров под анкерную крепь. Увеличьте расстояние до 0,7 м');
    }
    if (state.hasFrame && state.boltStep > 0.9) {
        state.boltStep = 0.9;
        $('inp-bolt-step').value = '0,90';
        w.push('Сетка анкерования при применении армокаркасов не должна превышать 0,90 м (значение исправлено)');
    }
    if (state.hasShot) {
        const minT = (state.hasMesh || state.hasFrame) ? 5 : 2, maxT = 25;
        if (rawShot > maxT) {
            state.shotT = maxT; $('inp-shotcrete-t').value = '25';
            w.push('Достигнута предельная величина набрызгбетона (торкретбетона)');
        } else if (rawShot < minT) {
            state.shotT = minT; $('inp-shotcrete-t').value = String(minT);
            w.push(minT === 5
                ? 'Толщина крепи при наличии сетки (армокаркасов) должна быть не менее 5 см (значение исправлено)'
                : 'Толщина крепи должна быть не менее 2 см (значение исправлено)');
        } else state.shotT = rawShot;
    } else state.shotT = 0;

    if (state.calcMaterials && state.hasBolts && state.boltType === 'steel-poly' && state.ampLen > 0) {
        const Lsh = state.boltLen * 1000 - 100;
        if (state.ampCount * state.ampLen > Lsh) {
            const maxAmp = Math.max(1, Math.floor(Lsh / state.ampLen));
            state.ampCount = maxAmp;
            $('inp-amp-count').value = String(maxAmp);
            w.push('Общая длина ампул превышает длину шпура. Количество ампул сокращено до ' + maxAmp + ' шт.');
        }
    }
    return w;
}

function collectWarnings(block) {
    const w = [...block];
    if (state.B < 0.7 || state.B > 12) w.push('Проверьте корректность ввода ширины выработки');
    if (state.H < 1.8 || state.H > 15) w.push('Проверьте корректность ввода высоты выработки');
    const hsv = (state.arch === 'v3') ? state.B / 3 : (state.arch === 'v4') ? state.B / 4 : state.B / 2;
    const hb = state.H - hsv;
    if (hb < 1.8) w.push('Проверьте корректность ввода высоты выработки (мала высота бока)');
    if (state.hasBolts) {
        if (state.boltLen < 1.6 || state.boltLen > 2.5) w.push('Длина анкера должна быть от 1,6 до 2,5 м');
        if (state.boltStep < 0.6 || state.boltStep > 1.2) w.push('Сетка анкерования должна быть от 0,60 до 1,20 м');
        if (state.boltScheme === 'walls' && state.distFloor > hb) w.push('Расстояние от почвы до нижнего ряда анкеров превышает высоту бока выработки');
        if (state.boltType === 'concrete' && state.calcMaterials && state.boltD >= state.holeD) w.push('Диаметр шпура должен быть больше диаметра анкера');
    }
    return w;
}

/* ===== ГЛАВНЫЙ ЦИКЛ ===== */
function handleChange() {
    readInputs();
    updateUiState();
    const block = validateAndCorrect();
    renderWarnings(collectWarnings(block.concat(validateLags())));

    const res = calculateAll();
    $('val-s-pass').textContent = fmt(res.S_pass, 1);
    $('val-s-light').textContent = fmt(res.S_light, 1);

    res.viewMode = getViewMode();
    res.lagMode = isLagMode();
    res.lags = readLags();

    renderParamsTable(res);
    renderMatsMini(res);
    applyViewMode(res);
        drawSVG(res);

        // >>> ВОССТАНАВЛИВАЕМ РУЧНОЙ КОНТУР ПОСЕРХ ЧЕРТЕЖА <<<
            renderFinalOverlay();
            renderTextsOverlay();
            renderAnchorsOverlay();

        if (state.calcMaterials) renderTable(res);
    if (state.calcMaterials) renderTable(res);
}

/* ===== ИНИЦИАЛИЗАЦИЯ ===== */
NUM_IDS.concat(LAG_IDS).forEach(id => {
    const el = $(id);
    if (!el) return;
    dotToComma(el);
    el.addEventListener('input', () => { dotToComma(el); handleChange(); });
    addSpinner(id);
});
[['inp-b', 3], ['inp-h', 3], ['inp-bolt-len', 1], ['inp-bolt-step', 2], ['inp-dist-floor', 1], ['inp-len', 1]]
    .forEach(p => enforceFormat($(p[0]), p[1]));
LAG_IDS.forEach(id => enforceFormat($(id), 2));

document.querySelectorAll('select, input[type="checkbox"], input[type="radio"]').forEach(el => {
    el.addEventListener('change', handleChange);
});

$('chk-none').addEventListener('change', e => {
    if (e.target.checked) {
        $('chk-bolts').checked = false; $('chk-mesh').checked = false;
        $('chk-frame').checked = false; $('chk-shotcrete').checked = false;
    } else if (!$('chk-bolts').checked && !$('chk-shotcrete').checked) e.target.checked = true;
    handleChange();
});
$('chk-bolts').addEventListener('change', (e) => {
    if (e.target.checked) {
        $('chk-none').checked = false;
        applyBoltDefaults();   // шаг 0,80; кровля+бока; расстояние от почвы ~1,6 с учётом выработки
    } else {
        $('chk-mesh').checked = false;
        $('chk-frame').checked = false;
        if (!$('chk-shotcrete').checked) $('chk-none').checked = true;
    }
    handleChange();
});
$('chk-shotcrete').addEventListener('change', e => {
    if (e.target.checked) $('chk-none').checked = false;
    else if (!$('chk-bolts').checked) $('chk-none').checked = true;
    handleChange();
});
$('chk-mesh').addEventListener('change', e => { if (e.target.checked) $('chk-frame').checked = false; handleChange(); });
$('chk-frame').addEventListener('change', e => { if (e.target.checked) $('chk-mesh').checked = false; handleChange(); });
$('chk-lag').addEventListener('change', function () {
    $('card-lag').classList.toggle('on', this.checked);
    handleChange();
});

// ===== Строка «Выработка / Гор. / ПК»: в «Сечении» видна ВСЕГДА, в «Разрезе» скрыта ВСЕГДА =====
function syncExcavationRow() {
    const row = document.getElementById('excavation-row');
    if (!row) return;
    // Если режим ещё не задан (state.viewMode пуст) — считаем «Сечение» по умолчанию,
    // чтобы строка не пропадала на старте.
    const isSection = (state.viewMode !== 'longitudinal');
    row.style.display = isSection ? 'flex' : 'none';
    const area = document.querySelector('.drawing-area');
    if (area) area.classList.toggle('excavation-open', isSection);
}
// Вызываем после того, как DOM и state готовы (на следующем кадре), а не в момент скрипта
requestAnimationFrame(() => syncExcavationRow());

/* кнопки видов — одно привязывание */
(function initViewSwitcher() {

    const btns = Array.from(document.querySelectorAll('.view-switcher .view-btn'));
    btns.forEach((b, i) => {
                b.addEventListener('click', () => {
                    const isLongBtn = (b.dataset.view === 'long');
                    const wasActive = b.classList.contains('active');

                                            // Повторный клик по УЖЕ активной кнопке «Разрез» — переключаем «с забоем / без забоя»
                                            if (isLongBtn && wasActive) {
                                                state.longNoFace = !state.longNoFace;
                                                // Иконка подсказывает РЕЗУЛЬТАТ следующего нажатия:
                                                //   рисовка С забоем (longNoFace=false) → иконка БЕЗ забоя (класс no-face)
                                                //   рисовка БЕЗ забоя (longNoFace=true) → иконка С забоем (без класса)
                                                b.classList.toggle('no-face', !state.longNoFace);
                                                handleChange();
                                                return;
                                            }

                                           btns.forEach((x, j) => x.classList.toggle('active', j === i));
                                           state.viewMode = isLongBtn ? 'longitudinal' : 'section';
                                                       // Иконка «Разрез» подсказывает результат следующего нажатия (инверсно текущему состоянию):
                                                       //   longNoFace=false (сейчас с забоем) → иконка без забоя (no-face)
                                                       //   longNoFace=true  (сейчас без забоя) → иконка с забоем
                                                       const longBtn = document.getElementById('btn-view-longitudinal');
                                                       if (longBtn) longBtn.classList.toggle('no-face', !state.longNoFace);
                               // Флаг «без забоя» (state.longNoFace) НЕ сбрасываем при смене режима —
                               // состояние «без забоя» сохраняется и восстанавливается при возврате на «Разрез».
                               // Переключается он только повторным кликом по активной кнопке «Разрез».

                    resetDraftOnModeChange();   // сбросить незавершённый черновик при смене режима
                    // Строка «Выработка / Гор. / ПК»: в «Сечении» всегда видна, в «Разрезе» всегда скрыта
                    syncExcavationRow();
                    handleChange();
                });
    });
})();

// Перерисовка при resize с дебаунсом 120 мс — чтобы не дёргать drawSVG на каждый пиксель
let __resizeTimer = null;
window.addEventListener('resize', () => {
    clearTimeout(__resizeTimer);
    __resizeTimer = setTimeout(() => { handleChange(); }, 120);
});

/* стартовые отставания: анкеры и сетка = шаг анкерования, набрызг 5 м */
(function initLagDefaults() {
    const step = parseNum($('inp-bolt-step').value) || 0.9;
    $('inp-lag-bolts').value = fmt(step, 2);
    $('inp-lag-mesh').value = fmt(step, 2);
    $('inp-lag-shot').value = fmt(5, 2);
})();

handleChange();
requestAnimationFrame(() => { handleChange(); });

// ===== «РАССЧИТАТЬ МАТЕРИАЛЫ…» — ОТДЕЛЬНАЯ КАРТОЧКА =====
// Переносим чекбокс и весь блок материалов (длина, ампулы, диаметры, большая
// таблица) из карточки набрызгбетона в собственную карточку сразу после неё.
(function moveMaterialsCard() {
    const chk = document.getElementById('chk-materials');
    const block = document.getElementById('materials-block');
    if (!chk || !block) return;
    const label = chk.closest('label') || chk;
    const srcCard = label.closest('.card');
    if (!srcCard || srcCard.id === 'card-materials') return;   // уже перенесено
    let card = document.getElementById('card-materials');
    if (!card) {
        card = document.createElement('div');
        card.className = 'card';
        card.id = 'card-materials';
        srcCard.insertAdjacentElement('afterend', card);       // следом за набрызгом
    }
    card.appendChild(label);
    card.appendChild(block);
    label.classList.remove('sep-top');   // разделитель больше не нужен
})();
// ===== КАРТОЧКА «РЕЖИМ РАБОТЫ»: ГАРАНТИРОВАННОЕ ВОССТАНОВЛЕНИЕ =====
// Работает при любом состоянии index.html:
//  - если карточки «Режим работы» нет — создаёт её сразу после логотипа;
//  - если осталась отдельная карточка с заголовком «Рассчитать параметры» — удаляет её;
//  - внутри всегда две опции ОДИНАКОВЫМ шрифтом (класс checkbox-label):
//    «Указать параметры» и «Рассчитать параметры» (вторая пока отключена).
(function ensureModeCard() {
    const col = document.querySelector('.right-col');
    if (!col) return;

    // 1) находим карточку по заголовку «Режим работы»
    let card = Array.from(col.querySelectorAll('.card')).find(c => {
        const h = c.querySelector('h2');
        return h && /режим работы/i.test(h.textContent);
    }) || null;
    if (card) card.id = 'card-mode';

    // 2) удаляем отдельную карточку «Рассчитать параметры», если она осталась
    Array.from(col.querySelectorAll('.card')).forEach(c => {
        const h = c.querySelector('h2');
        if (h && /рассчитать параметры/i.test(h.textContent) && c !== card) c.remove();
    });

    // 3) если карточки «Режим работы» нет — создаём после логотипа
    if (!card) {
        card = document.createElement('div');
        card.className = 'card';
        card.id = 'card-mode';
        const logo = col.querySelector('.brand-header');
        col.insertBefore(card, logo ? logo.nextSibling : col.firstChild);
    }

    // 4) две опции одинаковым шрифтом; пересоздаём только если их не две
    const radios = card.querySelectorAll('input[type="radio"][name="mode"]');
    if (radios.length !== 2) {
        card.innerHTML =
            '<h2>Режим работы</h2>' +
            '<label class="checkbox-label"><input type="radio" name="mode" value="manual" checked> Указать параметры</label>' +
            '<label class="checkbox-label"><input type="radio" name="mode" value="auto" disabled title="Функция готовится"> Рассчитать параметры</label>';
    }
})();
// ============================================================================
// ТАБЛИЦА МАТЕРИАЛОВ: ГАРАНТИРОВАННОЕ СОЗДАНИЕ, ВИДИМОСТЬ И ЗАПОЛНЕНИЕ
// Не зависит от состояния index.html и calc.js:
//  - нет блока #materials-block — создаём в карточке набрызгбетона;
//  - нет таблицы #tbl-materials или её tbody — создаём;
//  - строки считаем САМИ по всем элементам, отмеченным в «Тип крепления»:
//    анкеры, ампулы, раствор, армокаркасы и сетка — даже БЕЗ анкеров,
//    набрызгбетон — всегда при включённом набрызге;
//  - обновляемся после каждого ввода, уже после основного handleChange.
// ============================================================================
(function ensureMaterialsTable() {
    // ---- 1) контейнер: блок материалов внутри карточки набрызгбетона ----
    let host = document.getElementById('materials-block');
    if (!host) {
        const chk = document.getElementById('chk-materials');
        const card = chk ? chk.closest('.card') : null;
        if (!card) return;                    // нет даже карточки — крепить некуда
        host = document.createElement('div');
        host.id = 'materials-block';
        card.appendChild(host);
    }

    // ---- 2) таблица с обязательным tbody (в него пишутся строки) ----
    const ensureTable = () => {
        let tbl = document.getElementById('tbl-materials');
        if (!tbl) {
            let wrap = host.querySelector('.big-table');
            if (!wrap) {
                wrap = document.createElement('div');
                wrap.className = 'big-table';          // класс прокрутки из style.css
                host.appendChild(wrap);
            }
            wrap.innerHTML =
                '<table id="tbl-materials">' +
                '<thead><tr><th>Показатель</th><th>На 1 п.м.</th><th>На выработку</th></tr></thead>' +
                '<tbody></tbody></table>';
            tbl = document.getElementById('tbl-materials');
        }
        if (tbl && !tbl.querySelector('tbody')) tbl.appendChild(document.createElement('tbody'));
        return tbl;
    };

    // ---- 3) строки по ВСЕМ отмеченным элементам крепи ----
    const buildRows = (res) => {
        const rows = [];
        const L = state.len > 0 ? state.len : 0;            // длина выработки, м
        const s = state.boltStep > 0 ? state.boltStep : 0;  // сетка установки, м
        const N = res.N_section || 0;                       // анкеров в сечении
        // объём проходки — всегда первой строкой
                // Объём проходки — по исходной площади (без учёта ручных контуров)
                const V_area = (typeof res.S_pass_base === 'number') ? res.S_pass_base : res.S_pass;
                rows.push(['Объём проходки', fmt(V_area, 1) + ' м³/п.м', fmt(V_area * L, 1) + ' м³']);
        // анкеры и зависящие позиции (ампулы, раствор)
        if (state.hasBolts && N > 0 && s > 0) {
            const total = Math.round(L / s) * N;            // анкеров на выработку
            const a_m = N / s;                              // анкеров на 1 п.м
            rows.push(['Анкеры (компл.)', fmt(a_m, 2) + ' шт./п.м', fmt(total, 0) + ' шт.']);
            if (state.boltType === 'steel-poly' && state.ampLen > 0) {
                rows.push(['Ампулы', fmt(a_m * state.ampCount, 1) + ' шт./п.м', fmt(total * state.ampCount, 0) + ' шт.']);
            }
            if (state.boltType === 'concrete') {
                const Lsh = state.boltLen * 1000 - 100;      // шпур без пера, мм
                const S_hole = Math.PI * Math.pow(state.holeD / 2, 2);  // сечение шпура, мм²
                const S_ank = Math.PI * Math.pow(state.boltD / 2, 2);   // сечение анкера, мм²
                const S_ring = Math.max(0, S_hole - S_ank);  // кольцо раствора, мм²
                const V_l = (S_ring * Lsh + S_hole * 150) / 1000000;    // л на 1 анкер (перо 150 мм)
                rows.push(['Раствор', fmt(a_m * V_l, 3) + ' л/п.м', fmt(total * V_l, 1) + ' л (' + fmt(total * V_l / 1000, 3) + ' м³)']);
            }
        }
        // армокаркасы: с анкерами — как анкеры, без анкеров — 1 каркас на ряд сетки
        if (state.hasFrame && s > 0) {
            const f_m = (state.hasBolts && N > 0) ? (N / s) : (1 / s);
            rows.push(['Армокаркасы', fmt(f_m, 2) + ' шт./п.м', fmt(Math.round(L * f_m), 0) + ' шт.']);
        }
        // сетка: с анкерами — полоса по анкерам сечения, без анкеров — контур без почвы
        if (state.hasMesh) {
            const mesh_m = (state.hasBolts && N > 0 && s > 0)
                ? ((N - 1) * s + 0.5)
                : Math.max(0, res.P - state.B);
            rows.push(['Сетка', fmt(mesh_m, 1) + ' м²/п.м', fmt(mesh_m * L, 1) + ' м²']);
        }
        // набрызгбетон: независимо от анкеров
        if (state.hasShot && state.shotT > 0) {
            const v = res.P * (state.shotT / 100);          // м³ на 1 п.м
            rows.push(['Набрызгбетон', fmt(v, 2) + ' м³/п.м', fmt(v * L, 1) + ' м³']);
        }
        return rows;
    };

    // ---- 4) заполнение и показ ----
    const fill = () => {
        const tbl = ensureTable();
        if (!tbl) return;
        const tbody = tbl.querySelector('tbody');
        if (!state.calcMaterials) { tbody.innerHTML = ''; return; }  // галочка снята — пусто
        const res = calculateAll();                       // пересчёт здесь же, без правки calc.js
        const rows = buildRows(res);
        tbody.innerHTML = rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('');
        tbl.style.display = '';                           // снимаем возможные скрытия
        tbl.style.visibility = '';
    };
    fill();
    // обновляем ПОСЛЕ основного handleChange на любое действие пользователя
    document.addEventListener('input', () => setTimeout(fill, 0), true);
    document.addEventListener('change', () => setTimeout(fill, 0), true);
    window.addEventListener('resize', () => setTimeout(fill, 0));
})();
/* ===== СБРОС ВСЕХ РУЧНЫХ РИСОВОК (контуры, анкеры, текст) =====
   Сбрасывает массивы ручных объектов и union-полигоны (в сечении и разрезе)
   на значения по умолчанию (пустые). Поля ввода (B, H, крепь и т.д.) НЕ трогаем. */
function resetAllDrawings() {
    state.mergedContoursSection = [];
    state.mergedContoursLong = [];
    state.manualTextsSection = [];
    state.manualTextsLong = [];
    state.manualAnchorsSection = [];
    state.manualAnchorsLong = [];
        state.manualDimsSection = [];
        state.manualDimsLong = [];
    state.unionPoly = null;
    state.unionLongPoly = null;

    // Сбросить и активные режимы инструментов (на случай, если что-то включено)
    deactivateContourMode();
    deactivateTextMode();
    deactivateAnchorMode();

    // Перерисовать (handleChange сам вызовет drawSVG + renderFinalOverlay/renderTextsOverlay/renderAnchorsOverlay)
    handleChange();
}
/* ============================================================================
   ИНТЕГРАЦИЯ ИНСТРУМЕНТА КОНТУРА
========================================================================== */
(function setupContourIntegration() {
    // 1. Инициализация слушателей мыши/клавиатуры на SVG канвасе
    initContourTool();

    // 2. Привязка обработчика клика на кнопку из index.html
        const btnContour = document.getElementById('btn-contour-toggle');
        if (btnContour) {
                        btnContour.addEventListener('click', () => {
                            // Взаимоисключение: выключить другие режимы (анкер, текст)
                            deactivateAnchorMode();
                            deactivateTextMode();
                            deactivateDimMode();
                            toggleContourMode();

                            // После переключения режима принудительно обновляем оверлей,
                            // чтобы если контур уже был сохранен ранее, он появился мгновенно.
                            setTimeout(renderFinalOverlay, 50);
                        });
        }

                                // Кнопка «Отмена» — удаляет последний нарисованный контур или текст текущего режима
                                const btnUndo = document.getElementById('btn-contour-undo');

                                // ===== ТЕКСТ: инициализация, кнопка, отрисовка =====
                                initTextTool();

                                const btnText = document.getElementById('btn-text-toggle');
                                if (btnText) {
                                                                        btnText.addEventListener('click', () => {
                                                                            // Взаимоисключение: выключить контур и анкер
                                                                            deactivateContourMode();
                                                                            deactivateAnchorMode();
                                                                            deactivateDimMode();
                                                                            toggleTextMode();
                                                                        });
                                }
// ===== РАЗМЕР: кнопка и инициализация =====
initDimTool();
const btnDim = document.getElementById('btn-dim-toggle');
if (btnDim) {
    btnDim.addEventListener('click', () => {
        // Взаимоисключение с другими инструментами
        deactivateContourMode();
        deactivateTextMode();
        deactivateAnchorMode();
        toggleDimMode();
    });
}
                                // Кнопка «Отмена» — теперь отменяет и текст (если последний — текст), иначе контур.
                                if (btnUndo) {
                                    btnUndo.addEventListener('click', () => {
                                        // Порядок отмены: анкер → текст → размер → контур (что было последним — то и убираем)
                                        if (!undoLastAnchor()) {
                                            if (!undoLastText()) {
                                                if (!undoLastDim()) undoLastContour();
                                            }
                                        }
                                    });
                                }

// ===== Кнопка «Обновить» — сброс всех ручных рисовок =====
const btnResetAll = document.getElementById('btn-reset-all');
if (btnResetAll) {
    btnResetAll.addEventListener('click', () => {
        resetAllDrawings();
    });
}
// ===== Кнопка «Копировать» =====
initCopyTool();

// ===== Кнопка «Ориентировка» — показать/скрыть поля ввода слева и справа от линейки ширины =====
(function initOrientation() {
    const btn = document.getElementById('btn-orientation');
    if (!btn) return;

    // Создаём инпуты ОДИН РАЗ и держим их постоянно в DOM — значения не теряются при смене режима.
    // Управляем только видимостью (display) и позицией (left/top).
    function ensureFields() {
        const holder = document.getElementById('orientation-fields');
        if (!holder) return null;

        // Левое и правое поля (Сечение) — создаём один раз
        let left = holder.querySelector('#orient-left');
        let right = holder.querySelector('#orient-right');
        if (!left) {
            left = document.createElement('input');
            left.className = 'orientation-input orient-left';
            left.type = 'text';
            left.maxLength = 6;
            left.id = 'orient-left';
            left.autocomplete = 'off';
            holder.appendChild(left);
        }
        if (!right) {
            right = document.createElement('input');
            right.className = 'orientation-input orient-right';
            right.type = 'text';
            right.maxLength = 6;
            right.id = 'orient-right';
            right.autocomplete = 'off';
            holder.appendChild(right);
        }

        // Поле для Разреза — создаём один раз
        let long = holder.querySelector('#orient-long');
        if (!long) {
            long = document.createElement('input');
            long.className = 'orientation-input orient-long';
            long.type = 'text';
            long.maxLength = 6;
            long.id = 'orient-long';
            long.autocomplete = 'off';
            holder.appendChild(long);
        }

        return holder;
    }

    // Скрыть все поля (значения остаются в инпутах)
    function clearFields() {
        const holder = document.getElementById('orientation-fields');
        if (!holder) return;
        holder.querySelectorAll('.orientation-input').forEach(el => { el.style.display = 'none'; });
    }

            // Расставить поля: в «Сечении» — два у концов линейки ширины, в «Разрезе» — одно над штриховкой забоя
            function placeFields() {
                const holder = ensureFields();
                if (!holder) return;

                const left  = holder.querySelector('#orient-left');
                const right = holder.querySelector('#orient-right');
                const long  = holder.querySelector('#orient-long');

                // --- Разрез: показываем только одно поле над штриховкой забоя ---
                if (state.viewMode === 'longitudinal') {
                    left.style.display  = 'none';
                    right.style.display = 'none';
                    long.style.display  = '';
                    const gL = window.__orientationGeomLong;
                    if (!gL) return;
                    const Hh = 28;                       // высота поля (совпадает со style.css)
                    const GAP = 10;                      // отступ над штриховкой, px
                    const w = long.offsetWidth || 100;
                    long.style.left = (gL.faceCenterX - w / 2) + 'px';
                    long.style.top  = (gL.faceTopY - Hh - GAP) + 'px';
                    return;
                }

                // --- Сечение: показываем два поля у концов линейки ширины ---
                long.style.display = 'none';
                left.style.display = '';
                right.style.display = '';
                const geom = window.__orientationGeom;
                if (!geom) return;

                const GAP = 10;                          // отступ поля от конца линейки, px
                const H = 24;                            // высота поля, px (совпадает со style.css)

                // Левое поле: его ПРАВЫЙ край на GAP левее leftX → left = leftX - GAP - ширина
                const w = left.offsetWidth || 90;
                left.style.left = Math.max(2, geom.leftX - GAP - w) + 'px';
                left.style.top  = (geom.railY - H / 2) + 'px';

                // Правое поле: его ЛЕВЫЙ край на GAP правее rightX
                right.style.left = (geom.rightX + GAP) + 'px';
                right.style.top  = (geom.railY - H / 2) + 'px';
            }

        // Клик по кнопке: переключить активное состояние и поля
        btn.addEventListener('click', () => {
            btn.classList.toggle('active');
            const on = btn.classList.contains('active');
            if (on) {
                // Показываем поля в текущем режиме (section → два, longitudinal → одно)
                requestAnimationFrame(placeFields);
            } else {
                clearFields();
            }
        });

    // При любом изменении (перерисовка чертежа, смена вида и т.п.) — переставить поля,
    // если кнопка активна и режим «Сечение». Иначе — скрыть.
        // При перерисовке чертежа: переставить поля, если кнопка активна (и в сечении, и в разрезе)
        document.addEventListener('draw:rendered', () => {
            if (btn.classList.contains('active')) {
                placeFields();
            } else {
                clearFields();
            }
        });
})();

// ===== АНКЕР: инициализация, кнопка, событие =====
initAnchorTool();
const btnAnchor = document.getElementById('btn-anchor-toggle');
if (btnAnchor) {
    btnAnchor.addEventListener('click', () => {
        // Взаимоисключение: выключить контур и текст
        deactivateContourMode();
        deactivateTextMode();
        deactivateDimMode();
        toggleAnchorMode();
    });
}
document.addEventListener('anchor:changed', () => { handleChange(); });

// Перерисовка текстов при любом изменении (контур, вид, ввод и т.д.)
document.addEventListener('text:changed', () => { handleChange(); });
document.addEventListener('contour:changed', () => { handleChange(); });

})();