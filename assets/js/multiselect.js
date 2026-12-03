/**
 * CustomMultiSelect
 * A dependency-free, Select2-like multi-select widget.
 *
 * @version 1.1.0
 * @license MIT
 *
 * Usage:
 *   <select id="my-select" name="things[]" multiple>
 *     <option value="1">Apple</option>
 *     <option value="2" selected>Banana</option>
 *   </select>
 *
 *   new CustomMultiSelect('#my-select', {
 *     placeholder: 'Search fruits…',
 *     maxTagLength: 24
 *   });
 *
 * It works on ANY <select multiple> element:
 *  - reads its <option> tags (value/text/selected) as the data source
 *  - hides the original select but keeps it in the DOM, in sync, so
 *    normal form submission / existing form-handling JS keeps working
 *  - dispatches a native 'change' event on the original select whenever
 *    the selection changes, so other listeners still fire
 */
class CustomMultiSelect {
  static version = '1.1.0';
  static instances = new WeakMap();

  /**
   * @param {string|HTMLSelectElement} target - selector or <select> element
   * @param {Object} [config]
   * @param {string}  [config.placeholder='Search…']       Placeholder shown when nothing selected
   * @param {number}  [config.maxTagLength=180]             px max-width before a tag label truncates
   * @param {boolean} [config.closeOnSelect=false]          Close dropdown after picking one option
   * @param {string}  [config.noResultsText='No matches found']
   * @param {string}  [config.selectAllText='Select all (filtered)']
   * @param {string}  [config.clearAllText='Clear all']
   * @param {Function}[config.formatOption]                 (optionData) => string (custom label HTML, must escape itself)
   */
  constructor(target, config = {}) {
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el || el.tagName !== 'SELECT') {
      throw new Error('CustomMultiSelect: target must be a <select> element or a selector matching one.');
    }
    if (CustomMultiSelect.instances.has(el)) {
      return CustomMultiSelect.instances.get(el); // idempotent
    }

    this.select = el;
    this.config = Object.assign({
      placeholder: 'Search…',
      maxTagLength: 180,
      closeOnSelect: false,
      noResultsText: 'No matches found',
      selectAllText: 'Select all (filtered)',
      clearAllText: 'Clear all',
      formatOption: null
    }, config);

    this.options = this._readOptionsFromSelect(el);
    this.selected = new Set(this.options.filter(o => o.selected).map(o => o.id));
    this.filtered = [];
    this.highlightIndex = -1;
    this.query = '';
    this.optionMap = new Map(this.options.map(o => [o.id, o]));
    this.nativeOptionMap = new Map(
      Array.from(el.options).map(opt => [opt.value, opt])
    );

    this._injectStylesOnce();
    this._buildDOM();
    this._bindEvents();
    this._renderControl();
    this._renderList();

    CustomMultiSelect.instances.set(el, this);
  }

  // ---------- Public API ----------

  /** Get currently selected values as an array of strings */
  getValue() {
    return Array.from(this.selected);
  }

  /** Set selected values programmatically. Accepts array of ids (strings/numbers). */
  setValue(ids) {
    const idSet = new Set(ids.map(String));
    this.selected = new Set(
      this.options.filter(o => idSet.has(o.id)).map(o => o.id)
    );
    this._syncNative();
    this._renderControl();
    this._renderList();
    this._dispatchChange();
  }

  /** Replace the option list entirely (e.g. after an AJAX load). */
  setOptions(newOptions) {
    // newOptions: [{id, text, selected}]
    this.select.innerHTML = '';
    this.options = newOptions.map(o => ({
      id: String(o.id),
      text: String(o.text),
      selected: !!o.selected
    }));
    this.optionMap = new Map(this.options.map(o => [o.id, o]));
    this.nativeOptionMap = new Map();
    this.options.forEach(o => {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = o.text;
      this.select.appendChild(opt);
      this.nativeOptionMap.set(o.id, opt);
    });
    this.selected = new Set(this.options.filter(o => o.selected).map(o => o.id));
    this._syncNative();
    this.query = '';
    this._renderControl();
    this._renderList();
    this._dispatchChange();
  }

  /** Remove the widget and restore the original <select>. */
  destroy() {
    this.root.replaceWith(this.select);
    this.select.style.display = '';
    document.removeEventListener('click', this._onDocClick);
    CustomMultiSelect.instances.delete(this.select);
  }

  open() { this._openDropdown(); }
  close() { this._closeDropdown(); }

  // ---------- Internal: setup ----------

  _readOptionsFromSelect(el) {
    return Array.from(el.options).map(opt => ({
      id: opt.value,
      text: opt.textContent.trim(),
      selected: opt.selected
    }));
  }

  _buildDOM() {
    const cfg = this.config;

    this.select.style.display = 'none';

    const root = document.createElement('div');
    root.className = 'cms';

    root.innerHTML = `
      <div class="cms-control" tabindex="-1"></div>
      <button type="button" class="cms-clear" title="Clear all">&times;</button>
      <svg class="cms-arrow" viewBox="0 0 20 20" fill="none">
        <path d="M5 7l5 5 5-5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <div class="cms-dropdown">
        <div class="cms-toolbar">
          <div>
            <button type="button" class="cms-select-all">${cfg.selectAllText}</button> ·
            <button type="button" class="cms-clear-all">${cfg.clearAllText}</button>
          </div>
          <span class="cms-count"></span>
        </div>
        <div class="cms-options-list"></div>
      </div>
    `;

    this.select.insertAdjacentElement('afterend', root);

    this.root = root;
    this.control = root.querySelector('.cms-control');
    this.dropdown = root.querySelector('.cms-dropdown');
    this.listEl = root.querySelector('.cms-options-list');
    this.clearBtn = root.querySelector('.cms-clear');
    this.selectAllBtn = root.querySelector('.cms-select-all');
    this.clearAllBtn = root.querySelector('.cms-clear-all');
    this.countEl = root.querySelector('.cms-count');
    this.searchInput = null; // created in _renderControl
  }

  _bindEvents() {
    this.control.addEventListener('mousedown', (e) => {
      if (e.target === this.control) {
        this._openDropdown();
        this.searchInput?.focus();
      }
    });

    this.clearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._clearAll();
    });

    this.selectAllBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._computeFiltered();
      this.filtered.forEach(o => this.selected.add(o.id));
      this._syncNative();
      this._renderControl();
      this._renderList();
      this.searchInput?.focus();
      this._dispatchChange();
    });

    this.clearAllBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._clearAll();
      this.searchInput?.focus();
    });

    this._onDocClick = (e) => {
      if (!this.root.contains(e.target)) this._closeDropdown();
    };
    document.addEventListener('click', this._onDocClick);
  }

  _clearAll() {
    this.selected.clear();
    this._syncNative();
    this._renderControl();
    this._renderList();
    this._dispatchChange();
  }

  // ---------- Internal: rendering ----------

  _renderControl() {
    const cfg = this.config;
    this.control.innerHTML = '';

    this.selected.forEach(id => {
      const opt = this.optionMap.get(id);
      if (!opt) return;
      const tag = document.createElement('span');
      tag.className = 'cms-tag';
      const label = document.createElement('span');
      label.className = 'label';
      label.style.maxWidth = cfg.maxTagLength + 'px';
      label.textContent = opt.text;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '\u00d7';
      btn.setAttribute('aria-label', 'Remove ' + opt.text);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._toggleSelect(opt.id, false);
      });
      tag.appendChild(label);
      tag.appendChild(btn);
      this.control.appendChild(tag);
    });

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'cms-search';
    input.placeholder = this.selected.size ? '' : cfg.placeholder;
    input.value = this.query;
    input.addEventListener('input', (e) => this._onSearchInput(e));
    input.addEventListener('keydown', (e) => this._onKeyDown(e));
    input.addEventListener('focus', () => this._openDropdown());
    this.control.appendChild(input);
    this.searchInput = input;

    this.root.classList.toggle('has-value', this.selected.size > 0);
  }

  _renderList() {
    this._computeFiltered();
    const cfg = this.config;
    this.listEl.innerHTML = '';

    if (this.filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cms-empty';
      empty.textContent = cfg.noResultsText;
      this.listEl.appendChild(empty);
    } else {
      this.filtered.forEach((o, i) => {
        const row = document.createElement('div');
        row.className = 'cms-option'
          + (this.selected.has(o.id) ? ' selected' : '')
          + (i === this.highlightIndex ? ' highlighted' : '');
        row.dataset.id = o.id;

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.tabIndex = -1;
        checkbox.checked = this.selected.has(o.id);

        const labelSpan = document.createElement('span');
        labelSpan.className = 'opt-label';
        labelSpan.innerHTML = cfg.formatOption
          ? cfg.formatOption(o)
          : this._highlightMatch(o.text, this.query);

        row.appendChild(checkbox);
        row.appendChild(labelSpan);

        row.addEventListener('mousedown', (e) => {
          e.preventDefault();
          this._toggleSelect(o.id);
          if (cfg.closeOnSelect) this._closeDropdown();
        });
        row.addEventListener('mouseenter', () => {
          this.highlightIndex = i;
          this._updateHighlightClasses();
        });

        this.listEl.appendChild(row);
      });
    }

    this.countEl.textContent =
      `${this.selected.size} selected · ${this.filtered.length} shown / ${this.options.length}`;
  }

  _updateHighlightClasses() {
    this.listEl.querySelectorAll('.cms-option').forEach((r, i) => {
      r.classList.toggle('highlighted', i === this.highlightIndex);
    });
  }

  // ---------- Internal: data / selection ----------

  _computeFiltered() {
    const q = this.query.trim().toLowerCase();
    this.filtered = this.options.filter(o =>
      !q || o.text.toLowerCase().includes(q)
    );
  }

  _highlightMatch(text, q) {
    if (!q) return this._escape(text);
    const idx = text.toLowerCase().indexOf(q.toLowerCase());
    if (idx === -1) return this._escape(text);
    return this._escape(text.slice(0, idx))
      + '<mark>' + this._escape(text.slice(idx, idx + q.length)) + '</mark>'
      + this._escape(text.slice(idx + q.length));
  }

  _escape(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  _toggleSelect(id, forceState) {
    const willSelect = typeof forceState === 'boolean' ? forceState : !this.selected.has(id);
    if (willSelect) this.selected.add(id); else this.selected.delete(id);
    this._syncNative();
    this._renderControl();
    this._renderList();
    if (this.searchInput) {
      this.searchInput.focus();
      this.searchInput.value = this.query;
    }
    this._dispatchChange();
  }

  _syncNative() {
    this.nativeOptionMap.forEach((opt, id) => {
      opt.selected = this.selected.has(id);
    });
  }

  _dispatchChange() {
    this.select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ---------- Internal: search / keyboard ----------

  _onSearchInput(e) {
    this.query = e.target.value;
    this._openDropdown();
    this._computeFiltered();
    this.highlightIndex = this.filtered.length ? 0 : -1;
    this._renderList();
  }

  _onKeyDown(e) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        this._openDropdown();
        if (this.filtered.length) {
          this.highlightIndex = Math.min(this.highlightIndex + 1, this.filtered.length - 1);
          this._updateHighlightClasses();
          this._scrollHighlightedIntoView();
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (this.filtered.length) {
          this.highlightIndex = Math.max(this.highlightIndex - 1, 0);
          this._updateHighlightClasses();
          this._scrollHighlightedIntoView();
        }
        break;
      case 'Enter':
        e.preventDefault();
        if (this.highlightIndex >= 0 && this.filtered[this.highlightIndex]) {
          this._toggleSelect(this.filtered[this.highlightIndex].id);
        }
        break;
      case 'Backspace':
        if (this.searchInput.value === '') {
          const lastId = Array.from(this.selected).pop();
          if (lastId) this._toggleSelect(lastId, false);
        }
        break;
      case 'Escape':
        this._closeDropdown();
        this.searchInput.blur();
        break;
    }
  }

  _scrollHighlightedIntoView() {
    const el = this.listEl.querySelector('.cms-option.highlighted');
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  _openDropdown() {
    if (this.root.classList.contains('open')) return;
    this.root.classList.add('open');
    this._renderList();
  }

  _closeDropdown() {
    this.root.classList.remove('open');
    this.highlightIndex = -1;
  }

  // ---------- Internal: styles (injected once per page) ----------

  _injectStylesOnce() {
    if (document.getElementById('cms-styles')) return;
    const style = document.createElement('style');
    style.id = 'cms-styles';
    style.textContent = `
:root{
  --cms-border:#d0d5dd;
  --cms-border-focus:#2563eb;
  --cms-bg:#fff;
  --cms-tag-bg:#eef2ff;
  --cms-tag-text:#3730a3;
  --cms-tag-remove:#6366f1;
  --cms-hover:#f3f4f6;
  --cms-active:#eef2ff;
  --cms-text:#111827;
  --cms-muted:#6b7280;
  --cms-radius:6px;
}
.cms{position:relative;width:100%;font-family:inherit;}
.cms-control{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-height:42px;
  padding:6px 34px 6px 8px;border:1px solid var(--cms-border);border-radius:var(--cms-radius);
  background:var(--cms-bg);cursor:text;transition:border-color .15s;}
.cms.open .cms-control,.cms-control:focus-within{border-color:var(--cms-border-focus);
  box-shadow:0 0 0 3px rgba(37,99,235,.12);}
.cms-tag{display:flex;align-items:center;gap:5px;background:var(--cms-tag-bg);color:var(--cms-tag-text);
  font-size:12.5px;padding:3px 6px 3px 9px;border-radius:4px;max-width:100%;line-height:1.4;}
.cms-tag .label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.cms-tag button{border:none;background:transparent;color:var(--cms-tag-remove);cursor:pointer;
  font-size:14px;line-height:1;padding:0 1px;border-radius:3px;}
.cms-tag button:hover{background:rgba(99,102,241,.18);}
.cms-search{flex:1 1 80px;min-width:80px;border:none;outline:none;font-size:14px;padding:4px 2px;
  background:transparent;color:var(--cms-text);}
.cms-search::placeholder{color:var(--cms-muted);}
.cms-arrow{position:absolute;right:10px;top:50%;transform:translateY(-50%);width:18px;height:18px;
  pointer-events:none;color:var(--cms-muted);transition:transform .15s;}
.cms.open .cms-arrow{transform:translateY(-50%) rotate(180deg);}
.cms-clear{position:absolute;right:32px;top:50%;transform:translateY(-50%);border:none;background:transparent;
  color:var(--cms-muted);cursor:pointer;font-size:15px;padding:2px 4px;border-radius:3px;display:none;}
.cms.has-value .cms-clear{display:inline-block;}
.cms-clear:hover{background:var(--cms-hover);color:var(--cms-text);}
.cms-dropdown{position:absolute;z-index:50;top:calc(100% + 4px);left:0;right:0;background:var(--cms-bg);
  border:1px solid var(--cms-border);border-radius:var(--cms-radius);box-shadow:0 8px 24px rgba(0,0,0,.10);
  max-height:280px;overflow-y:auto;display:none;}
.cms.open .cms-dropdown{display:block;}
.cms-toolbar{display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid var(--cms-border);
  font-size:12px;background:#fafafa;position:sticky;top:0;}
.cms-toolbar button{border:none;background:transparent;color:var(--cms-border-focus);cursor:pointer;
  font-size:12px;padding:2px 4px;}
.cms-toolbar button:hover{text-decoration:underline;}
.cms-count{color:var(--cms-muted);}
.cms-option{display:flex;align-items:center;gap:8px;padding:8px 12px;font-size:14px;cursor:pointer;user-select:none;}
.cms-option:hover,.cms-option.highlighted{background:var(--cms-hover);}
.cms-option.selected{background:var(--cms-active);color:var(--cms-tag-text);font-weight:500;}
.cms-option input[type="checkbox"]{pointer-events:none;accent-color:var(--cms-border-focus);width:14px;height:14px;}
.cms-empty{padding:16px 12px;text-align:center;color:var(--cms-muted);font-size:13px;}
.cms mark{background:#fde68a;color:inherit;border-radius:2px;padding:0 1px;}
`;
    document.head.appendChild(style);
  }
}

// Optional: auto-init any <select multiple data-custom-multiselect> found on the page.
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('select[multiple][data-custom-multiselect]').forEach(el => {
    new CustomMultiSelect(el, {
      placeholder: el.dataset.placeholder || 'Search…'
    });
  });
});

// Export for module usage (no-op in plain <script> tags)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CustomMultiSelect;
}
