import { DAYS, TIME_ZONES, validateSemester } from './schedule.js';
import { request, downloadCalendar } from './api.js';

const $ = id => document.getElementById(id);
const semester = $('semester');
const lesson = $('lesson');
const zone = semester.elements.timeZone;
const draftKey = 'schedulo-draft';
let connected = false;
let imageFile;
let imageUrl;
let scanning = false;
let schedule = [];
let editing;
let batch;

function notify(message = '', success = false) {
  $('notice').hidden = !message;
  $('notice').textContent = message;
  $('notice').classList.toggle('success', success);
  if (message) $('notice').scrollIntoView({ block: 'nearest' });
}

function showPage(id) {
  for (const page of ['upload', 'review', 'complete']) $(page).hidden = page !== id;
  $('manual-start').hidden = id !== 'upload';
  notify();
  window.scrollTo(0, 0);
}

function confirmAction(title, message, action) {
  const dialog = $('confirm');
  $('confirm-title').textContent = title;
  dialog.querySelector('p').textContent = message;
  dialog.querySelector('[value=yes]').textContent = action;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => {
    dialog.onclose = () => resolve(dialog.returnValue === 'yes');
  });
}

$('help').onclick = () => $('guide').showModal();
for (const button of document.querySelectorAll('.close')) {
  button.onclick = () => button.closest('dialog').close();
}

// Keep the image local until the user explicitly requests a scan.
function selectImage(file, pasted = false) {
  if (scanning) return;
  notify();
  if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)) {
    notify('Choose a PNG, JPG or WebP image up to 10 MB.');
    return;
  }
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageFile = file;
  imageUrl = file && URL.createObjectURL(file);
  $('empty').hidden = Boolean(file);
  $('selected').hidden = !file;
  $('manual').hidden = !file;
  $('file').value = '';
  if (file) {
    $('preview').src = imageUrl;
    $('filename').textContent = pasted ? 'Pasted image' : file.name;
  } else {
    $('preview').removeAttribute('src');
    $('original').removeAttribute('src');
  }
}

if (/Mac|iPhone|iPad/.test(navigator.platform)) $('modifier').textContent = '⌘';
$('choose').onclick = () => $('file').click();
$('file').onchange = event => selectImage(event.target.files[0]);
$('remove').onclick = () => selectImage();
// Read the paste event synchronously. Some browsers expose screenshots only
// through DataTransferItem.getAsFile(), others through the files collection.
document.addEventListener('paste', event => {
  if (scanning || $('upload').hidden || document.querySelector('dialog[open]')) return;
  const clipboard = event.clipboardData;
  if (!clipboard) return;
  const item = Array.from(clipboard.items ?? []).find(
    entry => entry.kind === 'file' && entry.type.startsWith('image/')
  );
  const image = item?.getAsFile() ?? Array.from(clipboard.files ?? []).find(
    file => file.type.startsWith('image/')
  );
  if (!image) {
    notify('No image found. Copy the screenshot itself or use Choose image.');
    return;
  }
  event.preventDefault();
  selectImage(image, true);
});
const dropzone = $('dropzone');
document.addEventListener('dragover', event => {
  event.preventDefault();
  if (!$('upload').hidden) dropzone.classList.add('dragging');
});
document.addEventListener('dragleave', event => {
  if (!event.relatedTarget) dropzone.classList.remove('dragging');
});
document.addEventListener('drop', event => {
  event.preventDefault();
  dropzone.classList.remove('dragging');
  if (!$('upload').hidden && !document.querySelector('dialog[open]')) selectImage(event.dataTransfer.files[0]);
});

function setScanning(active) {
  scanning = active;
  for (const id of ['scan', 'remove', 'manual', 'account', 'manual-start']) $(id).disabled = active;
  $('scan').textContent = active ? 'Scanning…' : 'Scan timetable';
}

$('scan').onclick = async () => {
  notify();
  setScanning(true);
  try {
    const data = new FormData();
    data.append('timetable', imageFile);
    const result = await request('extract-schedule', data);
    beginReview(result.schedule);
  } catch (error) {
    notify(error.message);
  } finally {
    setScanning(false);
  }
};

$('view').onclick = () => {
  $('original').src = imageUrl;
  $('image-dialog').showModal();
};
$('manual-start').onclick = $('manual').onclick = () => {
  $('guide').close();
  beginReview([]);
  editClass();
};

// Render from a single array of class records. Never parse AI output as HTML.
for (const day of DAYS) lesson.elements.day.add(new Option(day, day));
for (const tz of TIME_ZONES) {
  zone.add(new Option(tz.replaceAll('_', ' '), tz));
}

function beginReview(classes, id = crypto.randomUUID()) {
  schedule = classes;
  batch = id;
  showPage('review');
  $('view').hidden = !imageUrl;
  renderClasses();
  $('review-title').focus({ preventScroll: true });
}

function renderClasses() {
  const list = $('classes');
  list.replaceChildren();
  const courses = [...new Set(schedule.map(item => item.course_code))];
  for (const day of DAYS) {
    const classes = schedule.filter(item => item.day === day)
      .sort((a, b) => a.start_time.localeCompare(b.start_time));
    if (!classes.length) continue;
    const title = document.createElement('h3');
    title.textContent = day;
    list.append(title);
    for (const item of classes) {
      const row = document.createElement('button');
      row.className = 'class-row';
      row.dataset.color = courses.indexOf(item.course_code) % 3;
      const name = document.createElement('span');
      name.textContent = item.course_code;
      const room = document.createElement('small');
      room.textContent = item.room || 'Room not set';
      name.append(room);
      const time = document.createElement('time');
      time.textContent = `${item.start_time} – ${item.end_time}`;
      row.append(name, time);
      row.onclick = () => editClass(item);
      list.append(row);
    }
  }
  if (!schedule.length) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Add a class to start your week.';
    list.append(empty);
  }
}

function editClass(item) {
  editing = item;
  lesson.reset();
  lesson.elements.end_time.setCustomValidity('');
  if (item) {
    for (const field of lesson.querySelectorAll('[name]')) field.value = item[field.name] ?? '';
  }
  $('editor-title').textContent = item ? 'Edit class' : 'Add class';
  $('delete').hidden = !item;
  $('editor').showModal();
}

$('add').onclick = () => editClass();
lesson.oninput = () => lesson.elements.end_time.setCustomValidity('');
lesson.onsubmit = event => {
  event.preventDefault();
  const item = Object.fromEntries(new FormData(lesson));
  if (item.start_time >= item.end_time) {
    lesson.elements.end_time.setCustomValidity('Choose an end time after the start.');
    lesson.reportValidity();
    return;
  }
  if (editing) Object.assign(editing, item);
  else schedule.push(item);
  $('editor').close();
  renderClasses();
  notify();
};
$('delete').onclick = () => {
  schedule = schedule.filter(item => item !== editing);
  $('editor').close();
  renderClasses();
};

function addBreak({ start = '', end = '' } = {}) {
  const row = $('break-template').content.firstElementChild.cloneNode(true);
  const [from, to] = row.querySelectorAll('input');
  from.value = start;
  to.value = end;
  row.querySelector('button').onclick = () => row.remove();
  $('breaks').append(row);
}
$('add-break').onclick = () => addBreak();

function readDraft() {
  const breaks = Array.from($('breaks').children, row => {
    const [from, to] = row.querySelectorAll('input');
    return { start: from.value, end: to.value };
  });
  return { schedule, batch, breaks, ...Object.fromEntries(new FormData(semester)) };
}

function reset() {
  semester.reset();
  $('breaks').replaceChildren();
  schedule = [];
  selectImage();
  showPage('upload');
}
$('reset').onclick = async () => {
  if (await confirmAction('Start over?', 'Your current timetable and semester dates will be cleared.', 'Start over')) reset();
};
$('restart').onclick = reset;

// Only the editable draft crosses the OAuth redirect, never the image or tokens.
function setConnected(value) {
  connected = value;
  $('account').querySelector('span').textContent = value ? 'Disconnect' : 'Connect Google';
  $('export').textContent = value ? 'Add to Google Calendar' : 'Connect Google to export';
}

async function connect() {
  if (!$('upload').hidden && imageFile) {
    notify('Scan or remove your image before connecting so you don’t lose it during sign-in.');
    return;
  }
  $('account').disabled = true;
  try {
    const { url } = await request('auth/google', {});
    if (!$('review').hidden) sessionStorage.setItem(draftKey, JSON.stringify(readDraft()));
    location.assign(url);
  } catch (error) {
    notify(error.message);
    $('account').disabled = false;
  }
}

$('account').onclick = async () => {
  if (!connected) return connect();
  try {
    await request('logout', {});
    setConnected(false);
    notify('Google disconnected.', true);
  } catch (error) {
    notify(error.message);
  }
};

async function restoreSession() {
  const auth = new URLSearchParams(location.search).get('auth');
  if (auth) {
    history.replaceState(null, '', '/');
    const draft = JSON.parse(sessionStorage.getItem(draftKey));
    sessionStorage.removeItem(draftKey);
    if (draft) {
      for (const key of ['termStart', 'termEnd', 'timeZone']) semester.elements[key].value = draft[key];
      draft.breaks.forEach(addBreak);
      beginReview(draft.schedule, draft.batch);
    }
    if (auth !== 'success') notify('Google sign-in was cancelled or failed. You can try again.');
  }
  try {
    setConnected((await request('session')).connected);
  } catch (error) {
    notify(error.message);
  }
}

semester.onsubmit = async event => {
  event.preventDefault();
  if (!schedule.length) return notify('Add a class first.');
  const download = event.submitter === $('download');
  const draft = readDraft();
  try {
    validateSemester(draft);
  } catch (error) {
    return notify(error.message);
  }
  if (!download && !connected) return connect();
  if (!download && !await confirmAction('Add to Google Calendar?',
    `Add ${schedule.length} weekly class series to your primary calendar from ${draft.termStart} through ${draft.termEnd} (${draft.timeZone})?`,
    'Add classes')) return;

  notify();
  const action = download ? $('download') : $('export');
  const label = action.textContent;
  action.textContent = download ? 'Preparing…' : 'Adding classes…';
  document.querySelector('main').inert = true;
  $('account').disabled = true;
  try {
    if (download) {
      downloadCalendar(await request('calendar.ics', draft));
      notify('Calendar file ready. Import schedulo.ics in your calendar app.', true);
    } else {
      const { count } = await request('create-events', draft);
      showPage('complete');
      $('result').textContent = `Added ${count} weekly class series to Google Calendar.`;
    }
  } catch (error) {
    if (error.status === 401) connected = false;
    notify(error.message);
  } finally {
    action.textContent = label;
    document.querySelector('main').inert = false;
    $('account').disabled = false;
    setConnected(connected);
  }
};

restoreSession();
