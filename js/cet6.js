import { WORDS, SPRINT_IDS } from './cet6-words.js?v=1';

const $ = id => document.getElementById(id);
const wordById = new Map(WORDS.map(word => [word.id, word]));
const sprintWords = SPRINT_IDS.map(id => wordById.get(id));
const statusLabel = { known: '已掌握', review: '待复习' };
const storageKey = 'fusj.cet6.v1';
const storageWarning = '浏览器暂时无法保存，当前进度会保留到页面关闭。';
const synthesis = window.speechSynthesis;
const canSpeak = Boolean(synthesis && window.SpeechSynthesisUtterance);
const modeButtons = [...document.querySelectorAll('[data-study-mode]')];
let canSave = true;
let progress = new Map();
let mode = 'cards';
let deck = [];
let cardIndex = 0;
let revealed = false;
let quiz = null;
let activeUtterance = null;

function readProgress() {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
  const marks = new Map();
  for (const word of WORDS) {
    const value = saved?.[word.id];
    if (value === 'known' || value === 'review') marks.set(word.id, value);
  }
  return marks;
}

function recordMarks(entries) {
  if (canSave) {
    try { progress = readProgress(); }
    catch { canSave = false; }
  }
  for (const [id, mark] of entries) progress.set(id, mark);
  if (canSave) {
    try { localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(progress))); }
    catch { canSave = false; }
  }
  if (!canSave) $('storage-note').textContent = storageWarning;
  renderCounts();
}

function scopedWords(scope = $('word-scope').value) {
  if (scope === 'sprint') return sprintWords;
  if (scope === 'all') return WORDS;
  if (scope === 'focus') return WORDS.filter(word => word.focus);
  if (scope === 'review') return WORDS.filter(word => progress.get(word.id) === 'review');
  if (scope === 'unseen') return WORDS.filter(word => !progress.has(word.id));
  return WORDS.filter(word => word.group === scope);
}

const scopeLabels = [
  ['sprint', '冲刺重点'],
  ['review', '待复习'],
  ['focus', '两日易错词'],
  ['unseen', '未标记'],
  ['all', '全部词汇'],
  ...[...new Set(WORDS.map(word => word.group))].map(group => [group, group]),
];

function renderCounts() {
  const marks = [...progress.values()];
  $('stat-total').textContent = WORDS.length;
  $('stat-known').textContent = marks.filter(mark => mark === 'known').length;
  $('stat-review').textContent = marks.filter(mark => mark === 'review').length;
  for (const [index, [value, label]] of scopeLabels.entries()) {
    $('word-scope').options[index].textContent = `${label} · ${scopedWords(value).length} 词`;
  }
}

function sayStatus(text = '') {
  $('study-message').textContent = text;
  $('study-message').hidden = !text;
}

function stopAudio() {
  if (!activeUtterance) return;
  activeUtterance = null;
  synthesis.cancel();
}

function speakWord(word) {
  if (!canSpeak || !word) return;
  stopAudio();
  sayStatus();
  const spoken = word.en.replace(/\bsb\./gi, 'somebody').replace(/\bsth\./gi, 'something');
  const utterance = new SpeechSynthesisUtterance(spoken);
  const voices = synthesis.getVoices();
  const voice = voices.find(item => /^en[-_]US$/i.test(item.lang)) || voices.find(item => /^en\b/i.test(item.lang));
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang || 'en-US';
  utterance.rate = .85;
  activeUtterance = utterance;
  utterance.onend = () => { if (activeUtterance === utterance) activeUtterance = null; };
  utterance.onerror = () => {
    if (activeUtterance !== utterance) return;
    activeUtterance = null;
    sayStatus('英文朗读没有启动。可以检查系统英文语音，或先用翻卡模式复习。');
  };
  try { synthesis.speak(utterance); }
  catch { utterance.onerror(); }
}

function shuffle(words) {
  const mixed = [...words];
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return mixed;
}

function renderCard() {
  const word = deck[cardIndex];
  $('card-empty').hidden = Boolean(word);
  $('card-stage').hidden = !word;
  $('card-position').textContent = word ? `第 ${cardIndex + 1} / ${deck.length} 词` : '0 词';
  $('shuffle-cards').disabled = deck.length < 2;
  if (!word) return;

  const direction = $('card-direction').value;
  const front = $('card-front');
  const answer = $('card-meaning');
  const audioPrompt = direction === 'audio' && !revealed;
  front.lang = direction === 'zh' || audioPrompt ? 'zh-CN' : 'en';
  front.textContent = direction === 'zh' ? word.zh : audioPrompt ? '听音，回想释义' : word.en;
  answer.lang = direction === 'zh' ? 'en' : 'zh-CN';
  answer.textContent = direction === 'zh' ? word.en : word.zh;
  $('card-group').textContent = word.group;
  $('card-status').textContent = statusLabel[progress.get(word.id)] || '未标记';
  $('card-example').textContent = word.ex;
  $('card-example-cn').textContent = word.cn;
  const content = $('card-content');
  content.classList.toggle('is-revealed', revealed);
  content.scrollTop = 0;
  $('card-answer').hidden = !revealed;
  $('reveal-card').setAttribute('aria-expanded', String(revealed));
  $('reveal-card').textContent = revealed ? '收起答案' : '显示答案';
  $('listen-card').disabled = !canSpeak || (direction === 'zh' && !revealed);
  $('rate-known').disabled = !revealed;
  $('rate-review').disabled = !revealed;
  $('previous-card').disabled = deck.length < 2;
  $('next-card').disabled = deck.length < 2;
}

function goToCard(index) {
  stopAudio();
  sayStatus();
  cardIndex = index;
  revealed = false;
  renderCard();
}

function updateDeck(preferredId) {
  const available = scopedWords();
  const availableIds = new Set(available.map(word => word.id));
  deck = deck.filter(word => availableIds.has(word.id));
  const existingIds = new Set(deck.map(word => word.id));
  deck.push(...available.filter(word => !existingIds.has(word.id)));
  const nextIndex = deck.findIndex(word => word.id === preferredId);
  goToCard(Math.max(0, nextIndex));
}

function rateCard(mark) {
  if (!revealed || !deck.length) return;
  const word = deck[cardIndex];
  const next = deck[(cardIndex + 1) % deck.length];
  recordMarks([[word.id, mark]]);
  updateDeck(next.id);
  sayStatus(`${word.en} · ${statusLabel[mark]}`);
  $(deck.length ? 'reveal-card' : 'back-to-sprint').focus({ preventScroll: true });
}

function toggleCard() {
  if (!deck.length) return;
  revealed = !revealed;
  renderCard();
}

function handleCardShortcut(event) {
  if (mode !== 'cards' || !deck.length || event.defaultPrevented || event.repeat || event.isComposing) return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;

  const target = event.target;
  if (!(target instanceof Element) || target.closest('input, select, textarea, [contenteditable]')) return;
  if (target !== document.body && !$('study-app').contains(target)) return;
  if (event.key === ' ' && target.closest('a, button')) return;

  if (event.key === ' ' || event.key.toLowerCase() === 'f') {
    event.preventDefault();
    toggleCard();
  } else if (revealed && (event.key === '1' || event.key === '2')) {
    event.preventDefault();
    rateCard(event.key === '1' ? 'review' : 'known');
  }
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

function renderList() {
  const query = $('word-search').value.trim().toLocaleLowerCase();
  const words = scopedWords().filter(word => `${word.en} ${word.zh}`.toLocaleLowerCase().includes(query));
  $('list-count').textContent = words.length ? `${words.length} 个词` : '没有找到词汇，可以换个关键词或范围。';
  $('word-list').replaceChildren(...words.map(word => {
    const item = element('li', 'vocab-list-item');
    const body = element('div');
    const name = element('strong', '', word.en);
    const status = element('small', 'vocab-muted', statusLabel[progress.get(word.id)] || '未标记');
    const audio = element('button', 'vocab-button', '朗读');
    name.lang = 'en';
    audio.type = 'button';
    audio.disabled = !canSpeak;
    audio.setAttribute('aria-label', `朗读 ${word.en}`);
    audio.addEventListener('click', () => speakWord(word));
    body.append(name, element('p', '', word.zh), status);
    item.append(body, audio);
    return item;
  }));
}

function answerKey(text) {
  return text.normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\s]/gu, '').replace(/的$/u, '');
}

function matchesMeaning(word, text) {
  const answer = answerKey(text);
  const senses = word.zh.split(/[；;／/、，]/u);
  return answer !== '' && [word.zh, ...senses, ...word.aliases].some(value => answerKey(value) === answer);
}

function renderQuizControls() {
  const inProgress = quiz && !quiz.graded;
  const scoped = scopedWords();
  $('word-scope').disabled = mode === 'quiz' && Boolean(inProgress);
  $('quiz-size').disabled = Boolean(inProgress);
  $('start-quiz').disabled = Boolean(inProgress) || !scoped.length;
  $('start-quiz').textContent = quiz?.graded ? '再练一组' : '开始自测';
  $('quiz-form').hidden = !quiz;
  $('grade-quiz').hidden = !inProgress;
  $('retry-quiz').hidden = !quiz?.graded || quiz.items.every(item => item.known);
  $('quiz-score').hidden = !quiz?.graded;
  $('quiz-instructions').textContent = quiz
    ? `本组 ${quiz.items.length} 题`
    : scoped.length ? '按所选范围随机出题。' : '这个范围暂时没有词，换个范围再开始。';
}

function startQuiz(words) {
  if (!words.length) return;
  stopAudio();
  sayStatus();
  quiz = {
    graded: false,
    items: words.map((word, index) => {
      const item = element('li', 'vocab-question');
      const label = element('label', '', `${index + 1}. ${word.en}`);
      const input = element('input');
      const result = element('div', 'vocab-result');
      const resultText = element('span');
      const correction = element('button', 'vocab-button');
      label.lang = 'en';
      label.htmlFor = input.id = `quiz-answer-${word.id}`;
      input.type = 'text';
      input.placeholder = '填写中文释义';
      input.autocomplete = 'off';
      input.maxLength = 180;
      result.hidden = true;
      correction.type = 'button';
      result.append(resultText, correction);
      item.append(label, input, result);
      return { word, item, input, result, resultText, correction, known: false };
    }),
  };
  $('quiz-questions').replaceChildren(...quiz.items.map(item => item.item));
  renderQuizControls();
  quiz.items[0].input.focus();
}

function paintResult(item) {
  item.result.hidden = false;
  item.result.dataset.known = String(item.known);
  item.resultText.textContent = `${item.known ? '答对' : '待复习'} · ${item.word.zh}`;
  item.correction.textContent = item.known ? '改为待复习' : '意思相符，改为答对';
  item.correction.setAttribute('aria-label', `${item.word.en}，${item.correction.textContent}`);
}

function renderQuizScore() {
  const count = quiz.items.filter(item => item.known).length;
  const recorded = canSave ? '已保存掌握情况' : '已记入本次进度';
  $('quiz-score').textContent = `答对 ${count} / ${quiz.items.length} · ${recorded}`;
  renderQuizControls();
}

function gradeQuiz(event) {
  event.preventDefault();
  if (!quiz || quiz.graded) return;
  quiz.graded = true;
  for (const item of quiz.items) {
    item.known = matchesMeaning(item.word, item.input.value);
    item.input.readOnly = true;
    item.correction.addEventListener('click', () => {
      item.known = !item.known;
      recordMarks([[item.word.id, item.known ? 'known' : 'review']]);
      paintResult(item);
      renderQuizScore();
    });
    paintResult(item);
  }
  recordMarks(quiz.items.map(item => [item.word.id, item.known ? 'known' : 'review']));
  renderQuizScore();
  $('quiz-score').focus();
}

function setMode(nextMode) {
  mode = nextMode;
  stopAudio();
  sayStatus();
  for (const button of modeButtons) {
    const selected = button.dataset.studyMode === mode;
    button.setAttribute('aria-pressed', String(selected));
    $(`${button.dataset.studyMode}-panel`).hidden = !selected;
  }
  renderQuizControls();
  if (mode === 'cards') updateDeck(deck[cardIndex]?.id);
  if (mode === 'list') renderList();
}

function changeScope() {
  deck = scopedWords();
  goToCard(0);
  renderQuizControls();
  if (mode === 'list') renderList();
}

try { progress = readProgress(); }
catch {
  canSave = false;
  $('storage-note').textContent = storageWarning;
}
for (const [value, label] of scopeLabels) $('word-scope').add(new Option(label, value));
$('audio-direction').disabled = !canSpeak;
for (const button of modeButtons) button.addEventListener('click', () => setMode(button.dataset.studyMode));
$('word-scope').addEventListener('change', changeScope);
$('word-search').addEventListener('input', renderList);
$('card-direction').addEventListener('change', () => goToCard(cardIndex));
$('listen-card').addEventListener('click', () => speakWord(deck[cardIndex]));
$('reveal-card').addEventListener('click', toggleCard);
$('rate-review').addEventListener('click', () => rateCard('review'));
$('rate-known').addEventListener('click', () => rateCard('known'));
$('previous-card').addEventListener('click', () => goToCard((cardIndex + deck.length - 1) % deck.length));
$('next-card').addEventListener('click', () => goToCard((cardIndex + 1) % deck.length));
$('shuffle-cards').addEventListener('click', () => { deck = shuffle(deck); goToCard(0); });
$('back-to-sprint').addEventListener('click', () => {
  $('word-scope').value = 'sprint';
  changeScope();
  $('reveal-card').focus({ preventScroll: true });
});
$('start-quiz').addEventListener('click', () => startQuiz(shuffle(scopedWords()).slice(0, Number($('quiz-size').value))));
$('quiz-form').addEventListener('submit', gradeQuiz);
$('retry-quiz').addEventListener('click', () => startQuiz(quiz.items.filter(item => !item.known).map(item => item.word)));
$('end-quiz').addEventListener('click', () => {
  quiz = null;
  $('quiz-questions').replaceChildren();
  renderQuizControls();
  $($('start-quiz').disabled ? 'word-scope' : 'start-quiz').focus();
});
window.addEventListener('pagehide', stopAudio);
document.addEventListener('keydown', handleCardShortcut);
renderCounts();
changeScope();
$('study-app').hidden = false;
