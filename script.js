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

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[ch]);
}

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
        const color = move.color || "other";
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
    document.getElementById("editor-color").value = move?.color || "";
    dialog.showModal();
}

document.getElementById("ability-editor-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!editorAction) return;
    const { mode, id, turn } = editorAction;
    const characterId = document.getElementById("editor-character").value;
    const number = Number(document.getElementById("editor-number").value);
    const color = document.getElementById("editor-color").value;
    const info = getAbilityInfo(characterId, number);
    const current = moves.findIndex(move => move.id === id);
    if (mode === "edit" && current >= 0) {
        Object.assign(moves[current], info, {color});
    } else if (mode === "insert" && current >= 0) {
        moves.splice(current, 0, { id: Date.now() + Math.random(), turn,
            type: "ability", ...info, color, memo: "" });
    } else if (mode === "append") {
        const lastIndex = moves.map(move => Number(move.turn)).lastIndexOf(turn);
        moves.splice(lastIndex + 1, 0, { id: Date.now() + Math.random(), turn,
            type: "ability", ...info, color, memo: "" });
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
        type: "ability", ...info, color: button.dataset.color || "", memo: "" });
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

        // まずこのターンのHTMLを作る
        let turnHtml = turnMap[turn].map(move => {

            let text = move.text;

            // 攻撃以外ならアビ回数を数える
            if (move.type === "ability") {

                turnAbilityCount++;

                if (colorCount[move.color] !== undefined) {
                 colorCount[move.color]++;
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
            const memoText = escapeHtml(move.memo || "");
                  return `
                    <div
    class="move ${move.color}"
    draggable="true"
    data-id="${move.id}"
    ondragstart="dragStart(${move.id})"
    ondragover="dragOver(event)"
    ondragenter="dragEnter(event)"
    ondragleave="dragLeave(event)"
    ondrop="dropMove(event, ${move.id})">

                      <span class="drag-handle">☰</span>

                         <span class="move-text">${text}${turnAbilityOrder}</span>

                         <button class="edit-action" onclick="openAbilityEditor('insert', ${move.id})" title="この前にアビを挿入">＋</button>
                         ${move.type === 'ability' ? `<button class="edit-action" onclick="openAbilityEditor('edit', ${move.id})" title="アビを修正">編集</button>` : ''}
                         <button onclick="editMemo(${move.id})" title="メモ">📝</button>
                         <button onclick="deleteMove(${move.id})" title="削除">×</button>

                          ${move.memo ? `<div class="memo">${memoText}</div>` : ""}
                 </div>
                 `;

        }).join("");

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

function loadData(event) {

    const file = event.target.files[0];

    if (!file) return;

    const reader = new FileReader();

    reader.onload = function(e) {

        const data = JSON.parse(e.target.result);

        moves = Array.isArray(data.moves) ? data.moves : [];
        editingTurn = null;
        syncCurrentTurn();

        document.getElementById("hero").value = data.hero;
        document.getElementById("char1").value = data.char1;
        document.getElementById("char2").value = data.char2;
        document.getElementById("char3").value = data.char3;
        document.getElementById("char4").value = data.char4;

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
