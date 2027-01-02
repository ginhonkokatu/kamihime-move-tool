const log = document.getElementById("log");

let nextId = 1;

// 現在のターン
let currentTurn = 1;

// 過去ターン編集中なら、そのターン番号を保存
// nullなら通常入力
let editingTurn = null;

// 行動を保存するリスト
let moves = [];

let draggedMoveId = null;
let editorAction = null;

// ローカル試作版：通常／ベートーヴェン表示の切替
let toolMode = "normal";
let normalHeroName = "";
// 指定のS2/S3英霊は1～3アビの色が決まっている。
// その他（自由入力）と旧JSONの未知英霊は色変更を従来どおり許可する。
const HERO_PRESETS = Object.freeze({
    "弁慶": ["red", "yellow", "yellow"],
    "アルハザード": ["red", "yellow", "yellow"],
    "項羽": ["yellow", "red", "yellow"],
    "ナポレオン": ["yellow", "yellow", "red"],
    "クレオパトラ": ["yellow", "blue", "green"],
    "レオニダス": ["yellow", "red", "yellow"]
});
let customHeroButtonColors = null;
let previousHeroSelection = "";
function heroAbilityButtons() {
    return Array.from(document.querySelectorAll('#left-column > .character:first-child .buttons button'));
}
function applyHeroButtonColors(list) {
    heroAbilityButtons().forEach((button, index) => {
        if (index >= 3 || index >= list.length) return;
        const color = list[index] || "";
        button.dataset.color = color;
        button.classList.remove('blue','red','yellow','green','other');
        if (color) button.classList.add(color);
    });
}
function activeHeroPreset() {
    if (toolMode !== 'normal') return null;
    const selected = document.getElementById('hero-preset-select').value;
    return Object.prototype.hasOwnProperty.call(HERO_PRESETS, selected) ? HERO_PRESETS[selected] : null;
}
function syncHeroFields() {
    const selected = document.getElementById('hero-preset-select').value;
    const hero = document.getElementById('hero');
    const isBeethoven = toolMode === 'beethoven';
    document.getElementById('hero-choice').hidden = isBeethoven;
    document.getElementById('beethoven-hero-caption').hidden = !isBeethoven;
    hero.hidden = isBeethoven || selected !== '__other__';
    hero.readOnly = isBeethoven || selected !== '__other__';
}
// 名前からドロップダウンを復元。未知の名前・旧JSONの略称も保持する。
function syncHeroSelectionFromName(name) {
    const select = document.getElementById('hero-preset-select');
    select.value = Object.prototype.hasOwnProperty.call(HERO_PRESETS, name)
        ? name : (name ? '__other__' : '');
    previousHeroSelection = select.value;
    syncHeroFields();
}
function onHeroSelectionChange() {
    if (toolMode !== 'normal') return;
    const select = document.getElementById('hero-preset-select');
    const name = select.value;
    const hero = document.getElementById('hero');
    if (!Object.prototype.hasOwnProperty.call(HERO_PRESETS, previousHeroSelection)) {
        customHeroButtonColors = heroAbilityButtons().slice(0,3).map(button => button.dataset.color || '');
    }
    if (Object.prototype.hasOwnProperty.call(HERO_PRESETS, name)) {
        hero.value = name;
        applyHeroButtonColors(HERO_PRESETS[name]);
    } else {
        hero.value = '';
        if (customHeroButtonColors) applyHeroButtonColors(customHeroButtonColors);
    }
    normalHeroName = hero.value;
    previousHeroSelection = name;
    syncHeroFields();
    updateBeethovenFixedButtons();
    updateEditorFixedColor();
    updateLog();
    if (name === '__other__') hero.focus();
}
document.getElementById('hero-preset-select').addEventListener('change', onHeroSelectionChange);
document.getElementById('hero').addEventListener('input', () => {
    if (toolMode === 'normal') normalHeroName = document.getElementById('hero').value;
});
// 設定はキャラ・アビ番号単位。旧版の奇数偶数データも読み込む。
let abilityEffectSettings = {};
let summonEffectSettings = {};
function abilityEffectKey(characterId, number) { return `${characterId}:${Number(number)}`; }
function getAbilityEffectSetting(characterId, number) {
    const raw = abilityEffectSettings[abilityEffectKey(characterId, number)];
    if (!raw) return null;
    if (raw.mode === 'odd-even') return {mode:'cycle', length:2, effects:[String(raw.odd || ''), String(raw.even || '')]};
    if (raw.mode === 'cycle' && [2,3,5].includes(Number(raw.length))) {
        return {mode:'cycle', length:Number(raw.length), effects:Array.from({length:Number(raw.length)}, (_,i) => String(raw.effects?.[i] || ''))};
    }
    return null;
}
function getCharacterDisplayName(id) {
    if (toolMode === 'beethoven' && id === 'hero') return 'ベートーヴェン';
    return document.getElementById(id)?.value.trim() || ({hero:'英霊',char1:'神姫1',char2:'神姫2',char3:'神姫3',char4:'神姫4'})[id] || id;
}
function getSummonEffectSetting(id) {
    const item=summonEffectSettings[id];
    if (!item || !['every','interval','specific'].includes(item.mode)) return null;
    return item;
}
// 引数のカウンターを更新して、該当召喚で発動した効果の配列を返す。
function calculateSummonEffects(move, counters) {
    if (move.type !== 'summon') return [];
    const result=[];
    for (const id of ['hero','char1','char2','char3','char4']) {
        const setting=getSummonEffectSetting(id);
        if (!setting) continue;
        counters[id]=(counters[id] || 0)+1;
        const count=counters[id];
        const interval=Math.max(1, Math.min(99, Number(setting.interval) || 3));
        const summonName=String(move.text || '').replace(/召喚$/, '').trim();
        const name=String(setting.summonName || '').replace(/召喚$/, '').trim();
        const triggered= setting.mode==='every' ||
            (setting.mode==='interval' && count % interval === 0) ||
            (setting.mode==='specific' && name !== '' && summonName === name);
        if (triggered) result.push({characterId:id, name:getCharacterDisplayName(id), text:String(setting.effect || '効果の説明なし'), count});
    }
    return result;
}

const SCORE_COLORS = ["red", "yellow", "green", "blue"];
const SCORE_NAMES = { red: "紅", yellow: "黄", green: "翠", blue: "蒼" };

// ベートーヴェンの1～3アビは黄アビ固定（旋律は発生しない）。
// 通常モードで保存したボタン色は変更せず、専用モード中だけ見た目と入力色を上書きする。
function isFixedBeethovenAbility(characterId, number) {
    return toolMode === "beethoven" && characterId === "hero" &&
        Number(number) >= 1 && Number(number) <= 3;
}

function isFixedPresetAbility(characterId, number) {
    return characterId === 'hero' && Number(number) >= 1 && Number(number) <= 3 && !!activeHeroPreset();
}
function isFixedHeroAbility(characterId, number) {
    return isFixedBeethovenAbility(characterId, number) || isFixedPresetAbility(characterId, number);
}
function effectiveAbilityColor(characterId, number, storedColor) {
    if (isFixedBeethovenAbility(characterId, number)) return 'yellow';
    if (isFixedPresetAbility(characterId, number)) return activeHeroPreset()[Number(number)-1];
    return storedColor || '';
}

function effectiveMoveColor(move) {
    if (move.type !== "ability") return move.color || "";
    // 既存JSONに保存された履歴色は上書きしない。
    // 新規入力・編集の色だけ英霊プリセットで固定する。
    return isFixedBeethovenAbility(move.characterId, move.abilityNumber) ? 'yellow' : (move.color || '');
}

function isFixedBeethovenButton(button) {
    return (toolMode === 'beethoven' || !!activeHeroPreset()) && heroAbilityButtons().slice(0,3).includes(button);
}

function updateBeethovenFixedButtons() {
    const preset = activeHeroPreset();
    heroAbilityButtons().forEach((button, index) => {
        if (toolMode === 'beethoven' && index < 3) {
            button.title = `ベートーヴェン${index + 1}アビ：黄固定・旋律獲得なし`;
            button.setAttribute('aria-label', `${index + 1}アビ（黄固定・旋律獲得なし）`);
        } else if (preset && index < 3) {
            const color = {red:'赤',yellow:'黄',green:'緑',blue:'青'}[preset[index]];
            button.title = `${document.getElementById('hero').value}${index + 1}アビ：${color}固定`;
            button.setAttribute('aria-label', `${index + 1}アビ（${color}固定）`);
        } else {
            button.removeAttribute('aria-label');
            button.removeAttribute('title');
        }
    });
}

function updateEditorFixedColor() {
    const character = document.getElementById('editor-character').value;
    const number = Number(document.getElementById('editor-number').value);
    const selector = document.getElementById('editor-color');
    const fixed = isFixedHeroAbility(character, number);
    selector.disabled = fixed;
    selector.title = fixed ? '選択した英霊の1～3アビは指定色で固定されています' : '';
    if (fixed) selector.value = effectiveAbilityColor(character, number, selector.value);
}


// 譜面によって発動する効果の段階。2アビとターン終了時のアシストに共通。
// 数値は通常時のもの。専用英霊武器「コロル・メロディア」の強化分は含まない。
const SCORE_EFFECTS = {
    red: [
        {at: 1, text: "敵全体に、紅譜面の枚数×6回の自属性ダメージ（倍率4.0／1回の上限30万）"}
    ],
    yellow: [
        {at: 1, text: "味方全体に攻撃・防御UP（各10%／4T／累積可、譜面の枚数分付与）"},
        {at: 2, text: "味方全体のバーストゲージUP（譜面1枚につき10）"},
        {at: 3, text: "味方全体に通常攻撃・アビリティ・バースト性能UP（各威力・上限10%／6T／累積可、枚数分付与）"},
        {at: 4, text: "味方全体に通常攻撃ダメージ＋5万／アビ＋4万／バースト＋25万（4T／累積可、枚数分付与）"},
        {at: 5, text: "味方全体に特殊攻撃UP（50%／3T／消去不可）"}
    ],
    green: [
        {at: 1, text: "味方全体のHP回復（譜面1枚につき上限1,600）"},
        {at: 2, text: "味方全体の状態異常を2つ回復"},
        {at: 3, text: "味方全体に被ダメージカット25%（3T）・防壁2,500"},
        {at: 4, text: "味方全体に被ダメージ－1,000（3T）・状態異常吸収2回・防御UP100%（3T）"},
        {at: 5, text: "味方全体にバーストヒール上限800・トランスドレイン上限150・サスティン上限300（各4T）、キュアボトル1個生成"}
    ],
    blue: [
        {at: 1, text: "敵全体に攻撃DOWN（10%／6T／累積可、譜面の枚数分付与）"},
        {at: 2, text: "敵全体に防御DOWN（10%／6T／累積可、譜面の枚数分付与）"},
        {at: 3, text: "敵全体に与ダメージDOWN（30%／4T）"},
        {at: 4, text: "敵全体に魔力封印（2T）"},
        {at: 5, text: "敵全体に通常攻撃耐性・バースト耐性DOWN（各20%／3T）"}
    ]
};

function buildScoreTooltip(color, count) {
    const tooltip = document.createElement("div");
    tooltip.className = "score-tooltip";
    tooltip.id = `score-tooltip-${color}`;
    tooltip.setAttribute("role", "tooltip");
    const heading = document.createElement("div");
    heading.className = "score-tooltip-title";
    heading.textContent = `${SCORE_NAMES[color]}譜面 ${count}枚の効果`;
    tooltip.append(heading);
    const summary = document.createElement("p");
    summary.className = "score-tooltip-summary";
    summary.textContent = count ? "チェック付きの効果が現在発動します。" : "このターンはまだ譜面を獲得していません。";
    tooltip.append(summary);
    const list = document.createElement("ul");
    list.className = "score-effect-list";
    for (const effect of SCORE_EFFECTS[color]) {
        const li = document.createElement("li");
        li.className = `score-effect ${count >= effect.at ? "score-effect-active" : "score-effect-locked"}`;
        const level = document.createElement("span");
        level.className = "score-effect-level";
        level.textContent = `${effect.at}枚～`;
        const detail = document.createElement("span");
        detail.textContent = effect.text;
        li.append(level, detail);
        list.append(li);
    }
    tooltip.append(list);
    if (color === "red" && count) {
        const amount = document.createElement("p");
        amount.className = "score-tooltip-detail";
        amount.textContent = `現在は合計${count * 6}回のダメージ。`;
        tooltip.append(amount);
    }
    if (color === "green" && count) {
        const amount = document.createElement("p");
        amount.className = "score-tooltip-detail";
        amount.textContent = `現在のHP回復上限：${(1600 * count).toLocaleString("ja-JP")}。`;
        tooltip.append(amount);
    }
    if (color === "yellow" && count >= 2) {
        const amount = document.createElement("p");
        amount.className = "score-tooltip-detail";
        amount.textContent = `現在のバーストゲージ増加量：${count * 10}。`;
        tooltip.append(amount);
    }
    const note = document.createElement("p");
    note.className = "score-tooltip-note";
    note.textContent = "ベートーヴェン2アビは同系統の効果を即時発動。3アビは自身以外の味方の同色アビCTを譜面数分短縮。専用英霊武器の強化効果は反映していません。";
    tooltip.append(note);
    return tooltip;
}

function toggleScoreTooltip(event, color) {
    event.stopPropagation();
    const item = event.currentTarget;
    const wasOpen = item.classList.contains("score-tooltip-open");
    document.querySelectorAll(".score-count-item.score-tooltip-open").forEach(el => {
        el.classList.remove("score-tooltip-open");
        el.setAttribute("aria-expanded", "false");
    });
    if (!wasOpen) {
        item.classList.add("score-tooltip-open");
        item.setAttribute("aria-expanded", "true");
    }
}

document.addEventListener("click", event => {
    if (!event.target.closest(".score-count-item")) {
        document.querySelectorAll(".score-count-item.score-tooltip-open").forEach(el => {
            el.classList.remove("score-tooltip-open");
            el.setAttribute("aria-expanded", "false");
        });
    }
});
document.addEventListener("keydown", event => {
    if (event.key === "Escape") document.querySelectorAll(".score-count-item.score-tooltip-open").forEach(el => {
        el.classList.remove("score-tooltip-open");
        el.setAttribute("aria-expanded", "false");
    });
});

function setMode(mode, options = {}) {
    if (mode !== "normal" && mode !== "beethoven") return;
    if (mode !== toolMode) {
        const hero = document.getElementById("hero");
        if (mode === "beethoven") {
            if (!options.keepHero) normalHeroName = hero.value;
            hero.value = "ベートーヴェン";
        } else {
            hero.value = normalHeroName;
        }
        toolMode = mode;
    }
    document.body.classList.toggle("beethoven-mode", toolMode === "beethoven");
    document.getElementById("beethoven-panel").hidden = toolMode !== "beethoven";
    document.getElementById("tab-normal").setAttribute("aria-selected", toolMode === "normal" ? "true" : "false");
    document.getElementById("tab-beethoven").setAttribute("aria-selected", toolMode === "beethoven" ? "true" : "false");
    syncHeroFields();
    updateBeethovenFixedButtons();
    updateEditorFixedColor();
    updateLog();
}

function isBeethovenFirstAbility(move) {
    // 旧版JSONには beethovenTrigger が存在せず、英霊名が「弁当」等の略称の場合もある。
    // 専用モードでの解析時は表示テキストではなく英霊枠とアビ番号で判定する。
    // analyzeScoreTurn はベートーヴェン専用モードでしか呼ばれない。
    return move.type === "ability" && (
        (move.characterId === "hero" && Number(move.abilityNumber) === 1) ||
        (move.beethovenTrigger === true && Number(move.abilityNumber) === 1) ||
        /^ベートーヴェン\s*1アビ/.test(String(move.text || ""))
    );
}

// ベートーヴェン自身のアビ（1～4アビ）は旋律を発生させない。
// 旧JSONのようにcharacterIdがない行動も、表示名から判定する。
function isBeethovenSelfAbility(move) {
    return move.type === "ability" && (
        move.characterId === "hero" ||
        /^ベートーヴェン\s*[1-4]アビ/.test(String(move.text || ""))
    );
}

// ベートーヴェン1アビの組み合わせ別追加効果。色は順不同。
// 無効な3色でも1アビの追加効果は発動するが、譜面は増えない。
const SCORE_COMBINATIONS = {
    "red,red,red":       {color: "red",    effect: "敵ランダムに5回自属性ダメージ（減衰40万）"},
    "yellow,yellow,yellow": {color: "yellow", effect: "味方全体の急所攻撃確率UP（累積）"},
    "blue,blue,blue":    {color: "blue",   effect: "敵全体にランダムな状態異常"},
    "green,green,green": {color: "green",  effect: "味方全体にリジェネ・被回復上限UP"},
    "blue,green,yellow": {color: "red",    effect: "敵全体に2回自属性ダメージ（減衰200万）"},
    "blue,green,red":    {color: "yellow", effect: "味方全体に会心・旺盛"},
    "green,red,yellow":  {color: "blue",   effect: "敵全体の攻撃・防御DOWN（専用・必中・累積）"},
    "blue,red,yellow":   {color: "green",  effect: "味方全体のHP回復"}
};
const NO_SCORE_EFFECT = "味方全体の異常耐性UP（累積可）";

function resolveScoreOutcome(three) {
    const key = three.slice().sort().join(",");
    return SCORE_COMBINATIONS[key] || {color: null, effect: NO_SCORE_EFFECT};
}

function resolveScoreColor(three) {
    return three.length === 3 ? resolveScoreOutcome(three).color : null;
}

// 旋律は3つまで。満杯になった後の色付きアビは新しい旋律として保持しない。
// ベートーヴェン1アビの入力で現在保持する旋律を消費し、次の旋律の記録を始める。
function analyzeScoreTurn(actions) {
    const groupsByStart = {};
    const groupsByEnd = {};
    const linkedRows = {};
    const warnings = {};
    const gained = {red: 0, yellow: 0, green: 0, blue: 0};
    const groups = [];
    let pending = [];
    let discardedSinceTrigger = 0;
    let discardedTotal = 0;

    actions.forEach((move, index) => {
        if (isBeethovenFirstAbility(move)) {
            const colors = pending.map(item => item.color);
            const insufficient = pending.length < 3;
            const outcome = insufficient
                ? {color: null, effect: "旋律不足のため追加効果なし"}
                : resolveScoreOutcome(colors);
            const color = outcome.color;
            const wasFull = color && gained[color] >= 5;
            const obtained = Boolean(color && !wasFull);
            if (obtained) gained[color]++;
            const resultName = insufficient
                ? "無効・譜面なし"
                : color
                    ? `${SCORE_NAMES[color]}の譜面 ${obtained ? "+1" : "上限5枚（増加なし）"}`
                    : "譜面なし";
            const shortfall = pending.length < 3 ? `（旋律${pending.length}/3）` : "";
            const resultText = `${resultName}${shortfall} ／ ${outcome.effect}`;
            const memberIndexes = [...pending.map(item => item.index), index];
            const group = {color: color || "none", start: memberIndexes[0], end: index,
                memberIndexes, resultText, obtained, effect: outcome.effect,
                combination: colors.map(c => SCORE_NAMES[c]).join("・") || "旋律なし"};
            groups.push(group);
            // 使われた旋律と1アビが隣接していれば一つの色枠で囲む。
            // 間に無効な行動が入る場合は、その行動を囲まず、採用された行だけ枠を付ける。
            if (memberIndexes.every((n, i) => i === 0 || n === memberIndexes[i - 1] + 1)) {
                groupsByStart[group.start] = group;
                groupsByEnd[group.end] = group;
            } else {
                memberIndexes.forEach(n => { linkedRows[n] = group; });
            }
            if (discardedSinceTrigger) {
                warnings[index] = `MAXCOUNTで破棄 ${discardedSinceTrigger}回`;
            }
            pending = [];
            discardedSinceTrigger = 0;
        } else if (isBeethovenSelfAbility(move)) {
            // ボタンの表示色に関係なく、本人の2～4アビは旋律を獲得しない。
            // 旋律が3/3でも、本人のアビはMAXCOUNT破棄として数えない。
            warnings[index] = "旋律獲得なし（ベートーヴェン自身のアビ）";
        } else if (move.type === "ability" && SCORE_COLORS.includes(move.color)) {
            if (pending.length < 3) {
                pending.push({index, color: move.color});
            } else {
                warnings[index] = "MAXCOUNT：旋律3/3のため破棄";
                discardedSinceTrigger++;
                discardedTotal++;
            }
        } else if (move.type === "ability" && move.color === "other") {
            warnings[index] = "旋律対象外";
        }
    });
    return {groupsByStart, groupsByEnd, linkedRows, warnings, gained,
        pending, discardedSinceTrigger, discardedTotal, groups};
}

function updateScorePanel(totals, pending, activeTurn, discardedSinceTrigger = 0) {
    const label = document.getElementById("score-turn-label");
    if (label) label.textContent = `ターン${activeTurn}`;
    for (const color of SCORE_COLORS) {
        const count = Math.min(5, totals[color] || 0);
        document.getElementById(`score-${color}`).textContent = String(count);
        const item = document.querySelector(`.score-count-item[data-score-color="${color}"]`);
        const wasOpen = item.classList.contains("score-tooltip-open");
        item.querySelector(".score-tooltip")?.remove();
        item.append(buildScoreTooltip(color, count));
        item.setAttribute("aria-label", `${SCORE_NAMES[color]}譜面${count}枚。効果を表示`);
        item.setAttribute("aria-expanded", String(wasOpen));
    }
    const pendingString = pending.length
        ? pending.map(item => SCORE_NAMES[item.color]).join("・") + `（${pending.length}/3${pending.length === 3 ? "・MAXCOUNT" : ""}）`
        : "なし";
    const discardedNote = discardedSinceTrigger ? ` ／ 破棄${discardedSinceTrigger}回` : "";
    document.getElementById("score-pending").textContent =
        `ターン${activeTurn}の未変換旋律：${pendingString}${discardedNote}`;
}

function loadScoreDemo() {
    if (moves.length && !confirm("現在の行動履歴をサンプルに置き換えます。よろしいですか？")) return;
    if (toolMode !== "beethoven") setMode("beethoven");
    document.getElementById("char1").value = "アルゴス";
    document.getElementById("char2").value = "神姫2";
    document.getElementById("char3").value = "神姫3";
    document.getElementById("char4").value = "神姫4";
    const definitions = [
        [1, "char1", 1, "red"], [1, "char1", 2, "red"], [1, "char1", 3, "red"], [1, "hero", 1, "yellow"],
        [2, "char1", 1, "yellow"], [2, "char2", 2, "green"], [2, "char3", 3, "blue"], [2, "hero", 1, "yellow"],
        [3, "char1", 1, "green"], [3, "char2", 2, "green"], [3, "char3", 3, "green"],
        [3, "char1", 4, "yellow"], [3, "char2", 4, "red"], [3, "hero", 1, "yellow"]
    ];
    moves = [];
    for (let turn = 1; turn <= 3; turn++) {
        for (const [t, characterId, abilityNumber, color] of definitions) {
            if (t !== turn) continue;
            const info = getAbilityInfo(characterId, abilityNumber);
            moves.push({ id: ++nextId + Date.now(), turn, type:"ability", ...info,
                color, memo: "", beethovenTrigger: characterId === "hero" && abilityNumber === 1 });
        }
        if (turn < 3) moves.push({id: ++nextId + Date.now(), turn, type:"attack", text:"バーストOFF攻撃", color:"", memo:""});
    }
    editingTurn = null;
    currentTurn = 3;
    updateLog();
    scrollToActiveTurn();
}


function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[ch]);
}

// 試作：2・3・5回周期、及びキャラクター別の召喚時追加効果。
function openAbilityEffectDialog(characterId, number) {
    const dialog=document.getElementById('ability-effect-dialog');
    if (characterId) document.getElementById('ability-effect-character').value=characterId;
    if (number) document.getElementById('ability-effect-number').value=String(number);
    populateAbilityEffectDialog(); populateSummonEffectDialog(); dialog.showModal();
}
function closeAbilityEffectDialog() { document.getElementById('ability-effect-dialog').close(); }
function populateAbilityEffectDialog() {
    const charId=document.getElementById('ability-effect-character').value;
    const num=Number(document.getElementById('ability-effect-number').value);
    const item=getAbilityEffectSetting(charId,num);
    const mode=item ? String(item.length) : 'normal';
    document.querySelector(`input[name="ability-effect-mode"][value="${mode}"]`).checked=true;
    renderCycleEffectFields();
    for (let i=0;i<(item?.length || 0);i++) {
        const field=document.getElementById(`ability-cycle-effect-${i}`);
        if (field) field.value=item.effects[i] || '';
    }
    updateAbilityEffectPreview();
}
function renderCycleEffectFields() {
    const count=Number(document.querySelector('input[name="ability-effect-mode"]:checked').value);
    const region=document.getElementById('ability-effect-fields');
    region.hidden=![2,3,5].includes(count);
    region.innerHTML='';
    if (![2,3,5].includes(count)) return;
    for (let i=0;i<count;i++) {
        const label=document.createElement('label');
        label.textContent=`${i+1}回目の効果`;
        const field=document.createElement('input');
        field.id=`ability-cycle-effect-${i}`;
        field.type='text';field.maxLength=180;field.placeholder=`${i+1}段階目の効果を入力`;
        field.addEventListener('input',updateAbilityEffectPreview);
        label.append(field);region.append(label);
    }
}
function updateAbilityEffectPreview() {
    const count=Number(document.querySelector('input[name="ability-effect-mode"]:checked').value);
    const charId=document.getElementById('ability-effect-character').value;
    const number=Number(document.getElementById('ability-effect-number').value);
    const target=document.getElementById('ability-effect-preview');
    if (![2,3,5].includes(count)) {
        target.innerHTML='<strong>プレビュー</strong><div>通常：発動サイクルの追加表示はありません。</div>';
        return;
    }
    let content=`<div class="preview-title">${escapeHtml(getCharacterDisplayName(charId))}${number}アビ：${count}回周期</div>`;
    const effects=Array.from({length:count},(_,i)=>document.getElementById(`ability-cycle-effect-${i}`)?.value.trim() || '（効果を入力）');
    for (let n=1;n<=count+1;n++) {
        const stage=(n-1)%count;
        content+=`<div class="preview-line">${n}回目 <strong>${stage+1}/${count}</strong>：${escapeHtml(effects[stage])}</div>`;
    }
    target.innerHTML=content;
}
function saveCycleEffectSetting() {
    const id=document.getElementById('ability-effect-character').value;
    const number=Number(document.getElementById('ability-effect-number').value);
    const key=abilityEffectKey(id,number);
    const length=Number(document.querySelector('input[name="ability-effect-mode"]:checked').value);
    if ([2,3,5].includes(length)) abilityEffectSettings[key]={mode:'cycle',length,
        effects:Array.from({length},(_,i)=>document.getElementById(`ability-cycle-effect-${i}`).value.trim())};
    else delete abilityEffectSettings[key];
    updateLog();
    document.getElementById('ability-effect-preview').insertAdjacentHTML('beforeend','<div class="saved-hint">保存しました</div>');
}
function populateSummonEffectDialog() {
    const id=document.getElementById('summon-effect-character').value;
    const setting=getSummonEffectSetting(id);
    document.querySelector(`input[name="summon-effect-mode"][value="${setting?.mode || 'none'}"]`).checked=true;
    document.getElementById('summon-effect-interval').value=setting?.interval || 3;
    document.getElementById('summon-effect-name').value=setting?.summonName || '';
    document.getElementById('summon-effect-text').value=setting?.effect || '';
    updateSummonEffectFields();
}
function updateSummonEffectFields() {
    const mode=document.querySelector('input[name="summon-effect-mode"]:checked').value;
    document.getElementById('summon-effect-fields').hidden=mode==='none';
    document.getElementById('summon-interval-wrap').hidden=mode!=='interval';
    document.getElementById('summon-specific-wrap').hidden=mode!=='specific';
}
function saveSummonEffectSetting() {
    const id=document.getElementById('summon-effect-character').value;
    const mode=document.querySelector('input[name="summon-effect-mode"]:checked').value;
    if (mode==='none') delete summonEffectSettings[id];
    else summonEffectSettings[id]={mode,
        interval:Math.max(1, Math.min(99, Number(document.getElementById('summon-effect-interval').value) || 3)),
        summonName:document.getElementById('summon-effect-name').value.trim(),
        effect:document.getElementById('summon-effect-text').value.trim()};
    updateLog();
    document.getElementById('summon-effect-text').insertAdjacentHTML('afterend','<span class="saved-hint">保存しました</span>');
}
document.getElementById('ability-effect-character').addEventListener('change',populateAbilityEffectDialog);
document.getElementById('ability-effect-number').addEventListener('change',populateAbilityEffectDialog);
document.querySelectorAll('input[name="ability-effect-mode"]').forEach(el=>el.addEventListener('change',()=>{renderCycleEffectFields();updateAbilityEffectPreview();}));
document.getElementById('summon-effect-character').addEventListener('change',populateSummonEffectDialog);
document.querySelectorAll('input[name="summon-effect-mode"]').forEach(el=>el.addEventListener('change',updateSummonEffectFields));
document.getElementById('ability-effect-form').addEventListener('submit',e=>e.preventDefault());

function getAbilityInfo(characterId, number) {
    const label = document.getElementById(characterId).value.trim() ||
        ({ hero: "英霊", char1: "神姫1", char2: "神姫2", char3: "神姫3", char4: "神姫4" })[characterId];
    return { text: `${label}${number}アビ`, characterId, abilityNumber: Number(number) };
}

function updateCounter() {
    const turn = editingTurn ?? currentTurn;
    const actions = moves.filter(move => Number(move.turn) === turn && move.type === "ability");
    const counts = { blue: 0, red: 0, yellow: 0, green: 0, other: 0 };
    actions.forEach(move => {
        const color = effectiveMoveColor(move) || "other";
        counts[color in counts ? color : "other"]++;
    });
    document.getElementById("counter-turn").textContent = `ターン${turn}${editingTurn !== null ? "（編集中）" : ""}`;
    document.getElementById("counter-total").textContent = `アビ使用 ${actions.length}回`;
    document.getElementById("counter-colors").textContent =
        `青${counts.blue} / 赤${counts.red} / 黄${counts.yellow} / 緑${counts.green} / 他${counts.other}`;
}

function openAbilityEditor(mode, id, turn) {
    const dialog = document.getElementById("ability-editor");
    const move = moves.find(item => item.id === id);
    if (mode === "edit" && (!move || move.type !== "ability")) return;
    const targetTurn = mode === "append" ? Number(turn) : Number(move?.turn);
    editorAction = { mode, id, turn: targetTurn };
    document.getElementById("editor-title").textContent = mode === "edit" ? "アビリティを修正" : "アビリティを挿入";
    document.getElementById("editor-character").value = move?.characterId || "hero";
    document.getElementById("editor-number").value = String(move?.abilityNumber || 1);
    document.getElementById("editor-color").value = move ? effectiveMoveColor(move) : "";
    updateEditorFixedColor();
    dialog.showModal();
}

document.getElementById('editor-character').addEventListener('change', updateEditorFixedColor);
document.getElementById('editor-number').addEventListener('change', updateEditorFixedColor);

document.getElementById("ability-editor-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!editorAction) return;
    const { mode, id, turn } = editorAction;
    const characterId = document.getElementById("editor-character").value;
    const number = Number(document.getElementById("editor-number").value);
    const color = effectiveAbilityColor(characterId, number, document.getElementById("editor-color").value);
    const info = getAbilityInfo(characterId, number);
    const current = moves.findIndex(move => move.id === id);
    if (mode === "edit" && current >= 0) {
        Object.assign(moves[current], info, {color,
            beethovenTrigger: toolMode === "beethoven" && characterId === "hero" && number === 1});
    } else if (mode === "insert" && current >= 0) {
        moves.splice(current, 0, { id: Date.now() + Math.random(), turn,
            type: "ability", ...info, color, memo: "",
            beethovenTrigger: toolMode === "beethoven" && characterId === "hero" && number === 1 });
    } else if (mode === "append") {
        const lastIndex = moves.map(move => Number(move.turn)).lastIndexOf(turn);
        moves.splice(lastIndex + 1, 0, { id: Date.now() + Math.random(), turn,
            type: "ability", ...info, color, memo: "",
            beethovenTrigger: toolMode === "beethoven" && characterId === "hero" && number === 1 });
    }
    editorAction = null;
    document.getElementById("ability-editor").close();
    updateLog();
});

// 長押しで色変更（スマホ）。長押し直後のクリックは入力として扱わない。
document.querySelectorAll('.character .buttons button[oncontextmenu]').forEach(button => {
    let longPressTimer = null;
    let longPressed = false;
    button.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse') return;
        longPressed = false;
        clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => { changeColor(button); longPressed = true; }, 550);
    });
    const cancel = () => clearTimeout(longPressTimer);
    button.addEventListener('pointerup', cancel);
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('pointerleave', cancel);
    button.addEventListener('click', event => {
        if (longPressed) { event.stopImmediatePropagation(); event.preventDefault(); longPressed = false; }
    }, true);
});

// 行動追加
function addMove(type, name, color = "") {

    // 過去ターン編集中ならそのターン、通常時は現在ターン
    const targetTurn = editingTurn ?? currentTurn;

    moves.push({
        id: Date.now() + Math.random(),
        turn: targetTurn,
        type: type,
        text: name,
        color: color,
        memo: ""
    });

    updateLog();
    scrollToActionWhenAdded();

}

function addAbility(button, id, number) {

    const name = document.getElementById(id).value;

    const color = button.dataset.color || "";

    const info = getAbilityInfo(id, number);
    const targetTurn = editingTurn ?? currentTurn;
    moves.push({ id: Date.now() + Math.random(), turn: targetTurn,
        type: "ability", ...info, color: effectiveAbilityColor(id, number, button.dataset.color), memo: "",
        beethovenTrigger: toolMode === "beethoven" && id === "hero" && Number(number) === 1 });
    updateLog();
    scrollToActionWhenAdded();

}

function startTurnEdit(turn) {

    editingTurn = Number(turn);

    updateLog();

}

function endTurnEdit() {

    editingTurn = null;

    updateLog();

}

// 履歴から次に入力すべきターンを求める。
// 最終ターンの攻撃が残っている場合だけ、次ターンに進む。
function getNextTurnFromMoves() {
    if (moves.length === 0) return 1;
    const lastTurn = Math.max(...moves.map(move => Number(move.turn) || 1));
    const lastTurnMoves = moves.filter(move => Number(move.turn) === lastTurn);
    const lastMove = lastTurnMoves[lastTurnMoves.length - 1];
    return lastTurn + (lastMove?.type === "attack" ? 1 : 0);
}

function syncCurrentTurn() {
    currentTurn = getNextTurnFromMoves();
    if (editingTurn !== null && editingTurn > currentTurn) editingTurn = null;
}

// 指定ターン以降を消して、そのターンから入力し直す。
function restartFromTurn(turn) {
    turn = Number(turn);
    if (!Number.isInteger(turn) || turn < 1) return;
    const toDelete = moves.filter(move => Number(move.turn) >= turn).length;
    if (!confirm(`ターン${turn}以降の行動（${toDelete}件）を削除して、ターン${turn}から作り直します。\nこの操作は元に戻せません。続行しますか？`)) return;
    moves = moves.filter(move => Number(move.turn) < turn);
    editingTurn = null;
    currentTurn = turn;
    updateLog();
}

function scrollToPageTop() {
    window.scrollTo({top: 0, behavior: 'smooth'});
}

function updateBackToTopVisibility() {
    const button = document.getElementById('back-to-top');
    if (!button) return;
    button.hidden = window.scrollY < 350;
}
window.addEventListener('scroll', updateBackToTopVisibility, {passive: true});

// 行動履歴を画面に表示
function updateLog() {

    log.innerHTML = "";

    const turnEditStatus = document.getElementById("turnEditStatus");
    const turnEditText = document.getElementById("turnEditText");

    if (turnEditStatus && turnEditText) {

        if (editingTurn !== null) {

            turnEditStatus.style.display = "block";

            turnEditText.textContent =
                `編集中：ターン${editingTurn} ／ 通常の進行：ターン${currentTurn}`;

        } else {

            turnEditStatus.style.display = "none";

        }

    }

    updateCounter();

    // アビリティ累計回数
    let abilityCount = {};
    const summonTriggerCounts = {};
    const activeTurnScore = {red: 0, yellow: 0, green: 0, blue: 0};
    const activeTurn = (editingTurn ?? currentTurn);
    let activeTurnPending = [];
    let activeTurnDiscarded = 0;

    // ターンごとにまとめる
    let turnMap = {};

    for (let i = 0; i < moves.length; i++) {

        let move = moves[i];

        if (!turnMap[move.turn]) {
            turnMap[move.turn] = [];
        }

        turnMap[move.turn].push(move);

    }

    // ターンごとに表示
    for (let turn of Object.keys(turnMap).sort((a, b) => Number(a) - Number(b))) {

        let turnAbilityCount = 0;

        let colorCount = {
          blue: 0,
         red: 0,
         yellow: 0,
         green: 0,
         other: 0
         };

        const scoreAnalysis = toolMode === "beethoven" ? analyzeScoreTurn(turnMap[turn]) : null;
        if (scoreAnalysis) {
            if (Number(turn) === activeTurn) {
                for (const color of SCORE_COLORS) activeTurnScore[color] = Math.min(5, scoreAnalysis.gained[color]);
                activeTurnPending = scoreAnalysis.pending;
                activeTurnDiscarded = scoreAnalysis.discardedSinceTrigger;
            }
        }
        // まずこのターンのHTMLを作る
        let turnHtml = turnMap[turn].map((move, moveIndex) => {

            let text = move.text;

            // 攻撃以外ならアビ回数を数える
            if (move.type === "ability") {

                turnAbilityCount++;

                const moveColor = effectiveMoveColor(move);
                if (colorCount[moveColor] !== undefined) {
                 colorCount[moveColor]++;
                 }

                if (!abilityCount[text]) {
                    abilityCount[text] = 0;
                }

                abilityCount[text]++;

                text += `（${abilityCount[text]}回目）`;

            }

            text = escapeHtml(text);
            // 同じアビの通算使用回数とは別に、このターン内で何発目かを表示
            const turnAbilityOrder = move.type === "ability"
                ? `<span class="turn-ability-order">${turnAbilityCount}回目</span>`
                : "";
            const currentEffect=move.type==='ability' ? getAbilityEffectSetting(move.characterId,move.abilityNumber) : null;
            const cycleStep=currentEffect ? (abilityCount[move.text]-1)%currentEffect.length : -1;
            const effectText=currentEffect ? currentEffect.effects[cycleStep] : '';
            const cycleLabel=currentEffect
              ? `<span class="parity-detail"><span class="parity-mark">${cycleStep+1}/${currentEffect.length}段階：</span>${escapeHtml(effectText || '効果の説明なし')}</span>` : '';
            const triggeredSummons=move.type==='summon' ? calculateSummonEffects(move,summonTriggerCounts) : [];
            const summonLabel=triggeredSummons.map(s=>`<span class="summon-effect-detail">${escapeHtml(s.name)}・召喚追加効果：${escapeHtml(s.text)}</span>`).join('');
            const memoText = escapeHtml(move.memo || "");
            const startGroup = scoreAnalysis?.groupsByStart[moveIndex];
            const endGroup = scoreAnalysis?.groupsByEnd[moveIndex];
            const linkedGroup = scoreAnalysis?.linkedRows[moveIndex];
            const scoreStart = startGroup
                ? `<div class="score-frame" data-score="${startGroup.color}" title="${escapeHtml(startGroup.combination)}">` : "";
            const resultGroup = endGroup || (linkedGroup?.end === moveIndex ? linkedGroup : null);
            const scoreEnd = endGroup
                ? `<div class="score-gained">${escapeHtml(endGroup.resultText)}</div></div>` : "";
            const linkedResult = !endGroup && resultGroup
                ? `<div class="score-gained score-gained-separate" data-score="${resultGroup.color}">${escapeHtml(resultGroup.resultText)}</div>` : "";
            const warning = scoreAnalysis?.warnings[moveIndex]
                ? `<span class="score-warning">${escapeHtml(scoreAnalysis.warnings[moveIndex])}</span>` : "";
            const linkedClass = linkedGroup ? ` score-linked score-linked-${linkedGroup.color}` : "";
            const displayColor = effectiveMoveColor(move);
                  return `
                    ${scoreStart}
                    <div
    class="move ${displayColor}${linkedClass}"
    draggable="true"
    data-id="${move.id}"
    ondragstart="dragStart(${move.id})"
    ondragover="dragOver(event)"
    ondragenter="dragEnter(event)"
    ondragleave="dragLeave(event)"
    ondrop="dropMove(event, ${move.id})">

                      <span class="drag-handle">☰</span>

                         <span class="move-text">${text}${turnAbilityOrder}${cycleLabel}${summonLabel}${warning}</span>

                         <button class="edit-action" onclick="openAbilityEditor('insert', ${move.id})" title="この前にアビを挿入">＋</button>
                         ${move.type === 'ability' ? `<button class="edit-action" onclick="openAbilityEditor('edit', ${move.id})" title="アビを修正">編集</button>` : ''}
                         <button onclick="editMemo(${move.id})" title="メモ">📝</button>
                         <button onclick="deleteMove(${move.id})" title="削除">×</button>

                          ${move.memo ? `<div class="memo">${memoText}</div>` : ""}
                 </div>
                    ${scoreEnd}${linkedResult}
                 `;

        }).join("");

        // ベートーヴェン専用：各ターン終了時点の譜面枚数を履歴の見出しに表示。
        // 既存の MAXCOUNT・本人アビ除外・色組み合わせ判定と共通の解析結果を使用する。
        const turnScoreSummary = scoreAnalysis ? `
            <div class="turn-score-summary" aria-label="ターン${turn}終了時点の譜面獲得数">
                <div class="turn-score-heading">譜面獲得数 <small>（このターン）</small></div>
                <div class="turn-score-counts">
                    ${SCORE_COLORS.map(color => {
                        const scoreCount = Math.min(5, scoreAnalysis.gained[color] || 0);
                        return `<span class="turn-score-count turn-score-${color}"
                            title="ターン${turn}：${SCORE_NAMES[color]}譜面 ${scoreCount}枚"
                            aria-label="${SCORE_NAMES[color]}譜面${scoreCount}枚">
                            <span>${SCORE_NAMES[color]}</span><strong>${scoreCount}</strong>
                        </span>`;
                    }).join("")}
                </div>
            </div>` : "";

        // HTMLが完成した後に表示
        log.innerHTML += `
    <div class="turn" data-turn="${turn}">

        <h3>
            ターン${turn}（アビ${turnAbilityCount}回）

            <br>

            🔵${colorCount.blue}
            🔴${colorCount.red}
            🟡${colorCount.yellow}
            🟢${colorCount.green}
            ⚫${colorCount.other}

        </h3>

        ${turnScoreSummary}

        <div class="turn-actions">
            <button class="turn-edit-button"
                onclick="openAbilityEditor('append', 0, ${turn})">
                ＋ 末尾にアビを追加
            </button>
            <button class="restart-turn-button"
                onclick="restartFromTurn(${turn})"
                title="このターン以降を削除して作り直す">
                ここから作り直す
            </button>
        </div>

        ${turnHtml}

    </div>
`;

    }
    if (toolMode === "beethoven") updateScorePanel(activeTurnScore, activeTurnPending, activeTurn, activeTurnDiscarded);
}

function undo() {
    if (moves.length === 0) return;
    moves.pop();
    syncCurrentTurn();
    updateLog();
}

function resetLog() {

    moves = [];
    currentTurn = 1;
    editingTurn = null;

    updateLog();

}

function attack(isBurst) {

    if (isBurst) {
        addMove("attack", "バーストON攻撃");
    } else {
        addMove("attack", "バーストOFF攻撃");
    }

    // 通常入力のときだけ次のターンへ
    if (editingTurn === null) {
        currentTurn++;
        updateLog();
    }

}

const colors = [
    "",
    "blue",
    "red",
    "yellow",
    "green",
    "other"
];

function changeColor(button) {

    // ベートーヴェン、指定S2/S3英霊の1～3アビは右クリック・長押しでも色を変えられない。
    if (isFixedBeethovenButton(button)) return;
    let index = colors.indexOf(button.dataset.color);

    if (index === -1) index = 0;

    index++;

    if (index >= colors.length) {
        index = 0;
    }

    button.dataset.color = colors[index];

    button.className = "";

    if (colors[index] !== "") {
        button.classList.add(colors[index]);
    }

}

function deleteMove(id) {
    moves = moves.filter(move => move.id !== id);
    syncCurrentTurn();
    updateLog();
}

function editMemo(id) {

    const move = moves.find(move => move.id === id);

    if (!move) return;

    const memo = prompt("メモを入力", move.memo);

    if (memo !== null) {
        move.memo = memo;
        updateLog();
    }

}

function saveData() {

     const data = {
     currentTurn: currentTurn,
     moves: moves,
     toolMode: toolMode,
     normalHeroName: normalHeroName,
     abilityEffectSettings: abilityEffectSettings,
     summonEffectSettings: summonEffectSettings,
     hero: document.getElementById("hero").value,
     char1: document.getElementById("char1").value,
     char2: document.getElementById("char2").value,
     char3: document.getElementById("char3").value,
     char4: document.getElementById("char4").value,

    buttonColors: []
 };
 document.querySelectorAll(".buttons button").forEach(button => {

    data.buttonColors.push({
        color: button.dataset.color || ""
    });

});



    const json = JSON.stringify(data, null, 2);

    const blob = new Blob([json], { type: "application/json" });

    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");

    a.href = url;
    a.download = "神姫ムーブ.json";

    a.click();

    URL.revokeObjectURL(url);

}

// 表計算ソフトで開けるUTF-8（BOM付き）CSVを保存する。1行=1行動。
// JSONは引き続き再編集用の保存形式として残す。
function exportCsv() {
    const headers = ["ターン", "ターン内順番", "ターン内アビ回数", "種類", "キャラクター", "アビ番号", "行動内容", "色", "アビ通算回数", "メモ", "ベートーヴェン譜面判定", "備考", "発動サイクル段階", "発動サイクル効果", "召喚時追加効果"];
    const typeLabels = {ability: "アビリティ", summon: "召喚", attack: "攻撃"};
    const colorLabels = {red: "赤", yellow: "黄", green: "緑", blue: "青", other: "その他"};
    const rows = [headers];
    const abilityTotals = new Map();
    const csvSummonTriggerCounts = {};
    const turnList = [...new Set(moves.map(move => Number(move.turn)))].sort((a, b) => a - b);
    const party = {hero: document.getElementById("hero").value,
        char1: document.getElementById("char1").value,
        char2: document.getElementById("char2").value,
        char3: document.getElementById("char3").value,
        char4: document.getElementById("char4").value};

    for (const turn of turnList) {
        const actions = moves.filter(move => Number(move.turn) === turn);
        const analysis = toolMode === "beethoven" ? analyzeScoreTurn(actions) : null;
        let turnAbilityNo = 0;
        actions.forEach((move, index) => {
            const isAbility = move.type === "ability";
            if (isAbility) turnAbilityNo++;
            const key = (move.characterId || "") + "|" + (move.abilityNumber || "") + "|" + (move.text || "");
            if (isAbility) abilityTotals.set(key, (abilityTotals.get(key) || 0) + 1);
            const group = analysis?.groupsByEnd[index] ||
                (analysis?.linkedRows[index]?.end === index ? analysis.linkedRows[index] : null);
            const note = analysis?.warnings[index] || "";
            rows.push([
                turn, index + 1, isAbility ? turnAbilityNo : "",
                typeLabels[move.type] || move.type || "",
                isAbility ? (party[move.characterId] || "") : "",
                isAbility ? move.abilityNumber || "" : "",
                move.text || "", isAbility ? colorLabels[effectiveMoveColor(move)] || "" : "",
                isAbility ? abilityTotals.get(key) : "", move.memo || "",
                group ? group.resultText : "", note,
                isAbility && getAbilityEffectSetting(move.characterId,move.abilityNumber) ?
                    `${(abilityTotals.get(key)-1) % getAbilityEffectSetting(move.characterId,move.abilityNumber).length + 1}/${getAbilityEffectSetting(move.characterId,move.abilityNumber).length}` : '',
                isAbility && getAbilityEffectSetting(move.characterId,move.abilityNumber) ?
                    getAbilityEffectSetting(move.characterId,move.abilityNumber).effects[(abilityTotals.get(key)-1)%getAbilityEffectSetting(move.characterId,move.abilityNumber).length] : '',
                move.type==='summon' ? calculateSummonEffects(move,csvSummonTriggerCounts).map(s=>`${s.name}：${s.text}`).join(' / ') : ''
            ]);
        });
    }
    function safeCsvCell(value) {
        let text = String(value ?? "");
        // Excel等でセルの式として実行されないよう、先頭が特殊記号なら無害化する。
        if (/^[\s]*[=+@-]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
    }
    const payload = "\uFEFF" + rows.map(row => row.map(safeCsvCell).join(",")).join("\r\n");
    const blob = new Blob([payload], {type: "text/csv;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "神姫ムーブ_行動表.csv";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function loadData(event) {

    const file = event.target.files[0];

    if (!file) return;

    const reader = new FileReader();

    reader.onload = function(e) {

        let data;
        try {
            data = JSON.parse(e.target.result);
            if (!data || !Array.isArray(data.moves)) throw new Error("moves がありません");
        } catch (error) {
            alert(`JSONを読み込めませんでした：${error.message}`);
            return;
        }

        // モード情報のない旧JSONは、選択中のタブで読み込む。
        // 「通常」を選んだ状態なら通常モード、「ベートーヴェン」なら専用モードで再解析する。
        const targetMode = data.toolMode === "beethoven" || data.toolMode === "normal"
            ? data.toolMode : toolMode;
        moves = data.moves;
        abilityEffectSettings = {};
        if (data.abilityEffectSettings && typeof data.abilityEffectSettings === 'object' && !Array.isArray(data.abilityEffectSettings)) {
            for (const [key,value] of Object.entries(data.abilityEffectSettings)) {
                if (!/^(hero|char[1-4]):[1-4]$/.test(key) || !value) continue;
                if (value.mode==='odd-even') abilityEffectSettings[key]={mode:'odd-even',odd:String(value.odd || ''),even:String(value.even || '')};
                if (value.mode==='cycle' && [2,3,5].includes(Number(value.length))) {
                    const length=Number(value.length);
                    abilityEffectSettings[key]={mode:'cycle',length,effects:Array.from({length},(_,i)=>String(value.effects?.[i] || ''))};
                }
            }
        }
        summonEffectSettings = {};
        if (data.summonEffectSettings && typeof data.summonEffectSettings==='object' && !Array.isArray(data.summonEffectSettings)) {
            for (const [key,value] of Object.entries(data.summonEffectSettings)) {
                if (!/^(hero|char[1-4])$/.test(key) || !value || !['every','interval','specific'].includes(value.mode)) continue;
                summonEffectSettings[key]={mode:value.mode,interval:Math.max(1,Math.min(99,Number(value.interval)||3)),
                    summonName:String(value.summonName || ''),effect:String(value.effect || '')};
            }
        }
        editingTurn = null;
        syncCurrentTurn();
        const importedHero = String(data.hero || "");
        normalHeroName = String(data.normalHeroName || importedHero);
        document.getElementById("hero").value = targetMode === "beethoven" ? "ベートーヴェン" : importedHero;
        for (const id of ["char1", "char2", "char3", "char4"]) {
            document.getElementById(id).value = String(data[id] || "");
        }
        toolMode = "normal";
        setMode(targetMode, {keepHero: true});

const buttons = document.querySelectorAll(".buttons button");

buttons.forEach((button, index) => {

    button.dataset.color = "";

    button.classList.remove("blue", "red", "yellow", "green", "other");

    if (data.buttonColors[index]) {

        const color = data.buttonColors[index].color;

        button.dataset.color = color;

        if (color !== "") {
            button.classList.add(color);
        }

    }

});
        // 旧JSONを含めて、選択状態と色指定を復元する。
        syncHeroSelectionFromName(normalHeroName);
        customHeroButtonColors = heroAbilityButtons().slice(0,3).map(button => button.dataset.color || '');
        if (targetMode === 'normal' && activeHeroPreset()) applyHeroButtonColors(activeHeroPreset());
        updateBeethovenFixedButtons();
        updateEditorFixedColor();
        updateLog();

    };

    reader.readAsText(file);
    event.target.value = "";

}

function addSummon(id) {

    const name = document.getElementById(id).value;

    addMove("summon", name + "召喚");

}

function addFixedSummon(name) {

    addMove("summon", name + "召喚");

}

function addSummon(id) {

    const name = document.getElementById(id).value;

    if (name === "") return;

    addMove("summon", name + "召喚");

}

function dragStart(id) {

    draggedMoveId = id;

}

function dragOver(event) {

    event.preventDefault();

}

function dropMove(event, targetId) {

    event.preventDefault();

    event.currentTarget.classList.remove("drag-over");

    if (draggedMoveId === null) return;
    if (draggedMoveId === targetId) return;

    const draggedIndex = moves.findIndex(move => move.id === draggedMoveId);
    const targetIndex = moves.findIndex(move => move.id === targetId);

    if (draggedIndex === -1 || targetIndex === -1) return;

    const draggedMove = moves[draggedIndex];
    const targetMove = moves[targetIndex];

    if (draggedMove.turn !== targetMove.turn) return;

    moves.splice(draggedIndex, 1);

    const newTargetIndex = moves.findIndex(move => move.id === targetId);

    moves.splice(newTargetIndex, 0, draggedMove);

    draggedMoveId = null;

    updateLog();

}

function dragEnter(event) {

    event.currentTarget.classList.add("drag-over");

}

function dragLeave(event) {

    event.currentTarget.classList.remove("drag-over");

}
syncHeroSelectionFromName(document.getElementById('hero').value);
customHeroButtonColors = heroAbilityButtons().slice(0,3).map(button => button.dataset.color || '');
updateBeethovenFixedButtons();
updateLog();
updateBackToTopVisibility();


// 右の行動履歴を独立スクロールする。左の操作パネルやページは動かさない。
function bringActionIntoLogView(actionElement, behavior = 'smooth') {
    const container = document.getElementById('log-container');
    if (!container || !actionElement) return;
    const wrapRect = container.getBoundingClientRect();
    const turnElement = actionElement.closest('.turn') || actionElement;
    const turnRect = turnElement.getBoundingClientRect();
    const rect = actionElement.getBoundingClientRect();
    const margin = 12;

    // 横方向はターンカードの左端を揃え、行動名が途中から欠けるのを防ぐ。
    const dx = turnRect.left - wrapRect.left - margin;
    // 縦方向は追加された行動が隠れないようにする。
    const topEdge = wrapRect.top + margin;
    const bottomEdge = wrapRect.bottom - margin;
    let dy = 0;
    if (rect.bottom > bottomEdge) dy = rect.bottom - bottomEdge;
    else if (rect.top < topEdge) dy = rect.top - topEdge;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        container.scrollBy({left: dx, top: dy, behavior});
    }
}

function scrollToActionWhenAdded() {
    const id = moves[moves.length - 1]?.id;
    if (id == null) return;
    requestAnimationFrame(() => {
        const target = Array.from(document.querySelectorAll('#log .move')).find(el => Number(el.dataset.id) === Number(id));
        bringActionIntoLogView(target, 'auto');
    });
}

function scrollToActiveTurn() {
    const container = document.getElementById('log-container');
    if (!container) return;
    const current = editingTurn ?? currentTurn;
    const cards = Array.from(document.querySelectorAll('#log .turn'));
    const target = cards.find(card => Number(card.dataset.turn) === current) || cards[cards.length - 1];
    if (!target) return;
    const items = target.querySelectorAll('.move');
    const lastItem = items[items.length - 1] || target;
    bringActionIntoLogView(lastItem);
}
