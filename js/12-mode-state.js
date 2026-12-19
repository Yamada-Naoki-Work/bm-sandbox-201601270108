// ============================================================================
// 12-mode-state.js
// 120秒モード・ハイスコア・HUD最小化/ヒント表示
// 主な定義: MODE_120_DURATION, MODE_120_DEATH_PENALTY, PENALTY_NOTICE_DURATION, sessionHighScores, gameModeState, getTopHighScoreKills, formatClockTime, recordSessionHighScore, refreshHighscoreUI, syncMode120TimerHUD, hudMinimized, setHudMinimized, tipsVisible, setTipsVisible
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const MODE_120_DURATION = 120.0;
const MODE_120_DEATH_PENALTY = 10.0;
const PENALTY_NOTICE_DURATION = 1.65;

const sessionHighScores = [];

const gameModeState = {
  screen: 'MENU',
  mode: 'TEST',
  timerRemaining: MODE_120_DURATION,
  kills: 0,
  deaths: 0,
  penaltyFlashTimer: 0,
  penaltyNoticeTimer: 0,
  lastPenaltySec: MODE_120_DEATH_PENALTY
};

function getTopHighScoreKills() {
  if (sessionHighScores.length === 0) return 0;
  return Math.max(...sessionHighScores.map((r) => r.kills));
}

function formatClockTime(dateObj) {
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  const ss = String(dateObj.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function recordSessionHighScore(kills, deaths) {
  const entry = {
    kills: Math.max(0, Math.floor(kills)),
    deaths: Math.max(0, Math.floor(deaths)),
    recordedAt: formatClockTime(new Date())
  };
  const prevBestKills = sessionHighScores.length > 0
    ? getTopHighScoreKills()
    : -1;
  const isNewBest = entry.kills > prevBestKills;
  sessionHighScores.push(entry);
  sessionHighScores.sort((a, b) => {
    if (b.kills !== a.kills) return b.kills - a.kills;
    return a.deaths - b.deaths;
  });
  if (sessionHighScores.length > 15) {
    sessionHighScores.length = 15;
  }
  refreshHighscoreUI();
  return isNewBest;
}

function refreshHighscoreUI() {
  const topKills = getTopHighScoreKills();
  if (mode120HighHud) {
    mode120HighHud.textContent = `${topKills}`;
  }
  if (sessionHighScores.length === 0) {
    if (hsSummaryVal) hsSummaryVal.textContent = tx('hs.none');
    if (hsBestKills) hsBestKills.textContent = '0';
    if (hsBestDeaths) hsBestDeaths.textContent = '-';
    if (highscoreList) {
      highscoreList.innerHTML = '<div class="highscore-empty">' + tx('hs.empty') + '</div>';
    }
    return;
  }
  const top = sessionHighScores[0];
  if (hsSummaryVal) hsSummaryVal.textContent = tx('hs.summary_kills', { n: top.kills });
  if (hsBestKills) hsBestKills.textContent = `${top.kills}`;
  if (hsBestDeaths) hsBestDeaths.textContent = tx('hs.times', { n: top.deaths });

  if (highscoreList) {
    highscoreList.innerHTML = sessionHighScores.map((rec, idx) => (
      `<div class="highscore-item">` +
        `<span class="rank">#${idx + 1}</span>` +
        `<span class="main-score">${tx('hs.item_kills', { n: rec.kills })}</span>` +
        `<span class="sub-meta">${tx('hs.item_meta', { deaths: rec.deaths, at: rec.recordedAt })}</span>` +
      `</div>`
    )).join('');
  }
}
refreshHighscoreUI();

function syncMode120TimerHUD() {
  const isMode120Active = gameModeState.mode === 'MODE_120' && gameModeState.screen !== 'MENU';
  if (mode120TimerBanner) {
    mode120TimerBanner.classList.toggle('active', isMode120Active);
    mode120TimerBanner.classList.toggle('urgent', isMode120Active && gameModeState.timerRemaining <= 15.0);
    mode120TimerBanner.classList.toggle('penalty-flash', isMode120Active && gameModeState.penaltyFlashTimer > 0);
  }
  if (mode120TimerValue) {
    const val = Math.max(0, gameModeState.timerRemaining);
    mode120TimerValue.textContent = val.toFixed(2);
  }
  if (mode120KillsHud) {
    mode120KillsHud.textContent = `${gameModeState.kills}`;
  }
  if (mode120HighHud) {
    const bestSoFar = Math.max(getTopHighScoreKills(), gameModeState.kills);
    mode120HighHud.textContent = `${bestSoFar}`;
  }
  if (mode120PenaltyNotice) {
    const showPenalty = isMode120Active && gameModeState.penaltyNoticeTimer > 0;
    mode120PenaltyNotice.classList.toggle('active', showPenalty);
    if (showPenalty) {
      mode120PenaltyNotice.textContent = tx('m120.penalty_notice', { sec: gameModeState.lastPenaltySec.toFixed(0) });
    }
  }
}
syncMode120TimerHUD();

let hudMinimized = true;
function setHudMinimized(minimized) {
  hudMinimized = Boolean(minimized);
  hudTopLeft.classList.toggle('minimized', hudMinimized);
  hudTopRight.classList.toggle('minimized', hudMinimized);
  if (hudMinimized && tuningDrawer) {
    tuningDrawer.classList.remove('open');
  }
  hudMinToggleBtn.textContent = hudMinimized ? 'HUD ▼' : 'HUD ▲';
}
setHudMinimized(true);

hudMinToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  setHudMinimized(!hudMinimized);
});

let tipsVisible = false;
function setTipsVisible(visible) {
  tipsVisible = Boolean(visible);
  hintBar.classList.toggle('hidden', !tipsVisible);
  tipsToggleBtn.textContent = tipsVisible ? tx('tips.on') : tx('tips.off');
  tipsToggleBtn.classList.toggle('off', !tipsVisible);
}
setTipsVisible(false);

tipsToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  setTipsVisible(!tipsVisible);
});
closeHintBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  setTipsVisible(false);
});

['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'touchend'].forEach((evt) => {
  hudTopRight.addEventListener(evt, (e) => e.stopPropagation());
  hintBar.addEventListener(evt, (e) => e.stopPropagation());
  mainMenuOverlay.addEventListener(evt, (e) => e.stopPropagation());
  resultOverlay.addEventListener(evt, (e) => e.stopPropagation());
  highscoreModalOverlay.addEventListener(evt, (e) => e.stopPropagation());
});

// メインメニューにも、画面下のバージョン表記と同じ値を出す
(function showMenuVersion() {
  const footer = document.getElementById('buildVersionFooter');
  const label = document.getElementById('menuVersionLabel');
  if (footer && label) label.textContent = footer.textContent;
})();
