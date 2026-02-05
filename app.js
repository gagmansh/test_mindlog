const STORAGE_KEY = 'rhythm-log-v1';

const defaultState = {
  version: 1,
  settings: {
    intervalMin: 30,
    reminderEnabled: true,
  },
  meters: {
    energy: 60,
    fatigue: 35,
    stress: 40,
  },
  averages: {
    energy: 60,
    fatigue: 35,
    stress: 40,
  },
  lastCheckin: null,
  nextCheckinAt: null,
  reminderActive: false,
  history: [],
};

const qs = (selector) => document.querySelector(selector);
const cloneDefault = () => JSON.parse(JSON.stringify(defaultState));
const state = loadState();

const meterEls = {
  energy: { value: qs('#energyValue'), fill: qs('#energyFill') },
  fatigue: { value: qs('#fatigueValue'), fill: qs('#fatigueFill') },
  stress: { value: qs('#stressValue'), fill: qs('#stressFill') },
};

const avgEls = {
  energy: qs('#avgEnergy'),
  fatigue: qs('#avgFatigue'),
  stress: qs('#avgStress'),
};

const lastCheckinEl = qs('#lastCheckin');
const historyEl = qs('#history');
const nextCheckinEl = qs('#nextCheckin');
const toastEl = qs('#toast');

const ranges = {
  mood: qs('#mood'),
  stress: qs('#stress'),
  fatigue: qs('#fatigue'),
  energy: qs('#energy'),
};

const rangeValues = {
  mood: qs('#moodValue'),
  stress: qs('#stressInputValue'),
  fatigue: qs('#fatigueInputValue'),
  energy: qs('#energyInputValue'),
};

const noteInput = qs('#note');
const intervalSelect = qs('#intervalSelect');
const reminderToggle = qs('#reminderToggle');
const snoozeButton = qs('#snooze');
const exportButton = qs('#export');
const resetButton = qs('#reset');
const quickLowButton = qs('#quickLow');

Object.entries(ranges).forEach(([key, input]) => {
  input.addEventListener('input', () => {
    rangeValues[key].textContent = input.value;
  });
});

intervalSelect.value = String(state.settings.intervalMin);
reminderToggle.checked = state.settings.reminderEnabled;
syncInputs();

qs('#checkinForm').addEventListener('submit', (event) => {
  event.preventDefault();
  saveCheckin({
    mood: Number(ranges.mood.value),
    stress: Number(ranges.stress.value),
    fatigue: Number(ranges.fatigue.value),
    energy: Number(ranges.energy.value),
    note: noteInput.value.trim(),
  });
});

quickLowButton.addEventListener('click', () => {
  ranges.mood.value = 40;
  ranges.stress.value = 60;
  ranges.fatigue.value = 65;
  ranges.energy.value = 35;
  Object.entries(ranges).forEach(([key, input]) => {
    rangeValues[key].textContent = input.value;
  });
  showToast('바쁠 때 기본값으로 설정했어요.');
});

intervalSelect.addEventListener('change', () => {
  state.settings.intervalMin = Number(intervalSelect.value);
  scheduleNextCheckin();
  persistState();
});

reminderToggle.addEventListener('change', () => {
  state.settings.reminderEnabled = reminderToggle.checked;
  if (!state.settings.reminderEnabled) {
    state.reminderActive = false;
  }
  persistState();
  renderCountdown();
});

snoozeButton.addEventListener('click', () => {
  state.nextCheckinAt = Date.now() + 10 * 60 * 1000;
  state.reminderActive = false;
  persistState();
  renderCountdown();
  showToast('10분 뒤로 미뤘어요.');
});

exportButton.addEventListener('click', () => {
  const payload = JSON.stringify(state.history, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `rhythm-log-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
});

resetButton.addEventListener('click', () => {
  const ok = window.confirm('모든 기록을 초기화할까요? 되돌릴 수 없습니다.');
  if (!ok) return;
  localStorage.removeItem(STORAGE_KEY);
  window.location.reload();
});

function saveCheckin(input) {
  const now = Date.now();
  const targetEnergy = clamp(
    input.energy + (input.mood - 50) * 0.3 - (input.stress - 50) * 0.2 - (input.fatigue - 50) * 0.2,
    0,
    100
  );

  state.meters.energy = smooth(state.meters.energy, targetEnergy, 0.55);
  state.meters.stress = smooth(state.meters.stress, input.stress, 0.6);
  state.meters.fatigue = smooth(state.meters.fatigue, input.fatigue, 0.6);

  state.averages.energy = smooth(state.averages.energy, state.meters.energy, 0.2);
  state.averages.stress = smooth(state.averages.stress, state.meters.stress, 0.2);
  state.averages.fatigue = smooth(state.averages.fatigue, state.meters.fatigue, 0.2);

  state.history.unshift({
    ts: now,
    mood: input.mood,
    stress: input.stress,
    fatigue: input.fatigue,
    energy: input.energy,
    note: input.note,
  });
  state.history = state.history.slice(0, 120);
  state.lastCheckin = now;
  state.reminderActive = false;
  scheduleNextCheckin();
  persistState();
  render();
  noteInput.value = '';
  showToast('체크인을 저장했습니다.');
}

function scheduleNextCheckin() {
  if (!state.settings.reminderEnabled) {
    state.nextCheckinAt = null;
    return;
  }
  state.nextCheckinAt = Date.now() + state.settings.intervalMin * 60 * 1000;
}

function render() {
  Object.entries(state.meters).forEach(([key, value]) => {
    meterEls[key].value.textContent = `${Math.round(value)}%`;
    meterEls[key].fill.style.width = `${Math.round(value)}%`;
  });

  Object.entries(state.averages).forEach(([key, value]) => {
    avgEls[key].textContent = `${Math.round(value)}%`;
  });

  if (state.lastCheckin) {
    lastCheckinEl.textContent = `마지막 체크인: ${formatTime(state.lastCheckin)}`;
  }

  renderHistory();
  renderCountdown();
}

function renderHistory() {
  historyEl.innerHTML = '';
  const items = state.history.slice(0, 7);
  if (items.length === 0) {
    historyEl.innerHTML = '<li>아직 기록이 없습니다.</li>';
    return;
  }

  items.forEach((entry) => {
    const li = document.createElement('li');
    const note = entry.note ? ` · ${entry.note}` : '';
    li.textContent = `${formatTime(entry.ts)} | 기분 ${entry.mood} · 스트레스 ${entry.stress} · 피로 ${entry.fatigue} · 체감 ${entry.energy}${note}`;
    historyEl.appendChild(li);
  });
}

function renderCountdown() {
  if (!state.settings.reminderEnabled) {
    nextCheckinEl.textContent = '알림 꺼짐';
    return;
  }
  if (!state.nextCheckinAt) {
    nextCheckinEl.textContent = '체크인 후 계산됩니다.';
    return;
  }
  const diff = state.nextCheckinAt - Date.now();
  if (diff <= 0) {
    nextCheckinEl.textContent = '지금 체크인하세요';
    triggerReminder();
    return;
  }
  const minutes = Math.floor(diff / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);
  nextCheckinEl.textContent = `${minutes}분 ${seconds.toString().padStart(2, '0')}초`;
}

function triggerReminder() {
  if (state.reminderActive) return;
  state.reminderActive = true;
  persistState();
  showToast('체크인 시간이에요. 지금 상태를 기록해 주세요.');
  if (navigator.vibrate) {
    navigator.vibrate([200, 120, 200]);
  }
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function syncInputs() {
  Object.entries(ranges).forEach(([key, input]) => {
    rangeValues[key].textContent = input.value;
  });
}

function formatTime(ts) {
  const date = new Date(ts);
  return date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

function smooth(current, target, rate) {
  return current + (target - current) * rate;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return cloneDefault();
  try {
    const parsed = JSON.parse(raw);
    if (parsed.version !== defaultState.version) return cloneDefault();
    return {
      ...cloneDefault(),
      ...parsed,
      settings: { ...defaultState.settings, ...parsed.settings },
      meters: { ...defaultState.meters, ...parsed.meters },
      averages: { ...defaultState.averages, ...parsed.averages },
    };
  } catch (error) {
    return cloneDefault();
  }
}

function persistState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

render();
setInterval(renderCountdown, 1000);
