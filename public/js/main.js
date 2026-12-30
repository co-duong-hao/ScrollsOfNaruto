import {
  CARDS,
  getCardTitle,
  formatCardLogName,
  isSameJpViName,
  normalizeSearchText,
} from '/shared/cards.js';
import {
  createGame,
  useCard,
  endTurn,
  pickBotAction,
  needTarget,
  isValidTarget,
  EDO_HP,
} from '/shared/engine.js';
import { SFX } from './sound.js';
import { VFX } from './vfx.js';
import { getCardFxProfile } from './skillFxMap.js';
import { CombatAnim } from './combatAnim.js';
import { initCardHolo, triggerShowcaseWobble } from './cardHolo.js';
import { initCursorFire } from './cursorFire.js';
import {
  esc,
  ECOL,
  RCOL,
  renderCard,
  renderSeat,
  renderRulesModal,
  renderCodexModal,
  renderAutoPromptModal,
  renderQuickReactionsModal,
  renderVictoryOverlay,
  renderCardInspectModal,
  getFilteredCodexCards,
  renderCastBanner,
  KONOHA_CREST_SVG,
  ARENA_SEAL_SVG,
} from './ui.js';

const $ = (id) => document.getElementById(id);

const state = {
  mode: 'menu', // menu | offline_setup | online_menu | lobby | game
  G: null,
  socket: null,
  you: null,
  isOnlineHost: false,
  lobby: null,
  offlineCount: 4,
  lastOfflinePlayers: null,
  nick: localStorage.getItem('son_nick') || 'Ninja',
  modal: null, // null | 'rules' | 'codex' | 'reactions'
  codexRank: 'ALL',
  codexSearch: '',
  inspectCardId: null,
  inspectFlipped: false,
  inspectFromCodex: false,
  busy: false,
  waitOnline: false,
  cast: null,
  fl: [],
  pendingAfterFx: null,
  msg: '',
  rulebookText: '',
  autoPrompt: null,
  sandboxSearch: '',
  sandboxGiveTo: 0,
  dark: localStorage.getItem('son_theme') !== 'light',
  bgVideo: localStorage.getItem('son_bg_video') !== '0',
  bgmOpen: localStorage.getItem('son_bgm_open') !== '0',
};

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.dark ? 'dark' : 'light');
}
applyTheme();

function applyBgmDock() {
  const dock = $('bgmDock');
  if (dock) dock.classList.toggle('is-collapsed', !state.bgmOpen);
}
applyBgmDock();

const BGM_TRACKS = [
  {
    id: '1584791972',
    title: 'Morning',
    artist: 'MUSASHI PROJECT',
    src: 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/64/64/91/646491e6-0615-be42-9d81-e8efd622a5bc/mzaf_3793298420802114168.plus.aac.p.m4a',
    art: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/fe/b1/ef/feb1ef00-89f2-6b9e-d961-2ffebfc55b7f/4534530133762.jpg/100x100bb.jpg',
    url: 'https://music.apple.com/us/album/morning/1584791969?i=1584791972',
  },
  {
    id: '1584792218',
    title: 'Loneliness',
    artist: 'MUSASHI PROJECT',
    src: 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/b4/51/60/b451604b-ad59-ce56-44ae-3cb77e826ba5/mzaf_450514379178870700.plus.aac.p.m4a',
    art: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/fe/b1/ef/feb1ef00-89f2-6b9e-d961-2ffebfc55b7f/4534530133762.jpg/100x100bb.jpg',
    url: 'https://music.apple.com/us/album/loneliness/1584791969?i=1584792218',
  },
  {
    id: '1584792227',
    title: 'Evening',
    artist: 'MUSASHI PROJECT',
    src: 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/92/5f/90/925f9080-3c64-4930-f1e0-44d369e9d3cd/mzaf_8071669503517722134.plus.aac.p.m4a',
    art: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/fe/b1/ef/feb1ef00-89f2-6b9e-d961-2ffebfc55b7f/4534530133762.jpg/100x100bb.jpg',
    url: 'https://music.apple.com/us/album/evening/1584791969?i=1584792227',
  },
  {
    id: '1584792224',
    title: 'Sexiness',
    artist: 'Toshio Masuda',
    src: 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/e2/73/64/e273643b-6433-5a69-e230-9a396b30a78b/mzaf_8052869636653722806.plus.aac.p.m4a',
    art: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/fe/b1/ef/feb1ef00-89f2-6b9e-d961-2ffebfc55b7f/4534530133762.jpg/100x100bb.jpg',
    url: 'https://music.apple.com/us/album/sexiness/1584791969?i=1584792224',
  },
];

const bgmSavedVol = Number(localStorage.getItem('son_bgm_vol'));
const bgmSavedTrack = Number(localStorage.getItem('son_bgm_track'));
const bgmState = {
  trackIdx:
    Number.isInteger(bgmSavedTrack) && bgmSavedTrack >= 0 && bgmSavedTrack < BGM_TRACKS.length
      ? bgmSavedTrack
      : 0,
  vol: Number.isFinite(bgmSavedVol) && bgmSavedVol >= 0 && bgmSavedVol <= 100 ? bgmSavedVol : 20,
  muted: localStorage.getItem('son_bgm_muted') === '1',
  loop: localStorage.getItem('son_bgm_loop') !== '0',
};

function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function renderBgmPlaylist() {
  const wrap = $('bgmPlaylist');
  if (!wrap) return;
  wrap.innerHTML = BGM_TRACKS.map(
    (tr, idx) =>
      `<button type="button" class="bgm-track-pill ${idx === bgmState.trackIdx ? 'is-active' : ''}" onclick="appActions.bgmSelectTrack(${idx})" title="${esc(tr.title)} — ${esc(tr.artist)}">${esc(tr.title)}</button>`
  ).join('');
}

function loadBgmTrack(idx, autoPlay = false) {
  const audio = $('bgmAudio');
  const nextIdx = ((idx % BGM_TRACKS.length) + BGM_TRACKS.length) % BGM_TRACKS.length;
  bgmState.trackIdx = nextIdx;
  localStorage.setItem('son_bgm_track', String(nextIdx));
  const tr = BGM_TRACKS[nextIdx];

  const head = $('bgmDockTitle');
  if (head) head.textContent = `Nhạc nền · ${tr.title}`;
  const nameEl = $('bgmTrackName');
  if (nameEl) nameEl.textContent = tr.title;
  const artistEl = $('bgmTrackArtist');
  if (artistEl) artistEl.textContent = `${tr.artist} · Naruto OST`;
  const artEl = $('bgmArt');
  if (artEl) artEl.src = tr.art;
  const linkEl = $('bgmAppleLink');
  if (linkEl) linkEl.href = tr.url;

  const seek = $('bgmSeek');
  if (seek) {
    seek.value = '0';
    seek.style.setProperty('--pct', '0%');
  }
  const cur = $('bgmCurTime');
  if (cur) cur.textContent = '0:00';

  if (audio && audio.src !== tr.src) {
    audio.src = tr.src;
    audio.load();
  }
  renderBgmPlaylist();
  updateBgmUi();

  if (autoPlay && audio) {
    audio.play().catch(() => {});
  }
}

function updateBgmUi() {
  const audio = $('bgmAudio');
  const effectiveVol = bgmState.muted ? 0 : bgmState.vol;
  if (audio) {
    // Perceptual curve so 20% feels soft and gentle instead of blasting
    audio.volume = effectiveVol <= 0 ? 0 : Math.pow(effectiveVol / 100, 1.55);
    audio.muted = bgmState.muted || bgmState.vol === 0;
    audio.loop = bgmState.loop;
  }
  const slider = $('bgmVolSlider');
  if (slider) {
    slider.value = String(effectiveVol);
    slider.style.setProperty('--pct', `${effectiveVol}%`);
  }
  const pct = $('bgmVolPct');
  if (pct) pct.textContent = `${effectiveVol}%`;
  const muteBtn = $('bgmMuteBtn');
  if (muteBtn) {
    muteBtn.textContent = effectiveVol === 0 ? 'Tắt' : 'Loa';
  }
  const loopBtn = $('bgmLoopBtn');
  if (loopBtn) loopBtn.classList.toggle('is-on', bgmState.loop);
  const playBtn = $('bgmPlayBtn');
  if (playBtn && audio) playBtn.textContent = audio.paused ? 'Phát' : 'Dừng';
}

function initBgmPlayer() {
  const audio = $('bgmAudio');
  if (!audio) return;
  loadBgmTrack(bgmState.trackIdx, false);

  audio.addEventListener('loadedmetadata', () => {
    const dur = $('bgmDurTime');
    if (dur) dur.textContent = fmtTime(audio.duration);
  });
  audio.addEventListener('timeupdate', () => {
    const cur = $('bgmCurTime');
    const seek = $('bgmSeek');
    if (cur) cur.textContent = fmtTime(audio.currentTime);
    if (seek && audio.duration) {
      const p = (audio.currentTime / audio.duration) * 100;
      seek.value = String(p);
      seek.style.setProperty('--pct', `${p}%`);
    }
  });
  audio.addEventListener('play', updateBgmUi);
  audio.addEventListener('pause', updateBgmUi);
  audio.addEventListener('ended', () => {
    if (!bgmState.loop) {
      loadBgmTrack(bgmState.trackIdx + 1, true);
    } else {
      updateBgmUi();
    }
  });
}
initBgmPlayer();

function applyBgVideo() {
  const inGame = state.mode === 'game';
  document.documentElement.setAttribute('data-in-game', inGame ? '1' : '0');
  const showVideo = state.bgVideo && !inGame;
  document.documentElement.setAttribute('data-bg-video', showVideo ? 'on' : 'off');
  const vid = $('bgVideo');
  if (!vid) return;
  if (showVideo) {
    vid.muted = true;
    const p = vid.play?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } else {
    vid.pause?.();
  }
}
applyBgVideo();

document.addEventListener(
  'pointerdown',
  () => {
    const vid = $('bgVideo');
    if (state.bgVideo && vid && vid.paused) {
      vid.play?.().catch(() => {});
    }
  },
  { once: true }
);

function sfxIcon() {
  if (SFX.muted || SFX.volume === 0) return 'Tắt';
  return 'SFX';
}

function topBarHtml(showLeave = false) {
  const curVol = SFX.muted ? 0 : SFX.volume;
  return `
    <header class="topbar">
      <div class="brand" onclick="${showLeave ? 'appActions.leaveGame()' : 'appActions.goMenu()'}">
        <span class="hitai-plate">
          <span class="hitai-rivet"></span>
          ${KONOHA_CREST_SVG}
          <span>Nhẫn Quyển</span>
          <span class="hitai-rivet"></span>
        </span>
      </div>
      <div class="top-actions">
        ${showLeave ? '<button class="btn-sm" onclick="appActions.leaveGame()">Thoát</button>' : ''}
        <button class="btn-sm" onclick="appActions.openModal(\'reactions\')" title="Tra cứu nhanh phản ứng nguyên tố (Phím R)">Phản ứng</button>
        <button class="btn-sm" onclick="appActions.openModal(\'codex\')">Nhẫn thuật</button>
        <button class="btn-sm" onclick="appActions.openModal(\'rules\')">Luật</button>
        <div class="vol-ctrl" title="Điều chỉnh âm lượng hiệu ứng game (SFX)">
          <button type="button" id="sfxMuteBtn" class="vol-mute" onclick="appActions.toggleSound()" title="${SFX.muted ? 'Bật âm hiệu ứng' : 'Tắt tiếng hiệu ứng'}">${sfxIcon()}</button>
          <input id="sfxVolSlider" class="vol-slider" type="range" min="0" max="100" value="${curVol}"
                 style="--pct:${curVol}%"
                 aria-label="Âm lượng hiệu ứng"
                 oninput="appActions.setSoundVolume(this.value)"
                 onchange="appActions.previewSoundVolume()">
          <span id="sfxVolPct" class="vol-pct">${curVol}%</span>
        </div>
        <button class="btn-sm ${state.bgmOpen ? 'go' : ''}" onclick="appActions.toggleBgmDock()" title="Mở / Thu gọn trình phát nhạc nền (nhạc vẫn phát khi thu gọn)">Nhạc</button>
        ${showLeave ? '' : `<button class="btn-sm" onclick="appActions.toggleBgVideo()" title="Bật/tắt video nền Làng Lá">${state.bgVideo ? 'Nền động' : 'Nền tĩnh'}</button>`}
        <button class="btn-sm" id="fsBtn" onclick="appActions.toggleFullscreen()" title="Bật / Tắt toàn màn hình">${document.fullscreenElement ? 'Thu nhỏ' : 'Toàn màn hình'}</button>
        <button class="btn-sm" onclick="appActions.toggleTheme()">${state.dark ? 'Tối' : 'Sáng'}</button>
      </div>
    </header>`;
}

function askLocalAuto(playerIdx, card, info) {
  return new Promise((resolve) => {
    const p = state.G?.ps[playerIdx];
    state.autoPrompt = {
      card,
      info,
      playerName: p ? p.name : '',
      resolve: (allow) => {
        state.autoPrompt = null;
        render();
        resolve(allow);
      },
    };
    render();
  });
}

let fxRunId = 0;
let fxTimers = [];

function cancelActiveFx(clearCanvas = false) {
  fxRunId++;
  fxTimers.forEach((t) => clearTimeout(t));
  fxTimers = [];
  state.cast = null;
  state.fl = [];
  state.busy = false;
  if (clearCanvas) VFX.clearAll();
}

function playFxEvents(events, onDone) {
  const list = events || [];
  const cs = list.find((e) => e.k === 'cast') || null;
  const autoCast = list.find((e) => e.k === 'auto_cast') || null;
  const fl = list.filter((e) => !e.k);

  cancelActiveFx(false);

  if (!cs && !autoCast && !fl.length) {
    render();
    if (onDone) onDone();
    return;
  }

  const runId = fxRunId;
  const profile = cs ? getCardFxProfile(cs) : null;
  state.busy = true;
  state.cast = cs;
  state.fl = [];

  if (cs) {
    SFX.play(profile?.sfxCast || (cs.r === 'S' ? 'srank' : cs.el || 'cast'));
  }
  render();
  const tbCast = document.querySelector('.tb');
  if (cs && tbCast) {
    const targetIndices = [...new Set(fl.map((e) => e.t).filter((t) => t != null && t >= 0))];
    CombatAnim.animateCastBanner(tbCast, cs);
    CombatAnim.animateSeatAttack(tbCast, cs.srcIdx, targetIndices);
    VFX.triggerCast(tbCast, cs, fl);
  }

  fxTimers.push(
    setTimeout(() => {
      if (runId !== fxRunId) return;
      state.cast = autoCast;
      state.fl = fl;
      const customSfx = [...new Set(fl.map((e) => e.sfx).filter(Boolean))];
      customSfx.slice(0, 2).forEach((name) => SFX.play(name));
      if (autoCast && !customSfx.length) {
        const autoProfile = getCardFxProfile(autoCast);
        SFX.play(autoProfile?.sfxCast || 'seal');
      }
      const hasDirectHit = fl.some((e) => e.c === 'hp' && !e.fx);
      if (fl.some((e) => e.c === 'ko')) SFX.play('ko');
      else if (hasDirectHit && (cs || !customSfx.length)) {
        SFX.play(profile?.sfxImpact || 'hit_deep');
      } else if (!customSfx.length && fl.some((e) => e.c === 'dg')) SFX.play('dodge');
      else if (!customSfx.length && fl.some((e) => e.c === 'ar')) SFX.play('armor');
      else if (!customSfx.length && fl.some((e) => e.c === 'pt')) SFX.play('pet');
      if (fl.some((e) => e.c === 'rx')) SFX.play('reaction');
      render();
      const tbHit = document.querySelector('.tb');
      if (tbHit) {
        if (autoCast) CombatAnim.animateCastBanner(tbHit, autoCast);
        VFX.triggerImpact(tbHit, cs, fl);
        CombatAnim.animateImpactGroup(tbHit, cs, fl);
      }
      if (autoCast) {
        fxTimers.push(
          setTimeout(() => {
            if (runId === fxRunId && state.cast === autoCast) {
              state.cast = null;
              render();
            }
          }, 950)
        );
      }
    }, cs ? 1250 : 0)
  );

  fxTimers.push(
    setTimeout(() => {
      if (runId !== fxRunId) return;
      state.cast = null;
      state.fl = [];
      state.busy = false;
      render();
      if (onDone) {
        fxTimers.push(
          setTimeout(() => {
            if (runId === fxRunId) onDone();
          }, 300)
        );
      }
    }, cs ? 2650 : 1350)
  );
}

function runOfflineBotStep() {
  const G = state.G;
  if (!G || G.online || G.over) return;
  const p = G.ps[G.cur];
  if (!p || !p.bot) return;

  setTimeout(async () => {
    if (!state.G || state.G.over || state.G !== G) return;
    const act = pickBotAction(G);
    if (act.type === 'end') {
      const endRes = await endTurn(G);
      SFX.play('draw');
      if (endRes?.events?.length) {
        playFxEvents(endRes.events, () => {
          if (state.G === G && !G.over && G.ps[G.cur]?.bot) runOfflineBotStep();
        });
      } else {
        render();
        runOfflineBotStep();
      }
      return;
    }
    const res = await useCard(G, act.index, act.target, act.hitList);
    if (res.ok) {
      playFxEvents(res.events, () => {
        if (state.G === G && !G.over && G.ps[G.cur]?.bot) {
          runOfflineBotStep();
        }
      });
    } else {
      const endRes = await endTurn(G);
      if (endRes?.events?.length) {
        playFxEvents(endRes.events, () => {
          if (state.G === G && !G.over && G.ps[G.cur]?.bot) runOfflineBotStep();
        });
      } else {
        render();
        runOfflineBotStep();
      }
    }
  }, 1500);
}

function connectSocket() {
  if (state.socket) return state.socket;
  if (typeof window.io !== 'function') {
    state.msg = 'Không kết nối được Socket.IO server.';
    render();
    return null;
  }
  const s = window.io();
  state.socket = s;

  s.on('room:lobby', (lobby) => {
    state.lobby = lobby;
    state.mode = 'lobby';
    state.msg = '';
    render();
  });

  s.on('game:state', ({ state: srvState, fx, you, isHost }) => {
    const prevCur = state.G ? state.G.cur : -1;
    state.you = you;
    state.isOnlineHost = !!isHost;
    state.G = srvState;
    state.G.sel = null;
    state.G.hl = null;
    state.mode = 'game';
    state.waitOnline = false;

    if (srvState.over) {
      SFX.play('victory');
    } else if (srvState.cur !== prevCur) {
      SFX.play('turn');
    }

    if (fx && fx.length) {
      playFxEvents(fx);
    } else {
      render();
    }
  });

  s.on('game:error', (err) => {
    state.waitOnline = false;
    state.msg = err || 'Hành động không hợp lệ';
    render();
  });

  s.on('game:askAuto', ({ card, info }) => {
    state.autoPrompt = {
      card,
      info,
      playerName: '',
      resolve: (allow) => {
        state.autoPrompt = null;
        s.emit('game:autoReply', { allow });
        render();
      },
    };
    render();
  });

  s.on('disconnect', () => {
    if (state.mode === 'lobby' || (state.mode === 'game' && state.G?.online)) {
      state.msg = 'Mất kết nối tới máy chủ.';
      render();
    }
  });

  return s;
}

function renderModal() {
  if (state.autoPrompt) return renderAutoPromptModal(state.autoPrompt);
  let out = '';
  if (state.modal === 'rules') out += renderRulesModal(state.rulebookText);
  else if (state.modal === 'codex') out += renderCodexModal(state.codexRank, state.codexSearch);
  else if (state.modal === 'reactions') out += renderQuickReactionsModal();
  else if (state.modal === 'dungeon') {
    out += `
      <div class="modal" onclick="if(event.target===this)appActions.closeModal()">
        <div class="panel" style="max-width:420px;width:92%;text-align:center">
          <span class="hanko-seal" aria-hidden="true">忍</span>
          <h2 style="margin-bottom:10px">Phụ Bản</h2>
          <p class="hint" style="font-size:14.5px;margin-bottom:18px">Chế độ Phụ Bản đang được phát triển!</p>
          <button class="go btn-lg" onclick="appActions.closeModal()">Đóng</button>
        </div>
      </div>`;
  }

  if (state.inspectCardId != null) {
    const listIds = state.inspectFromCodex
      ? getFilteredCodexCards(state.codexRank, state.codexSearch).map((c) => c.id)
      : null;
    out += renderCardInspectModal(state.inspectCardId, {
      flipped: state.inspectFlipped,
      listIds,
    });
  }
  return out;
}

function renderMenu() {
  return `
    ${topBarHtml(false)}
    <main class="hero">
      <div class="hero-card">
        <span class="hanko-seal" aria-hidden="true">忍</span>
        <h1>Nhẫn Quyển</h1>
        <div class="hero-btns">
          <button class="go btn-lg btn-online" onclick="appActions.openOnlineMenu()">Online</button>
          <button class="go btn-lg btn-dungeon" onclick="appActions.openDungeon()">Phụ Bản</button>
          <button class="go btn-lg" onclick="appActions.openOfflineSetup()">Offline</button>
          <button class="btn-lg btn-sandbox" onclick="appActions.startSandbox()">Testing</button>
        </div>
        <div class="hero-links">
          <button onclick="appActions.openModal('codex')">Xem ${CARDS.length} Thẻ Bài</button>
          <button onclick="appActions.openModal('rules')">Sổ Tay Luật Chơi</button>
        </div>
      </div>
    </main>`;
}

function renderOfflineSetup() {
  const n = state.offlineCount;
  return `
    ${topBarHtml(false)}
    <main class="panel-wrap">
      <div class="panel">
        <span class="hanko-seal" aria-hidden="true">忍</span>
        <h2>Thiết lập trận Offline</h2>
        <div class="row">
          <label>Số người chơi:</label>
          <select onchange="appActions.setOfflineCount(+this.value)">
            ${[2, 3, 4, 5, 6].map((k) => `<option value="${k}" ${k === n ? 'selected' : ''}>${k} người</option>`).join('')}
          </select>
        </div>
        <div class="player-rows">
          ${Array.from(
            { length: n },
            (_, i) => `
            <div class="row">
              <input id="nm${i}" value="Người chơi ${i + 1}" maxlength="16">
              <select id="ty${i}">
                <option value="0" ${i === 0 ? 'selected' : ''}>Người</option>
                <option value="1" ${i > 0 ? 'selected' : ''}>Bot</option>
              </select>
            </div>`
          ).join('')}
        </div>
        ${
          n >= 4 && n % 2 === 0
            ? '<p class="hint">Số người chẵn: tự động chia 2 phe (Phe Đỏ / Phe Xanh).</p>'
            : ''
        }
        <div class="row actions-row">
          <button class="go" onclick="appActions.startOffline()">Bắt đầu trận</button>
          <button onclick="appActions.goMenu()">Quay lại</button>
        </div>
      </div>
    </main>`;
}

function renderOnlineMenu() {
  const urlCode = new URLSearchParams(window.location.search).get('room') || '';
  return `
    ${topBarHtml(false)}
    <main class="panel-wrap">
      <div class="panel">
        <span class="hanko-seal" aria-hidden="true">忍</span>
        <h2>Chơi Online (Real-time)</h2>
        <div class="row">
          <label>Tên Ninja:</label>
          <input id="nickInput" value="${esc(state.nick)}" maxlength="16" placeholder="Nhập tên của bạn">
        </div>
        <div class="divider"></div>
        <div class="row">
          <button class="go" onclick="appActions.createRoom()">Tạo phòng mới</button>
        </div>
        <div class="row">
          <input id="codeInput" value="${esc(urlCode)}" placeholder="Mã phòng (4 ký tự)" maxlength="4" style="text-transform:uppercase;width:170px">
          <button onclick="appActions.joinRoom()">Vào phòng</button>
        </div>
        ${state.msg ? `<p class="err">${esc(state.msg)}</p>` : ''}
        <div class="row actions-row">
          <button onclick="appActions.goMenu()">Quay lại</button>
        </div>
      </div>
    </main>`;
}

function renderLobby() {
  const L = state.lobby;
  const myId = state.you || state.socket?.id;
  const isHost = L.hostId === myId;
  const bots = Array.isArray(L.bots) ? L.bots : [];
  const total = L.players.length + bots.length;
  const shareUrl = `${window.location.origin}/?room=${L.code}`;

  const renderTeamCol = (teamIdx, label, cls) => {
    const teamHumans = L.players.filter((p) => (p.team ?? 0) === teamIdx);
    const teamBots = bots.filter((b) => (b.team ?? 0) === teamIdx);
    const members = [
      ...teamHumans.map((p) => ({ kind: 'human', ...p })),
      ...teamBots.map((b) => ({ kind: 'bot', ...b })),
    ];
    const me = L.players.find((p) => p.id === myId);
    const canJoinTeam = me && (me.team ?? 0) !== teamIdx && members.length < 3;
    const canAddBot = isHost && total < 6 && members.length < 3;

    const slotsHtml = Array.from({ length: 3 }, (_, slotIdx) => {
      const m = members[slotIdx];
      if (m) {
        if (m.kind === 'human') {
          return `
            <div class="lol-slot is-filled">
              <span class="lol-name">${esc(m.name)}${m.id === myId ? ' (Bạn)' : ''}</span>
              <span class="lol-role">${m.id === L.hostId ? 'Chủ phòng' : 'Người chơi'}</span>
            </div>`;
        }
        return `
          <div class="lol-slot is-bot">
            <span class="lol-name">${esc(m.name)} (Bot)</span>
            ${
              isHost
                ? `<button type="button" class="btn-sm" onclick="appActions.removeBot('${esc(m.id)}')">Xóa</button>`
                : '<span class="lol-role">Máy</span>'
            }
          </div>`;
      }
      return `
        <div class="lol-slot is-empty">
          <span class="lol-empty-txt">Trống</span>
          <div class="lol-slot-acts">
            ${
              slotIdx === members.length && canJoinTeam
                ? `<button type="button" class="btn-sm" onclick="appActions.switchTeam(${teamIdx})">Gia nhập</button>`
                : ''
            }
            ${
              slotIdx === members.length && canAddBot
                ? `<button type="button" class="btn-sm" onclick="appActions.addBot(${teamIdx})">Thêm máy</button>`
                : ''
            }
          </div>
        </div>`;
    }).join('');

    return `
      <div class="lol-team ${cls}">
        <div class="lol-team-head">
          <span>${label}</span>
          <small>${members.length}/3</small>
        </div>
        <div class="lol-slots">${slotsHtml}</div>
      </div>`;
  };

  const t0Count =
    L.players.filter((p) => (p.team ?? 0) === 0).length + bots.filter((b) => (b.team ?? 0) === 0).length;
  const t1Count =
    L.players.filter((p) => (p.team ?? 0) === 1).length + bots.filter((b) => (b.team ?? 0) === 1).length;
  const canStart = total >= 2 && total <= 6 && t0Count >= 1 && t1Count >= 1;

  return `
    ${topBarHtml(false)}
    <main class="panel-wrap">
      <div class="panel lol-lobby">
        <span class="hanko-seal" aria-hidden="true">忍</span>
        <div class="lobby-head">
          <h2>Phòng <span class="room-code">${L.code}</span></h2>
          <button class="btn-sm" onclick="appActions.copyInvite('${shareUrl}')">Copy link mời</button>
        </div>
        <div class="lol-teams">
          ${renderTeamCol(0, 'Đội 1 · Phe Đỏ', 'is-red')}
          ${renderTeamCol(1, 'Đội 2 · Phe Xanh', 'is-blue')}
        </div>
        ${
          isHost
            ? `<div class="row actions-row">
                <button class="go" ${canStart ? '' : 'disabled'} onclick="appActions.startOnline()" title="${canStart ? 'Bắt đầu trận đấu' : 'Mỗi đội cần ít nhất 1 thành viên'}">Bắt đầu</button>
                <button onclick="appActions.leaveLobby()">Rời phòng</button>
              </div>`
            : `<p class="hint">Đang chờ chủ phòng bắt đầu...</p>
               <div class="row actions-row"><button onclick="appActions.leaveLobby()">Rời phòng</button></div>`
        }
      </div>
    </main>`;
}

function renderSandboxBar(G) {
  if (!G.sandbox) return '';
  const qRaw = state.sandboxSearch.trim().toLowerCase();
  const qNorm = normalizeSearchText(state.sandboxSearch);
  const matches = CARDS.filter((c) => {
    if (!qNorm) return true;
    const hay = normalizeSearchText(`${c.jp || ''} ${c.n || ''} ${c.s || ''} ${c.el || ''}`);
    const kjHit = qRaw && (c.kj || '').toLowerCase().includes(qRaw);
    return hay.includes(qNorm) || kjHit;
  }).slice(0, 12);
  return `
    <div class="sandbox-bar">
      <div class="sandbox-row">
        <span class="sandbox-badge">PHÒNG TẬP SKILL</span>
        <input id="sbSearch" placeholder="Tìm tên Nhật / Việt / Kanji (vd: amaterasu, gokakyu, hỏa cầu...)" value="${esc(state.sandboxSearch)}"
               oninput="appActions.sandboxFilter(this.value)">
        <select onchange="appActions.sandboxTarget(this.value)">
          <option value="0" ${state.sandboxGiveTo === 0 ? 'selected' : ''}>Thêm cho: Bạn</option>
          <option value="1" ${state.sandboxGiveTo === 1 ? 'selected' : ''}>Thêm cho: Hình nộm 1</option>
        </select>
        <button class="btn-sm" onclick="appActions.sandboxDummyAttack()">Hình nộm đánh thử</button>
        <button class="btn-sm" onclick="appActions.sandboxReset()">Reset bàn</button>
        <button class="btn-sm" onclick="appActions.sandboxClearHand()">Xóa tay</button>
      </div>
      <div class="sandbox-picks">
        ${matches
          .map(
            (c) =>
              `<button class="sb-pill rk-b-${c.r}" onclick="appActions.sandboxAdd(${c.id})" title="${esc(`${c.kj ? c.kj + ' · ' : ''}${c.n} (${c.s})`)}"><b>[${c.r}]</b> ${esc(getCardTitle(c))}</button>`
          )
          .join('')}
      </div>
    </div>`;
}

function renderGame() {
  const G = state.G;
  if (G.over) {
    const canRematch = !G.online || state.isOnlineHost;
    return `
      ${topBarHtml(true)}
      ${renderVictoryOverlay(G, { canRematch, isOnline: !!G.online })}`;
  }

  const cur = G.ps[G.cur];
  const humCount = G.ps.filter((p) => !p.bot).length;
  const on = G.online;

  let viewIdx = on
    ? Math.max(0, G.ps.findIndex((p) => p.uid === state.you))
    : humCount < 2
      ? Math.max(0, G.ps.findIndex((p) => !p.bot))
      : G.cur;
  if (!on && humCount < 2 && G.ps[viewIdx].bot) viewIdx = G.cur;

  const V = G.ps[viewIdx];
  const isMyTurn = viewIdx === G.cur && !cur.bot;
  const showSecret = on ? true : isMyTurn ? humCount < 2 || G.ready : humCount < 2 && !V.bot;
  const canAct = isMyTurn && showSecret && !state.busy && !state.waitOnline;
  const selCard = G.sel != null ? cur.hand[G.sel] : null;

  const others = G.ps.map((_, i) => i).filter((i) => i !== viewIdx);
  const rotated = [...others.filter((i) => i > viewIdx), ...others.filter((i) => i < viewIdx)];
  const allies = G.teams ? rotated.filter((i) => G.ps[i].team === V.team) : [];
  const enemies = G.teams ? rotated.filter((i) => G.ps[i].team !== V.team) : rotated;
  const oppHtml = G.teams && allies.length && enemies.length
    ? `<div class="opp-side is-allies">${allies.map((i) => renderSeat(G, G.ps[i], i, cur, showSecret, false, state.fl)).join('')}</div>
       <div class="opp-side is-enemies">${enemies.map((i) => renderSeat(G, G.ps[i], i, cur, showSecret, false, state.fl)).join('')}</div>`
    : (G.teams ? [...allies, ...enemies] : rotated)
        .map((i) => renderSeat(G, G.ps[i], i, cur, showSecret, false, state.fl))
        .join('');

  let banner = cur.bot ? `${cur.name} đang suy nghĩ…` : on && isMyTurn ? 'Đến lượt bạn!' : `Lượt của ${cur.name}`;
  let msg = state.msg || '';
  if (selCard) {
    const selLabel = formatCardLogName(selCard);
    msg = selCard.h
      ? `Đòn ${(G.hl || []).length + 1}/${selCard.h.length} của ${selLabel}: chọn mục tiêu`
      : `Chọn mục tiêu cho ${selLabel}`;
  }

  const ca = state.cast;
  const castCol = ca ? ECOL[ca.el] || RCOL[ca.r] : '';

  const actionsHtml = canAct
    ? `<div class="acts">
         <button class="go" onclick="appActions.endTurn()">Kết thúc lượt</button>
         ${selCard ? '<button onclick="appActions.cancelSelect()">Hủy chọn</button>' : ''}
       </div>`
    : '';

  const handHtml = showSecret
    ? `<div class="hand">
         ${V.hand
           .map((c, i) =>
             renderCard(c, i, {
               selected: G.sel === i,
               dim: !canAct,
               interactive: true,
             })
           )
           .join('')}
       </div>`
    : '';

  const hotseatOverlay =
    !on && !cur.bot && !showSecret
      ? `<div class="ov-pass">
           <div class="pass-box">
             <h2>Lượt của ${esc(cur.name)}</h2>
             <p>Đưa màn hình cho <b>${esc(cur.name)}</b> rồi bấm Sẵn sàng để xem bài.</p>
             <button class="go btn-lg" onclick="appActions.readyHotseat()">Sẵn sàng</button>
           </div>
         </div>`
      : '';

  return `
    ${topBarHtml(true)}
    ${renderSandboxBar(G)}
    <div class="tb ${ca && ca.r === 'S' ? 'shake' : ''}">
      ${ARENA_SEAL_SVG}
      <div class="opp">
        ${oppHtml}
      </div>
      ${ca ? renderCastBanner(ca) : ''}
      <div class="mid">
        <div class="ban">${esc(banner)}</div>
        <div class="msg">${esc(msg)}</div>
      </div>
      <div class="mine">
        ${renderSeat(G, V, viewIdx, cur, showSecret, true, state.fl)}
        <div class="hw">
          ${actionsHtml}
          ${handHtml}
        </div>
      </div>
    </div>
    ${hotseatOverlay}`;
}

function render() {
  const app = $('app');
  const prevHand = document.querySelector('.hand');
  const scrollLeft = prevHand ? prevHand.scrollLeft : 0;
  const prevModal = document.querySelector('.modal-card');
  const modalScrollTop = prevModal ? prevModal.scrollTop : 0;

  let html = '';
  if (state.mode === 'menu') html = renderMenu();
  else if (state.mode === 'offline_setup') html = renderOfflineSetup();
  else if (state.mode === 'online_menu') html = renderOnlineMenu();
  else if (state.mode === 'lobby') html = renderLobby();
  else if (state.mode === 'game') html = renderGame();

  html += renderModal();
  app.innerHTML = html;

  const newHand = document.querySelector('.hand');
  if (newHand) newHand.scrollLeft = scrollLeft;
  const newModal = document.querySelector('.modal-card');
  if (newModal) newModal.scrollTop = modalScrollTop;
  const lg = $('lg');
  if (lg) lg.scrollTop = lg.scrollHeight;
  applyBgVideo();
  if (state.mode === 'game' && state.G && !state.G.over) {
    VFX.preloadCore();
    const tb = document.querySelector('.tb');
    if (tb) {
      VFX.attach(tb);
      if (!state.cast) {
        CombatAnim.syncHpLagBars(tb, state.G.ps, EDO_HP);
      }
    }
  }
}

window.appActions = {
  goMenu() {
    state.mode = 'menu';
    state.msg = '';
    render();
  },
  toggleTheme() {
    state.dark = !state.dark;
    localStorage.setItem('son_theme', state.dark ? 'dark' : 'light');
    applyTheme();
    render();
  },
  toggleFullscreen() {
    const doc = document;
    const el = doc.documentElement;
    if (!doc.fullscreenElement && !doc.webkitFullscreenElement) {
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) Promise.resolve(req.call(el)).catch(() => {});
    } else {
      const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
      if (exit) Promise.resolve(exit.call(doc)).catch(() => {});
    }
  },
  toggleBgVideo() {
    state.bgVideo = !state.bgVideo;
    localStorage.setItem('son_bg_video', state.bgVideo ? '1' : '0');
    applyBgVideo();
    render();
  },
  toggleBgmDock() {
    state.bgmOpen = !state.bgmOpen;
    localStorage.setItem('son_bgm_open', state.bgmOpen ? '1' : '0');
    applyBgmDock();
    render();
  },
  bgmTogglePlay() {
    const audio = $('bgmAudio');
    if (!audio) return;
    if (audio.paused) {
      updateBgmUi();
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
    updateBgmUi();
  },
  bgmSelectTrack(idx) {
    loadBgmTrack(idx, true);
  },
  bgmStepTrack(dir) {
    const audio = $('bgmAudio');
    const wasPlaying = audio ? !audio.paused : false;
    loadBgmTrack(bgmState.trackIdx + dir, wasPlaying || true);
  },
  bgmSetVolume(val) {
    const v = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
    bgmState.vol = v;
    bgmState.muted = v === 0;
    localStorage.setItem('son_bgm_vol', String(v));
    localStorage.setItem('son_bgm_muted', bgmState.muted ? '1' : '0');
    updateBgmUi();
  },
  bgmToggleMute() {
    bgmState.muted = !bgmState.muted;
    if (!bgmState.muted && bgmState.vol === 0) {
      bgmState.vol = 20;
      localStorage.setItem('son_bgm_vol', '20');
    }
    localStorage.setItem('son_bgm_muted', bgmState.muted ? '1' : '0');
    updateBgmUi();
  },
  bgmToggleLoop() {
    bgmState.loop = !bgmState.loop;
    localStorage.setItem('son_bgm_loop', bgmState.loop ? '1' : '0');
    updateBgmUi();
  },
  bgmSeek(pct) {
    const audio = $('bgmAudio');
    const seek = $('bgmSeek');
    if (seek) seek.style.setProperty('--pct', `${Number(pct) || 0}%`);
    if (audio && audio.duration) {
      audio.currentTime = (Number(pct) / 100) * audio.duration;
    }
  },
  toggleSound() {
    SFX.toggle();
    render();
  },
  setSoundVolume(val) {
    const v = SFX.setVolume(val);
    const slider = $('sfxVolSlider');
    const pct = $('sfxVolPct');
    const btn = $('sfxMuteBtn');
    if (slider) slider.style.setProperty('--pct', `${v}%`);
    if (pct) pct.textContent = `${v}%`;
    if (btn) btn.textContent = sfxIcon();
  },
  previewSoundVolume() {
    if (!SFX.muted && SFX.volume > 0) SFX.play('select');
  },
  openModal(name) {
    state.modal = name;
    if (name === 'rules' && !state.rulebookText) {
      fetch('/rulebook')
        .then((r) => r.text())
        .then((txt) => {
          state.rulebookText = txt;
          if (state.modal === 'rules') render();
        })
        .catch(() => {});
    }
    render();
  },
  closeModal() {
    state.modal = null;
    state.inspectCardId = null;
    state.inspectFlipped = false;
    state.inspectFromCodex = false;
    render();
  },
  inspectCard(cardId, fromCodex = false) {
    state.inspectCardId = cardId;
    state.inspectFlipped = false;
    state.inspectFromCodex = !!fromCodex;
    SFX.play('select');
    render();
    requestAnimationFrame(() => triggerShowcaseWobble());
  },
  closeInspect() {
    state.inspectCardId = null;
    state.inspectFlipped = false;
    state.inspectFromCodex = false;
    render();
  },
  toggleInspectFlip() {
    if (state.inspectCardId == null) return;
    state.inspectFlipped = !state.inspectFlipped;
    SFX.play('draw');
    const cardEl = document.querySelector('.card-inspect-card .cd.cd-holo');
    const btnEl = $('inspectFlipBtn');
    if (cardEl) {
      cardEl.classList.toggle('is-flipped', state.inspectFlipped);
      if (btnEl) {
        btnEl.textContent = `${state.inspectFlipped ? 'Xem mặt trước' : 'Lật mặt sau'} (F)`;
      }
      return;
    }
    render();
  },
  inspectStep(dir) {
    if (state.inspectCardId == null || !state.inspectFromCodex) return;
    const ids = getFilteredCodexCards(state.codexRank, state.codexSearch).map((c) => c.id);
    if (ids.length <= 1) return;
    const idx = ids.indexOf(state.inspectCardId);
    if (idx < 0) return;
    state.inspectCardId = ids[(idx + dir + ids.length) % ids.length];
    state.inspectFlipped = false;
    SFX.play('select');
    render();
    requestAnimationFrame(() => triggerShowcaseWobble());
  },
  triggerInspectShowcase() {
    triggerShowcaseWobble();
  },
  codexFilter(rank, search) {
    state.codexRank = rank;
    state.codexSearch = search;
    render();
    const inp = $('codexSearch');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  },
  toast(text) {
    state.msg = text;
    render();
  },
  openOfflineSetup() {
    state.mode = 'offline_setup';
    render();
  },
  openDungeon() {
    state.modal = 'dungeon';
    render();
  },
  setOfflineCount(n) {
    state.offlineCount = n;
    render();
  },
  replyAuto(allow) {
    state.autoPrompt?.resolve?.(!!allow);
  },
  async startOffline() {
    const n = state.offlineCount;
    const players = Array.from({ length: n }, (_, i) => ({
      name: ($('nm' + i)?.value || `Người chơi ${i + 1}`).trim().slice(0, 16),
      bot: $('ty' + i)?.value === '1',
    }));
    state.lastOfflinePlayers = players;
    cancelActiveFx(true);
    CombatAnim.resetMatch();
    state.G = await createGame(players, { online: false, onAskAuto: askLocalAuto });
    state.G.sel = null;
    state.G.hl = null;
    state.G.ready = false;
    state.mode = 'game';
    state.msg = '';
    SFX.play('turn');
    render();
    runOfflineBotStep();
  },
  async rematch() {
    const G = state.G;
    if (!G) return;
    if (G.online) {
      state.waitOnline = true;
      state.socket?.emit('room:rematch');
      render();
      return;
    }
    if (G.sandbox) {
      return this.startSandbox();
    }
    const players =
      state.lastOfflinePlayers ||
      G.ps.map((p) => ({ name: p.name.replace(/\s*\(Bot\)$/, ''), bot: !!p.bot }));
    state.G = await createGame(players, { online: false, onAskAuto: askLocalAuto });
    state.G.sel = null;
    state.G.hl = null;
    state.G.ready = false;
    state.busy = false;
    state.msg = '';
    SFX.play('turn');
    render();
    runOfflineBotStep();
  },
  async startSandbox() {
    const players = [
      { name: 'Bạn (Test)', bot: false },
      { name: 'Hình nộm 1', bot: false },
      { name: 'Hình nộm 2', bot: false },
    ];
    const G = await createGame(players, { online: false, onAskAuto: askLocalAuto });
    cancelActiveFx(true);
    CombatAnim.resetMatch();
    G.sandbox = true;
    G.sel = null;
    G.hl = null;
    G.ready = true;
    G.log = ['Chế độ Thử Skill: chọn bất kỳ thẻ nào bên trên để thêm vào tay và thử nghiệm!'];
    state.G = G;
    state.mode = 'game';
    state.msg = '';
    state.sandboxSearch = '';
    state.sandboxGiveTo = 0;
    SFX.play('turn');
    render();
  },
  sandboxFilter(val) {
    state.sandboxSearch = val;
    render();
    const inp = $('sbSearch');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  },
  sandboxTarget(val) {
    state.sandboxGiveTo = Number(val) || 0;
  },
  sandboxAdd(cardId) {
    const G = state.G;
    if (!G || !G.sandbox) return;
    const card = CARDS.find((c) => c.id === cardId);
    if (!card) return;
    const targetP = G.ps[state.sandboxGiveTo] || G.ps[0];
    targetP.hand.push({ ...card, age: 0 });
    SFX.play('draw');
    state.msg = `Đã thêm [${card.r}] ${formatCardLogName(card)} cho ${targetP.name}`;
    render();
  },
  sandboxClearHand() {
    const G = state.G;
    if (!G || !G.sandbox) return;
    G.ps[0].hand = [];
    G.sel = null;
    G.hl = null;
    render();
  },
  sandboxReset() {
    const G = state.G;
    if (!G || !G.sandbox) return;
    cancelActiveFx(true);
    CombatAnim.resetMatch();
    G.ps.forEach((p) => {
      p.hp = 4000;
      p.sp = 10;
      p.dodge = 0;
      p.armor = 0;
      p.tempArmors = [];
      p.pets = [];
      p.buffs = [];
      p.marks = [];
      p.bleed = 0;
      p.stun = 0;
      p.immune = 0;
      p.stealth = 0;
      p.koto = null;
      p.gourd = null;
      p.bugMark = null;
      p.regen = [];
      p.edo = 0;
      p.corpse = 0;
      p.weak = 0;
      p.puppetMaster = null;
      p.izm = 0;
      p.dead = 0;
      p.destroyed = 0;
    });
    G.cur = 0;
    G.over = null;
    G.sel = null;
    G.hl = null;
    G.log.push('Đã reset trạng thái bàn thử nghiệm.');
    render();
  },
  async sandboxDummyAttack() {
    const G = state.G;
    if (!G || !G.sandbox || G.over || state.busy) return;
    const dummy = G.ps[1];
    if (dummy.dead) {
      state.msg = 'Hình nộm 1 đang chết, hãy bấm Reset bàn.';
      return render();
    }
    const prevCur = G.cur;
    G.cur = 1;
    dummy.hand.unshift({ ...CARDS.find((c) => c.n === 'rasengan'), age: 0 });
    const res = await useCard(G, 0, 0);
    G.cur = prevCur;
    if (res.ok) {
      playFxEvents(res.events);
    } else {
      render();
    }
  },
  openOnlineMenu() {
    state.mode = 'online_menu';
    state.msg = '';
    render();
  },
  createRoom() {
    const nick = ($('nickInput')?.value || 'Ninja').trim().slice(0, 16) || 'Ninja';
    state.nick = nick;
    localStorage.setItem('son_nick', nick);
    const s = connectSocket();
    if (!s) return;
    s.emit('room:create', { name: nick }, (res) => {
      if (res?.ok) {
        state.you = res.uid;
        render();
      } else {
        state.msg = res?.error || 'Không tạo được phòng';
        render();
      }
    });
  },
  joinRoom() {
    const nick = ($('nickInput')?.value || 'Ninja').trim().slice(0, 16) || 'Ninja';
    const code = ($('codeInput')?.value || '').trim().toUpperCase();
    if (!code) {
      state.msg = 'Vui lòng nhập mã phòng.';
      return render();
    }
    state.nick = nick;
    localStorage.setItem('son_nick', nick);
    const s = connectSocket();
    if (!s) return;
    s.emit('room:join', { code, name: nick }, (res) => {
      if (res?.ok) {
        state.you = res.uid;
        render();
      } else {
        state.msg = res?.error || 'Không vào được phòng';
        render();
      }
    });
  },
  copyInvite(url) {
    navigator.clipboard?.writeText(url).then(() => {
      alert('Đã copy link mời phòng: ' + url);
    });
  },
  switchTeam(team) {
    state.socket?.emit('room:switchTeam', { team });
  },
  addBot(team) {
    state.socket?.emit('room:addBot', { team });
  },
  removeBot(botId) {
    state.socket?.emit('room:removeBot', { botId });
  },
  startOnline() {
    state.socket?.emit('room:start');
  },
  leaveLobby() {
    state.socket?.emit('room:leave');
    state.lobby = null;
    state.mode = 'online_menu';
    render();
  },
  leaveGame() {
    if (state.G?.online) {
      state.socket?.emit('room:leave');
    }
    cancelActiveFx(true);
    state.G = null;
    state.lobby = null;
    state.busy = false;
    state.waitOnline = false;
    state.mode = 'menu';
    render();
  },
  readyHotseat() {
    if (state.G) {
      state.G.ready = true;
      SFX.play('select');
      render();
    }
  },
  pickCard(i) {
    const G = state.G;
    if (!G || G.over || state.busy || state.waitOnline) return;
    const cur = G.ps[G.cur];
    if (cur.bot) return;
    if (G.online && cur.uid !== state.you) return;
    const c = cur.hand[i];
    if (!c) return;

    if (G.sel === i) {
      G.sel = null;
      G.hl = null;
      return render();
    }
    if (c.au) {
      state.msg = 'Thẻ này tự kích hoạt khi bị tấn công hoặc hấp hối.';
      return render();
    }
    if (c.rv && !G.ps.some((q) => q.dead && !q.destroyed)) {
      state.msg = 'Chưa có ai để hồi sinh.';
      return render();
    }
    SFX.play('select');
    if (needTarget(c)) {
      G.sel = i;
      G.hl = [];
      return render();
    }
    this.executeUse(i, -1, null);
  },
  targetPlayer(x) {
    const G = state.G;
    if (!G || G.sel == null || state.busy || state.waitOnline) return;
    const cur = G.ps[G.cur];
    const c = cur.hand[G.sel];
    if (!c || !isValidTarget(G, c, x, G.cur)) return;

    if (c.h) {
      G.hl.push(x);
      SFX.play('select');
      if (G.hl.length < c.h.length) return render();
      this.executeUse(G.sel, x, G.hl);
    } else {
      this.executeUse(G.sel, x, null);
    }
  },
  cancelSelect() {
    if (!state.G) return;
    state.G.sel = null;
    state.G.hl = null;
    render();
  },
  async executeUse(index, target, hitList) {
    const G = state.G;
    G.sel = null;
    G.hl = null;
    state.msg = '';

    if (G.online) {
      state.waitOnline = true;
      state.socket?.emit('game:use', { index, target, hitList });
      render();
    } else {
      const res = await useCard(G, index, target, hitList);
      if (!res.ok) {
        state.msg = res.error;
        return render();
      }
      playFxEvents(res.events, () => {
        if (state.G === G && !G.over && G.ps[G.cur]?.bot) {
          runOfflineBotStep();
        }
      });
    }
  },
  async endTurn() {
    const G = state.G;
    if (!G || G.over || state.busy || state.waitOnline) return;
    const cur = G.ps[G.cur];
    if (cur.bot) return;
    if (G.online && cur.uid !== state.you) return;

    G.sel = null;
    G.hl = null;
    state.msg = '';
    SFX.play('draw');

    if (G.online) {
      state.waitOnline = true;
      state.socket?.emit('game:end');
      render();
    } else {
      const endRes = await endTurn(G);
      let events = endRes?.events || [];
      if (G.sandbox) {
        let guard = 0;
        while (!G.over && G.cur !== 0 && guard < G.ps.length) {
          const r = await endTurn(G, true);
          if (r?.events?.length) events = events.concat(r.events);
          guard++;
        }
      } else {
        G.ready = false;
      }
      if (events.length) {
        playFxEvents(events, () => {
          if (!G.sandbox && state.G === G && !G.over && G.ps[G.cur]?.bot) {
            runOfflineBotStep();
          }
        });
      } else {
        render();
        if (!G.sandbox) runOfflineBotStep();
      }
    }
  },
};

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (state.autoPrompt) return;

  if (e.key === 'Escape') {
    if (state.inspectCardId != null) {
      window.appActions.closeInspect();
    } else if (state.modal) {
      window.appActions.closeModal();
    } else if (state.G?.sel != null) {
      window.appActions.cancelSelect();
    }
    return;
  }

  if (state.inspectCardId != null) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      window.appActions.inspectStep(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      window.appActions.inspectStep(1);
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      window.appActions.toggleInspectFlip();
    }
    return;
  }
});

document.addEventListener(
  'wheel',
  (e) => {
    const h = e.target.closest?.('.hand');
    if (h && h.scrollWidth > h.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      h.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  },
  { passive: false }
);

// Auto-open online menu if ?room=XXXX is in URL
if (new URLSearchParams(window.location.search).get('room')) {
  state.mode = 'online_menu';
}
document.addEventListener('fullscreenchange', () => {
  const btn = $('fsBtn');
  if (btn) btn.textContent = document.fullscreenElement ? 'Thu nhỏ' : 'Toàn màn hình';
});

initCardHolo();
initCursorFire();
SFX.initUiSounds();
render();
