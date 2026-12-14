const form = document.querySelector('#generator-form');
const startInput = document.querySelector('#start-number');
const countInput = document.querySelector('#entry-count');
const formatInput = document.querySelector('#file-format');
const accessInput = document.querySelector('#access-key');
const submitButton = document.querySelector('#submit-button');
const submitLabel = document.querySelector('#submit-label');
const downloadLink = document.querySelector('#download-link');
const previewRange = document.querySelector('#preview-range');
const previewFormat = document.querySelector('#preview-format');
const progressBar = document.querySelector('#progress-bar');
const progressValue = document.querySelector('#progress-value');
const overallPip = document.querySelector('#overall-pip');
const statusMessage = document.querySelector('#status-message');
const historyBody = document.querySelector('#history-body');
const steps = [...document.querySelectorAll('.route-step')];
const startError = document.querySelector('#start-error');
const countError = document.querySelector('#count-error');
let progressTimer;
let downloadObjectUrl;
const formatLabels = { txt: 'TXT', csv: 'CSV', xlsx: 'Excel (.xlsx)' };
const formatDescriptions = { txt: 'one number per line', csv: 'one phone_number column', xlsx: 'Excel workbook' };

const escapeHtml = (value) => String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' }[character]));

function headers() {
  const result = { 'Content-Type': 'application/json' };
  if (accessInput.value.trim()) result['x-app-access-key'] = accessInput.value.trim();
  return result;
}

function formatCount(value) {
  return Number(value).toLocaleString();
}

function setProgress(value) {
  progressBar.style.width = `${value}%`;
  progressValue.textContent = `${value}%`;
}

function clearErrors() {
  startInput.classList.remove('invalid');
  countInput.classList.remove('invalid');
  startError.textContent = '';
  countError.textContent = '';
}

function showFieldError(field, message) {
  const target = field === 'count' ? countInput : startInput;
  const error = field === 'count' ? countError : startError;
  target.classList.add('invalid');
  error.textContent = message;
  target.focus();
}

function setStepState(current, state = 'active') {
  steps.forEach((step) => {
    const stepName = step.dataset.step;
    step.classList.remove('active', 'current', 'complete', 'error');
    if (state === 'error' && stepName === current) step.classList.add('error');
    else if (stepName === current) step.classList.add(state === 'complete' ? 'complete' : 'current');
    else if (['ready', 'generating', 'delivery'].indexOf(stepName) < ['ready', 'generating', 'delivery'].indexOf(current)) step.classList.add('complete');
  });
}

function setStatus(kind, title, detail) {
  statusMessage.className = `status-message ${kind}`;
  statusMessage.innerHTML = `<span class="message-mark">${kind === 'error' ? '!' : kind === 'success' ? '✓' : '✦'}</span><p><strong>${escapeHtml(title)}</strong><br />${escapeHtml(detail)}</p>`;
  overallPip.className = `status-pip ${kind === 'success' ? 'success' : kind === 'error' ? 'error' : kind === 'working' ? 'active' : 'idle'}`;
}

function updatePreview() {
  const start = startInput.value.trim();
  const count = Number(countInput.value || 10000);
  previewFormat.textContent = `${formatLabels[formatInput.value]} / ${formatDescriptions[formatInput.value]}`;
  if (!start) {
    previewRange.textContent = 'Waiting for a starting number';
    return;
  }
  previewRange.textContent = `${start}  →  ${formatCount(count)} entries`;
}

function startProgress() {
  const phases = [
    [12, 'ready', 'Range accepted', 'current'],
    [39, 'generating', 'Building selected file format', 'current'],
    [72, 'generating', 'Checking first and last lines', 'current'],
    [88, 'delivery', 'Uploading to private chat', 'current'],
  ];
  let index = 0;
  const apply = () => {
    const [value, step, detail, state] = phases[Math.min(index, phases.length - 1)];
    setProgress(value);
    setStepState(step, state);
    if (step === 'generating') document.querySelector('#generation-detail').textContent = detail;
    if (step === 'delivery') document.querySelector('#delivery-detail').textContent = detail;
    index += 1;
  };
  apply();
  progressTimer = window.setInterval(apply, 700);
}

function stopProgress() {
  window.clearInterval(progressTimer);
  progressTimer = undefined;
}

function offerDownload(download) {
  if (!download || typeof download.data !== 'string' || !download.filename) return false;
  if (downloadObjectUrl) URL.revokeObjectURL(downloadObjectUrl);
  const binary = atob(download.data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  downloadObjectUrl = URL.createObjectURL(new Blob([bytes], { type: download.mimeType || 'application/octet-stream' }));
  downloadLink.href = downloadObjectUrl;
  downloadLink.download = download.filename;
  downloadLink.textContent = `Download ${formatLabels[formatInput.value]} file`;
  downloadLink.hidden = false;
  return true;
}

function renderHistory(history) {
  if (!history.length) {
    historyBody.innerHTML = '<tr class="empty-row"><td colspan="6"><span class="empty-icon">⌁</span><span>No batches yet. Your first dispatch will land here.</span></td></tr>';
    return;
  }
  historyBody.innerHTML = history.map((batch) => `<tr>
    <td>${escapeHtml(batch.batchId)}</td>
    <td>${escapeHtml(batch.start)} → ${escapeHtml(batch.end)}</td>
    <td>${formatCount(batch.count)}</td>
    <td>${escapeHtml(formatLabels[batch.format] || batch.format?.toUpperCase() || 'TXT')}</td>
    <td>${escapeHtml(batch.date)}</td>
    <td><span class="delivery-badge ${escapeHtml(batch.delivery)}" title="${escapeHtml(batch.deliveryError || batch.delivery)}">${escapeHtml(batch.delivery.replace('_', ' '))}${batch.deliveryError ? ` · ${escapeHtml(batch.deliveryError)}` : ''}</span></td>
  </tr>`).join('');
}

async function loadHistory() {
  try {
    const response = await fetch('/api/history', { headers: accessInput.value.trim() ? { 'x-app-access-key': accessInput.value.trim() } : {} });
    const payload = await response.json();
    if (response.ok && payload.ok) renderHistory(payload.history);
  } catch {
    // The generator still works if history is temporarily unavailable.
  }
}

async function handleSubmit(event) {
  event.preventDefault();
  clearErrors();
  const startNumber = startInput.value.trim();
  const count = Number(countInput.value);
  const format = formatInput.value;
  if (!startNumber) return showFieldError('startNumber', 'Enter the first number in the range.');
  if (!Number.isInteger(count) || count < 1 || count > 100000) return showFieldError('count', 'Use a whole number from 1 to 100,000.');

  downloadLink.hidden = true;
  if (downloadObjectUrl) URL.revokeObjectURL(downloadObjectUrl);
  downloadObjectUrl = undefined;
  submitButton.disabled = true;
  submitLabel.textContent = 'Generating and sending…';
  setStatus('working', 'Route active.', 'Creating the temporary file and preparing the private upload.');
  startProgress();

  try {
    const response = await fetch('/api/generate', { method: 'POST', headers: headers(), body: JSON.stringify({ startNumber, count, format }) });
    const payload = await response.json();
    stopProgress();
    if (!response.ok || !payload.ok) {
      if (payload.error?.field) {
        setProgress(0);
        setStepState('ready', 'error');
        setStatus('error', 'Check your input.', payload.error.message || 'Correct the highlighted value and try again.');
        showFieldError(payload.error.field, payload.error.message);
        return;
      }
      const fileReady = offerDownload(payload.download);
      setProgress(fileReady ? 80 : 35);
      setStepState(fileReady ? 'delivery' : 'generating', 'error');
      document.querySelector('#generation-detail').textContent = fileReady ? `${formatCount(payload.batch?.count || count)} entries ready to download` : 'File generation failed';
      document.querySelector('#delivery-detail').textContent = fileReady ? (payload.error?.message || 'Telegram upload failed') : 'Telegram upload was not attempted';
      setStatus('error', fileReady ? `${formatLabels[format]} ready; Telegram delivery failed.` : 'File generation failed.', payload.error?.message || 'The batch could not be completed.');
      await loadHistory();
      return;
    }
    offerDownload(payload.download);
    setProgress(100);
    setStepState('delivery', 'complete');
    document.querySelector('#generation-detail').textContent = `${formatCount(payload.batch.count)} entries ready to download`;
    document.querySelector('#delivery-detail').textContent = 'File received in private chat';
    setStatus('success', `${formatLabels[format]} generated and delivered.`, 'Click the download button to save a local copy; the selected file was also sent to your private Telegram chat.');
    await loadHistory();
  } catch {
    stopProgress();
    setStepState('delivery', 'error');
    setProgress(75);
    document.querySelector('#delivery-detail').textContent = 'Connection interrupted; delivery not confirmed';
    setStatus('error', 'Delivery could not be confirmed.', 'The server connection ended unexpectedly. Do not assume the file was sent; check Telegram before retrying.');
  } finally {
    submitButton.disabled = false;
    submitLabel.textContent = 'Generate & Send to Telegram';
  }
}

startInput.addEventListener('input', updatePreview);
countInput.addEventListener('input', updatePreview);
formatInput.addEventListener('change', updatePreview);
form.addEventListener('submit', handleSubmit);
accessInput.addEventListener('change', loadHistory);
updatePreview();
loadHistory();
