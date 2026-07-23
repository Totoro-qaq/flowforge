/**
 * Trusted browser runtime embedded by the App Compiler. It is deliberately
 * static: AppSpec contributes JSON data only and never executable JavaScript.
 */
export function getRuntimeClientSource(): string {
  return String.raw`(() => {
  'use strict';

  const configElement = document.getElementById('miniapp-config');
  if (!configElement) return;

  let config;
  try {
    config = JSON.parse(configElement.textContent || '{}');
  } catch (_error) {
    return;
  }

  const root = document.querySelector('[data-miniapp-root]');
  const form = document.getElementById('miniapp-form');
  const tableBody = document.getElementById('miniapp-table-body');
  const searchInput = document.getElementById('miniapp-search');
  const statusElement = document.getElementById('miniapp-status');
  const submitButton = document.getElementById('miniapp-submit');
  const cancelButton = document.getElementById('miniapp-cancel');
  const fields = Array.isArray(config.fields) ? config.fields : [];
  const visibleFields = Array.isArray(config.visibleFieldIds) ? config.visibleFieldIds : [];
  const stats = Array.isArray(config.stats) ? config.stats : [];
  const labels = config.labels || {};
  const fieldById = {};
  const pending = Object.create(null);

  for (let index = 0; index < fields.length; index += 1) {
    fieldById[fields[index].id] = fields[index];
  }

  let records = [];
  let nonce = null;
  let ready = config.target === 'standalone';
  let editingId = null;
  let inspectEnabled = false;

  function requestId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'request-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function setStatus(message, kind) {
    if (!statusElement) return;
    statusElement.textContent = message || '';
    statusElement.dataset.kind = kind || 'info';
  }

  function postToParent(message) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(message, '*');
    }
  }

  function reportError(error) {
    const message = String(error && error.message ? error.message : error || labels.genericError || 'Something went wrong').slice(0, 500);
    setStatus(message, 'error');
    if (config.target === 'embedded' && nonce) {
      postToParent({ type: 'miniapp:error', nonce: nonce, message: message });
    }
  }

  function getStorageKey() {
    return String(config.storageKey || 'flowforge-miniapp');
  }

  function readStandaloneRecords() {
    try {
      const stored = window.localStorage.getItem(getStorageKey());
      const parsed = stored ? JSON.parse(stored) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_error) {
      return [];
    }
  }

  function persistStandaloneRecords(nextRecords) {
    window.localStorage.setItem(getStorageKey(), JSON.stringify(nextRecords));
  }

  function normalizeRecords(value) {
    const source = Array.isArray(value) ? value : value && Array.isArray(value.records) ? value.records : [];
    return source.filter(function (record) {
      return record && typeof record === 'object' && typeof record.id === 'string' && record.values && typeof record.values === 'object';
    });
  }

  function standaloneOperation(type, payload) {
    const now = new Date().toISOString();
    let next = records.slice();

    if (type === 'miniapp:list') {
      return { records: next };
    }

    if (type === 'miniapp:create') {
      next.push({
        id: 'record-' + requestId(),
        createdAt: now,
        updatedAt: now,
        values: payload.values || {},
      });
    }

    if (type === 'miniapp:update') {
      const index = next.findIndex(function (record) { return record.id === payload.recordId; });
      if (index < 0) throw new Error(labels.recordMissing || 'Record no longer exists');
      next[index] = Object.assign({}, next[index], {
        updatedAt: now,
        values: payload.values || {},
      });
    }

    if (type === 'miniapp:delete') {
      next = next.filter(function (record) { return record.id !== payload.recordId; });
    }

    records = next;
    persistStandaloneRecords(records);
    return { records: records };
  }

  function startRequest(type, payload) {
    if (!ready) {
      setStatus(labels.waitingForPreview || 'Waiting for the preview connection…', 'info');
      return;
    }

    const id = requestId();
    pending[id] = { type: type };

    if (config.target === 'standalone') {
      try {
        consumeResult({ requestId: id, ok: true, data: standaloneOperation(type, payload) });
      } catch (error) {
        consumeResult({ requestId: id, ok: false, error: String(error && error.message ? error.message : error) });
      }
      return;
    }

    postToParent(Object.assign({ type: type, nonce: nonce, requestId: id }, payload || {}));
  }

  function extractRecords(data) {
    if (Array.isArray(data) || (data && Array.isArray(data.records))) {
      return normalizeRecords(data);
    }
    return null;
  }

  function consumeResult(message) {
    const request = pending[message.requestId];
    if (!request) return;
    delete pending[message.requestId];

    if (!message.ok) {
      reportError(message.error || labels.genericError || 'The data operation failed');
      return;
    }

    const nextRecords = extractRecords(message.data);
    if (nextRecords) records = nextRecords;

    if (request.type === 'miniapp:create' || request.type === 'miniapp:update' || request.type === 'miniapp:delete') {
      resetForm();
      if (!nextRecords) {
        startRequest('miniapp:list', {});
        return;
      }
    }

    setStatus('', 'info');
    render();
  }

  function normalizeComparable(value) {
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (value === null || value === undefined) return '';
    return String(value);
  }

  function recordMatches(record) {
    const searchTerm = searchInput && searchInput.value ? searchInput.value.trim().toLocaleLowerCase() : '';
    if (searchTerm) {
      const matched = fields.some(function (field) {
        return normalizeComparable(record.values[field.id]).toLocaleLowerCase().indexOf(searchTerm) !== -1;
      });
      if (!matched) return false;
    }

    const filters = document.querySelectorAll('[data-filter-field-id]');
    for (let index = 0; index < filters.length; index += 1) {
      const control = filters[index];
      const fieldId = control.getAttribute('data-filter-field-id');
      const filterValue = control.value;
      if (fieldId && filterValue && normalizeComparable(record.values[fieldId]) !== filterValue) {
        return false;
      }
    }

    return true;
  }

  function displayValue(field, value) {
    if (value === null || value === undefined || value === '') return '—';
    if (field.type === 'boolean') return value ? labels.trueLabel || 'Yes' : labels.falseLabel || 'No';
    if (field.type === 'select' && Array.isArray(field.options)) {
      const option = field.options.find(function (candidate) { return candidate.value === value; });
      return option ? option.label : String(value);
    }
    return String(value);
  }

  function createAction(label, action, recordId, nodeId) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = action === 'delete' ? 'miniapp-action miniapp-action-danger' : 'miniapp-action';
    button.textContent = label;
    button.dataset.action = action;
    button.dataset.recordId = recordId;
    button.dataset.nodeId = nodeId;
    return button;
  }

  function renderTable(filteredRecords) {
    if (!tableBody) return;
    tableBody.replaceChildren();

    for (let rowIndex = 0; rowIndex < filteredRecords.length; rowIndex += 1) {
      const record = filteredRecords[rowIndex];
      const row = document.createElement('tr');

      for (let fieldIndex = 0; fieldIndex < visibleFields.length; fieldIndex += 1) {
        const field = fieldById[visibleFields[fieldIndex]];
        if (!field) continue;
        const cell = document.createElement('td');
        cell.textContent = displayValue(field, record.values[field.id]);
        row.appendChild(cell);
      }

      const actions = document.createElement('td');
      actions.className = 'miniapp-row-actions';
      actions.appendChild(createAction(labels.editLabel || 'Edit', 'edit', record.id, 'action-edit'));
      actions.appendChild(createAction(labels.deleteLabel || 'Delete', 'delete', record.id, 'action-delete'));
      row.appendChild(actions);
      tableBody.appendChild(row);
    }
  }

  function renderEmptyState(filteredRecords) {
    const empty = document.getElementById('miniapp-empty');
    const table = document.getElementById('miniapp-table');
    if (empty) empty.hidden = filteredRecords.length !== 0;
    if (table) table.hidden = filteredRecords.length === 0;
  }

  function renderStats() {
    for (let index = 0; index < stats.length; index += 1) {
      const stat = stats[index];
      const element = document.querySelector('[data-stat-value="' + stat.id + '"]');
      if (!element) continue;
      const count = records.filter(function (record) {
        if (!stat.filter) return true;
        return normalizeComparable(record.values[stat.filter.fieldId]) === normalizeComparable(stat.filter.equals);
      }).length;
      element.textContent = String(count);
    }
  }

  function render() {
    const filteredRecords = records.filter(recordMatches);
    renderTable(filteredRecords);
    renderEmptyState(filteredRecords);
    renderStats();
  }

  function fieldControls() {
    return form ? form.querySelectorAll('[data-field-id]') : [];
  }

  function readValues() {
    const values = {};
    const controls = fieldControls();

    for (let index = 0; index < controls.length; index += 1) {
      const control = controls[index];
      const field = fieldById[control.getAttribute('data-field-id')];
      if (!field) continue;

      if (field.type === 'boolean') {
        values[field.id] = Boolean(control.checked);
      } else if (field.type === 'number') {
        values[field.id] = control.value === '' ? null : Number(control.value);
      } else {
        values[field.id] = control.value;
      }
    }

    return values;
  }

  function setValues(values) {
    const controls = fieldControls();
    for (let index = 0; index < controls.length; index += 1) {
      const control = controls[index];
      const fieldId = control.getAttribute('data-field-id');
      const field = fieldById[fieldId];
      if (!field) continue;
      const value = values ? values[field.id] : undefined;
      if (field.type === 'boolean') {
        control.checked = Boolean(value);
      } else {
        control.value = value === null || value === undefined ? '' : String(value);
      }
    }
  }

  function resetForm() {
    editingId = null;
    if (form) form.reset();
    if (submitButton) submitButton.textContent = config.copy && config.copy.createLabel ? config.copy.createLabel : labels.createLabel || 'Create';
    if (cancelButton) cancelButton.hidden = true;
  }

  function beginEdit(recordId) {
    const record = records.find(function (candidate) { return candidate.id === recordId; });
    if (!record) {
      reportError(labels.recordMissing || 'Record no longer exists');
      return;
    }
    editingId = recordId;
    setValues(record.values);
    if (submitButton) submitButton.textContent = labels.saveLabel || 'Save changes';
    if (cancelButton) cancelButton.hidden = false;
    if (form) form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function enableInspect(enabled) {
    inspectEnabled = Boolean(enabled);
    if (root) root.classList.toggle('miniapp-inspect-mode', inspectEnabled);
  }

  document.addEventListener('click', function (event) {
    if (!inspectEnabled) return;
    const target = event.target instanceof Element ? event.target.closest('[data-node-id]') : null;
    if (!target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const nodeId = target.getAttribute('data-node-id');
    const manifest = Array.isArray(config.nodeManifest) ? config.nodeManifest : [];
    const entry = manifest.find(function (candidate) { return candidate.nodeId === nodeId; });
    if (entry && nonce) {
      postToParent({
        type: 'miniapp:element-selected',
        nonce: nonce,
        nodeId: entry.nodeId,
        role: entry.role,
        label: entry.label,
      });
    }
  }, true);

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const values = readValues();
      if (editingId) {
        startRequest('miniapp:update', { recordId: editingId, values: values });
      } else {
        startRequest('miniapp:create', { values: values });
      }
    });
  }

  document.addEventListener('click', function (event) {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.getAttribute('data-action');

    if (action === 'cancel-edit') {
      resetForm();
      return;
    }

    const recordId = target.getAttribute('data-record-id');
    if (!recordId) return;
    if (action === 'edit') beginEdit(recordId);
    if (action === 'delete') startRequest('miniapp:delete', { recordId: recordId });
  });

  if (searchInput) searchInput.addEventListener('input', render);
  const filters = document.querySelectorAll('[data-filter-field-id]');
  for (let index = 0; index < filters.length; index += 1) {
    filters[index].addEventListener('change', render);
  }

  window.addEventListener('message', function (event) {
    if (config.target === 'embedded' && event.source !== window.parent) return;
    const message = event.data;
    if (!message || typeof message !== 'object' || typeof message.type !== 'string') return;

    if (message.type === 'miniapp:init' && config.target === 'embedded') {
      if (typeof message.nonce !== 'string' || message.nonce.length < 16) return;
      nonce = message.nonce;
      ready = true;
      postToParent({ type: 'miniapp:ready', nonce: nonce });
      startRequest('miniapp:list', {});
      return;
    }

    if (message.type === 'miniapp:result' && config.target === 'embedded') {
      if (!ready || !nonce || message.nonce !== nonce || typeof message.requestId !== 'string') return;
      consumeResult(message);
      return;
    }

    if (message.type === 'miniapp:inspect-mode' && config.target === 'embedded') {
      if (!nonce || message.nonce !== nonce) return;
      enableInspect(message.enabled);
    }
  });

  window.addEventListener('error', function (event) {
    reportError(event.message || labels.genericError || 'Runtime error');
  });

  if (config.target === 'standalone') {
    records = normalizeRecords(readStandaloneRecords());
    render();
  }
})();`
}
