class ChapterReader {
  constructor(onChange) {
    this.root = document.getElementById('reader');
    this.strip = document.getElementById('strip');
    this.canvas = document.getElementById('pageTurn');
    this.dialog = document.getElementById('readerSettings');
    this.form = this.dialog.querySelector('form');
    this.range = document.getElementById('readerProgress');
    this.number = document.getElementById('readerPageNumber');
    this.previous = document.getElementById('previousPage');
    this.next = document.getElementById('nextPage');
    this.onChange = onChange;
    this.pages = [];
    this.groups = [];
    this.index = 0;
    this.pointers = new Map();
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.pinch = null;
    this.panDrag = null;
    this.lastTap = null;
    this.tapTimer = 0;
    this.scrubTimer = 0;
    this.titleKey = '';
    this.wideScreen = innerWidth >= 600;
    this.globalSettings = {};
    this.titleOverrides = {};
    this.defaults = Object.fromEntries(
      [...this.form.querySelectorAll('select')].map(field => [field.name, field.value])
    );
    try {
      const saved = JSON.parse(vault.getItem('readerSettings'));
      if (saved && typeof saved === 'object') this.globalSettings = saved;
    } catch { storageWarning(); }
    try {
      const overrides = JSON.parse(vault.getItem('readerTitleSettings'));
      if (overrides && typeof overrides === 'object') this.titleOverrides = overrides;
    } catch { storageWarning(); }
    this.applySettingsValues({ ...this.defaults, ...this.globalSettings });
    this.readSettings();
    const perTitleBox = document.getElementById('readerPerTitle');
    if (perTitleBox) {
      perTitleBox.addEventListener('change', () => {
        if (!this.titleKey) { perTitleBox.checked = false; return; }
        if (!perTitleBox.checked) {
          delete this.titleOverrides[this.titleKey];
          try { vault.setItem('readerTitleSettings', JSON.stringify(this.titleOverrides)); } catch { storageWarning(); }
          this.applySettingsValues({ ...this.defaults, ...this.globalSettings });
        }
        onChange('settings');
      });
    }
    this.form.addEventListener('change', event => {
      if (event.target === perTitleBox) return;
      onChange('settings');
    });
    document.getElementById('openReaderSettings').onclick = () => this.dialog.showModal();
    document.getElementById('closeReaderSettings').onclick = () => this.dialog.close();
    this.dialog.addEventListener('click', event => {
      if (event.target !== this.dialog) return;
      const { left, right, top, bottom } = this.dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right ||
          event.clientY < top || event.clientY > bottom) this.dialog.close();
    });
    this.range.oninput = () => {
      const idx = Number(this.range.value);
      this.go(idx);
      this.showScrubPreview(idx);
    };
    this.range.addEventListener('pointerdown', () => this.showScrubPreview(this.index));
    const endScrub = () => this.hideScrubPreview(450);
    this.range.addEventListener('pointerup', endScrub);
    this.range.addEventListener('pointercancel', endScrub);
    this.range.addEventListener('change', endScrub);
    this.previous.onclick = () => this.step(-1);
    this.next.onclick = () => this.step(1);
    this.strip.addEventListener('pointerdown', event => this.pointerDown(event));
    this.strip.addEventListener('pointermove', event => this.pointerMove(event));
    this.strip.addEventListener('pointerup', event => this.pointerUp(event));
    this.strip.addEventListener('pointercancel', event => {
      this.pointers.delete(event.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      this.panDrag = null;
      this.pointer = null;
      if (this.turn && !this.turnFrame) this.settleTurn(false);
    });
    document.addEventListener('keydown', event => {
      if (!this.active || this.root.hidden || this.dialog.open || document.getElementById('textLens')?.open || event.defaultPrevented ||
          event.target.closest('input,select,textarea,button,dialog') || event.altKey || event.ctrlKey || event.metaKey) return;
      const step = { ArrowLeft: this.rtl ? 1 : -1, ArrowRight: this.rtl ? -1 : 1,
        PageUp: -1, PageDown: 1 }[event.key];
      if (step) {
        event.preventDefault();
        this.step(step);
      }
    });
    new ResizeObserver(() => {
      const spread = this.isSpread();
      if (!this.root.hidden && this.active && (this.spread !== spread || this.turn)) {
        this.stopTurn();
        this.render();
      } else if (!this.root.hidden && this.active) this.applyFill();
    }).observe(this.root);
  }

  // «Авто»: книга для манги, лента для манхвы/маньхуа и для глав из длинных полос (решает ui.js через setAuto)
  get active() {
    const mode = (this.wideScreen ? this.settings.wideMode : this.settings.narrowMode) || this.settings.mode;
    return mode === 'book' || (mode === 'auto' && this.auto !== 'scroll');
  }
  setAuto(mode) {
    const changed = this.auto !== mode;
    this.auto = mode;
    const option = this.form.querySelector('select[name=mode] option[value=auto]');
    if (option) option.textContent = 'Авто · ' + (mode === 'scroll' ? 'лента' : 'книга');
    return changed;
  }
  get rtl() { return this.settings.direction === 'rtl'; }
  // настройка «Заполнение»: насколько можно увеличить страницу, подрезав края, чтобы убрать полосы фона
  get fillLimit() { return { none: 1, strong: 1.12, smart: 1.04 }[this.settings.fill] || 1.06; }
  get current() { return this.pages[this.index]; }

  applySettingsValues(values) {
    for (const field of this.form.querySelectorAll('select')) {
      const val = values?.[field.name];
      if (Array.from(field.options).some(option => option.value === val)) {
        field.value = val;
      }
    }
  }

  setTitleKey(key) {
    this.titleKey = key || '';
    const override = this.titleKey ? this.titleOverrides[this.titleKey] : null;
    const perTitleBox = document.getElementById('readerPerTitle');
    if (perTitleBox) {
      perTitleBox.checked = Boolean(override);
      perTitleBox.disabled = !this.titleKey;
    }
    this.applySettingsValues({ ...this.defaults, ...this.globalSettings, ...(override || {}) });
    this.readSettings();
  }

  readSettings() {
    const controls=this.form.elements;
    const panel=controls.panelGesture.value, zoom=controls.zoomGesture;
    if(zoom.value===panel)zoom.value='pinch';
    for(const option of zoom.options)option.disabled=option.value===panel;
    const lensFree=panel!=='hold'&&zoom.value!=='hold';
    controls.textLens.disabled=!lensFree;
    controls.holdDelay.disabled=lensFree&&controls.textLens.value==='off';
    controls.doubleDelay.disabled=panel!=='double'&&zoom.value!=='double';
    const gesture={tap:'одно касание',double:'двойное касание',hold:'удержание'};
    document.getElementById('gestureSummary').textContent='Панели — '+gesture[panel]+'. Масштаб — '+(gesture[zoom.value]?gesture[zoom.value]+' или ':'')+'жест двумя пальцами.';
    const autoLens=controls.autoLens.value==='on';
    controls.volumeKeys.disabled=autoLens;
    for(const option of controls.volumeKeys.options){
      option.textContent=autoLens?'Листают реплики':option.value==='on'?'Листают страницы':'Выключены';
    }
    if(autoLens){
      document.getElementById('gestureSummary').textContent+=' Автолупа находит мелкие реплики. Громкость − открывает следующую, + возвращает предыдущую. На границе страницы кнопки листают дальше или назад.';
    }else if(!lensFree||controls.textLens.value!=='off'){
      document.getElementById('gestureSummary').textContent+=lensFree?
        ' Удерживайте мелкий текст, чтобы открыть лупу. Внутри окна можно двигать страницу.':
        ' Для лупы освободите жест удержания.';
    }
    if(controls.lensControls.value==='hide'){
      document.getElementById('gestureSummary').textContent+=' Коснитесь лупы, чтобы на время показать кнопки. Касание снаружи закрывает окно.';
    }
    this.settings = Object.fromEntries(
      [...this.form.querySelectorAll('select')].map(field => [field.name, field.value])
    );
    this.root.classList.toggle('bookReader', this.active);
    this.root.dataset.readerPaper = this.settings.paper;
    this.root.dataset.direction = this.settings.direction;
    this.root.dataset.gutter = this.settings.gutter || 'spine';
    this.root.dataset.filter = this.settings.filter || 'none';
    this.root.dataset.hud = this.settings.hud || 'on';
    this.previous.textContent = this.rtl ? '›' : '‹';
    this.next.textContent = this.rtl ? '‹' : '›';
    this.form.querySelectorAll('[data-book-setting]').forEach(control => {
      control.disabled = !this.active;
    });
    window.App?.setVolumeKeys?.((autoLens || this.settings.volumeKeys === 'on') && !this.root.hidden);
  }

  storeSettings() {
    this.readSettings();
    const perTitleBox = document.getElementById('readerPerTitle');
    if (perTitleBox?.checked && this.titleKey) {
      const keys = ['panelGesture','zoomGesture','autoLens','lensControls','textLens','doubleDelay','holdDelay','edgeAction','wideMode','narrowMode','tapWidth', 'mode', 'spread', 'gutter', 'fill', 'direction', 'effect', 'paper', 'filter'];
      const slice = {};
      for (const k of keys) slice[k] = this.settings[k];
      this.titleOverrides[this.titleKey] = slice;
      try { vault.setItem('readerTitleSettings', JSON.stringify(this.titleOverrides)); } catch { storageWarning(); }
      this.globalSettings = { ...this.defaults, ...this.globalSettings, foldCover: this.settings.foldCover, volumeKeys: this.settings.volumeKeys, hud: this.settings.hud };
      try { vault.setItem('readerSettings', JSON.stringify(this.globalSettings)); } catch { storageWarning(); }
    } else {
      if (this.titleKey && this.titleOverrides[this.titleKey]) {
        delete this.titleOverrides[this.titleKey];
        try { vault.setItem('readerTitleSettings', JSON.stringify(this.titleOverrides)); } catch { storageWarning(); }
      }
      this.globalSettings = { ...this.settings };
      try { vault.setItem('readerSettings', JSON.stringify(this.globalSettings)); } catch { storageWarning(); }
    }
  }

  resetZoom() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.pinch = null;
    this.panDrag = null;
    this.strip.style.transform = '';
    this.strip.classList.remove('zoomed');
  }

  applyTransform() {
    if (this.zoom <= 1) {
      this.resetZoom();
      return;
    }
    const { width, height } = this.strip.getBoundingClientRect();
    const baseW = width / this.zoom;
    const baseH = height / this.zoom;
    const maxX = Math.max(0, (baseW * (this.zoom - 1)) / 2);
    const maxY = Math.max(0, (baseH * (this.zoom - 1)) / 2);
    this.panX = Math.max(-maxX, Math.min(maxX, this.panX));
    this.panY = Math.max(-maxY, Math.min(maxY, this.panY));
    this.strip.classList.add('zoomed');
    this.strip.style.transform = `translate3d(${this.panX}px, ${this.panY}px, 0) scale(${this.zoom})`;
  }

  reset() {
    this.stopTurn();
    this.resetZoom();
    this.hideScrubPreview(0);
    this.lastTap=null;
    this.pointers.clear();
    clearTimeout(this.tapTimer);
    this.pointer = null;
    this.pages = [];
    this.groups = [];
    this.index = 0;
    this.render();
  }

  showScrubPreview(index) {
    const preview = document.getElementById('readerScrubPreview');
    const imgEl = document.getElementById('readerScrubImg');
    const label = document.getElementById('readerScrubLabel');
    if (!preview || !label || !this.pages.length) return;
    clearTimeout(this.scrubTimer);
    const clamped = Math.max(0, Math.min(index, this.pages.length - 1));
    label.textContent = (clamped + 1) + ' / ' + this.pages.length;
    const box = this.pages[clamped];
    const pageImg = box?.querySelector('.pageImage');
    if (box?.classList.contains('loaded') && pageImg?.src && imgEl) {
      if (imgEl.src !== pageImg.src) imgEl.src = pageImg.src;
      imgEl.hidden = false;
    } else if (imgEl) {
      imgEl.hidden = true;
    }
    const max = Math.max(1, this.pages.length - 1);
    const ratio = clamped / max;
    const rect = this.range.getBoundingClientRect();
    const frac = this.rtl ? 1 - ratio : ratio;
    const center = rect.width ? rect.left + frac * rect.width : window.innerWidth / 2;
    const clampedX = Math.max(66, Math.min(window.innerWidth - 66, center));
    preview.style.left = Math.round(clampedX) + 'px';
    preview.hidden = false;
  }

  hideScrubPreview(delayMs = 450) {
    clearTimeout(this.scrubTimer);
    const preview = document.getElementById('readerScrubPreview');
    if (!preview) return;
    if (delayMs <= 0) {
      preview.hidden = true;
      return;
    }
    this.scrubTimer = setTimeout(() => { preview.hidden = true; }, delayMs);
  }

  useChapter(pages, page) {
    this.pages = pages;
    this.index = Math.max(0, Math.min(page, pages.length - 1));
    this.render();
  }

  isSpread() {
    const { clientWidth, clientHeight } = this.root;
    return this.settings.spread === 'double' ||
      (this.settings.spread === 'auto' && clientWidth >= 600 && clientWidth >= clientHeight * .82);
  }

  render() {
    this.spread = this.isSpread();
    this.groups = [];
    const visible = [];
    if (this.active) {
      for (let i = 0; i < this.pages.length;) {
        const first = i++;
        const second = this.pages[i];
        const wide = this.pages[first].classList.contains('widePage');
        if (this.spread && !wide && second && !second.classList.contains('widePage')) i++;
        this.groups.push({ first, end: i });
      }
      const groupIndex = this.groups.findIndex(group => group.first <= this.index && this.index < group.end);
      const group = this.groups[groupIndex];
      if (group) {
        visible.push(...this.pages.slice(group.first, group.end));
        visible.forEach(box => box.loadPage());
        for (const neighbor of [
          this.groups[groupIndex + 1],
          this.groups[groupIndex + 2],
          this.groups[groupIndex + 3],
          this.groups[groupIndex - 1]
        ]) {
          if (neighbor) this.pages.slice(neighbor.first, neighbor.end).forEach(box => box.loadPage());
        }
        this.range.max = this.pages.length - 1;
        this.range.value = this.index;
        this.range.setAttribute('aria-valuetext', 'Страница ' + (this.index + 1) + ' из ' + this.pages.length);
        this.number.textContent = (group.end - group.first === 1 ? group.end : (group.first + 1) + '–' + group.end) +
          ' / ' + this.pages.length;
        this.previous.disabled = groupIndex === 0 && document.getElementById('previousChapter').disabled;
        this.next.disabled = groupIndex === this.groups.length - 1 && document.getElementById('nextChapter').disabled;
      }
    }
    for (const box of this.strip.querySelectorAll('.page[data-visible]')) delete box.dataset.visible;
    visible.forEach((box, index) => {
      box.dataset.visible = visible.length === 1 ? 'single' : (index === Number(this.rtl) ? 'left' : 'right');
    });
    if(!this.turn)this.pages.forEach((box,i)=>{
      if(Math.abs(i-this.index)>6)box.unloadPage?.();
    });
    this.strip.dataset.spread = visible.length === 2 ? 'double' : 'single';
    this.root.classList.toggle('hasBookPages', visible.length > 0);
    this.applyFill();
    document.getElementById('readerPageControls').hidden = visible.length === 0;
    window.scheduleCaptions?.();
  }

  // Страница чуть уже половины экрана — по бокам полосы фона. Если до заполнения не хватает до 6%,
  // увеличиваем и подрезаем белые поля сверху и снизу (object-fit: cover); иначе рисунок не режем
  applyFill() {
    const visible = [...this.strip.querySelectorAll('.page[data-visible]')];
    const { width, height } = this.strip.getBoundingClientRect();
    const gap = visible.length === 2 ? parseFloat(getComputedStyle(this.strip).columnGap) || 0 : 0;
    const smart = this.settings.fill === 'smart';
    for (const box of this.strip.querySelectorAll('.page.fillPage')) box.classList.remove('fillPage');
    for (const box of visible) {
      const image = box.querySelector('.pageImage');
      if (!image?.naturalWidth || !width || !height) continue;
      const crop = window.applySmartCropToImage?.(image, smart);
      const effW = crop ? image.naturalWidth * (1 - crop.l - crop.r) : image.naturalWidth;
      const effH = crop ? image.naturalHeight * (1 - crop.t - crop.b) : image.naturalHeight;
      const slot = (width - gap) / visible.length;
      const contain = Math.min(slot / effW, height / effH);
      if (readerFit(slot, height, effW, effH, this.fillLimit) > contain) box.classList.add('fillPage');
    }
  }

  imageChanged() {
    if (this.active && !this.turn) this.render();
  }

  canCurl() {
    return this.settings.effect === 'curl' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  changePage(index) {
    this.resetZoom();
    this.index = index;
    this.render();
    this.onChange('page');
  }

  go(index, animate = false) {
    if (!this.current || this.index === index) return;
    this.stopTurn();
    const direction = Math.sign(index - this.index) * (this.rtl ? -1 : 1);
    const turn = animate && this.canCurl() && this.makeTurn(index, direction, false);
    if (!turn) {
      this.changePage(index);
      return;
    }
    this.turn = turn;
    this.settleTurn(true);
  }

  neighbor(delta) {
    const at = this.groups.findIndex(group => group.first <= this.index && this.index < group.end);
    return this.groups[at + delta];
  }

  step(delta) {
    if (!this.current) return;
    const target = this.neighbor(delta);
    if (target) this.go(target.first, true);
    else this.onChange('chapter', delta);
  }

  pointerDown(event) {
    if (!this.active || !this.current || event.button !== 0 ||
        event.target.closest('button,a')) {
      this.pointer = null;
      return;
    }
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try { this.strip.setPointerCapture(event.pointerId); } catch {}
    if (this.pointers.size === 2) {
      this.cancelTap();
      this.stopTurn();
      this.pointer = null;
      this.panDrag = null;
      const [a, b] = [...this.pointers.values()];
      this.pinch = {
        dist: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)),
        zoom: this.zoom,
        panX: this.panX,
        panY: this.panY,
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2
      };
      return;
    }
    if (!event.isPrimary) return;
    if (this.zoom > 1) {
      this.panDrag = { x: event.clientX, y: event.clientY, panX: this.panX, panY: this.panY, moved: false };
      this.pointer = { x: event.clientX, y: event.clientY, time: performance.now() };
      return;
    }
    if (this.turn) {
      const ending = this.turn.accepted ? this.turn.index : null;
      this.stopTurn();
      if (ending !== null) this.changePage(ending);
    }
    const pointer = { x: event.clientX, y: event.clientY, time: performance.now() };
    if (this.canCurl()) {
      const rect = this.strip.getBoundingClientRect();
      const x = event.clientX - rect.left, y = event.clientY - rect.top;
      const leaf = this.pageLayout(this.index, rect);
      for (const delta of [-1, 1]) {
        const target = this.neighbor(delta);
        if (!target) continue;
        const direction = delta * (this.rtl ? -1 : 1);
        const page = direction > 0 ? leaf.at(-1) : leaf[0];
        if (!page?.height) continue;
        const edge = direction > 0 ? page.x + page.width : page.x;
        const top = Math.abs(y - page.y) < Math.min(72, page.height * .25);
        const bottom = Math.abs(y - page.y - page.height) < Math.min(72, page.height * .25);
        if (Math.abs(x - edge) < Math.min(72, page.width * .26) && (top || bottom)) {
          pointer.turn = this.makeTurn(target.first, direction, top);
          break;
        }
      }
      // не у угла — лист подхватим в pointerMove, когда станет ясно, что это горизонтальный свайп
      if (!pointer.turn) pointer.lazy = { y: event.clientY - rect.top, rect };
    }
    this.pointer = pointer;
  }

  pointerMove(event) {
    if (this.pointers.has(event.pointerId)) {
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (this.pointers.size === 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
      const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
      this.zoom = Math.max(1, Math.min(3.5, this.pinch.zoom * (dist / this.pinch.dist)));
      this.panX = this.pinch.panX + (midX - this.pinch.midX);
      this.panY = this.pinch.panY + (midY - this.pinch.midY);
      this.applyTransform();
      return;
    }
    if (this.panDrag && event.isPrimary) {
      const dx = event.clientX - this.panDrag.x, dy = event.clientY - this.panDrag.y;
      if (Math.hypot(dx, dy) > 4) this.panDrag.moved = true;
      this.panX = this.panDrag.panX + dx;
      this.panY = this.panDrag.panY + dy;
      this.applyTransform();
      return;
    }
    if (!this.pointer || !event.isPrimary) return;
    const pointer = this.pointer;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (!pointer.turn && pointer.lazy) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < 1.2 * Math.abs(dy)) return;
      // свайп влево листает правую страницу за её внешний угол, вправо — левую
      const direction = dx < 0 ? 1 : -1, target = this.neighbor(direction * (this.rtl ? -1 : 1));
      const { y, rect } = pointer.lazy;
      const leaf = this.pageLayout(this.index, rect), page = direction > 0 ? leaf.at(-1) : leaf[0];
      pointer.lazy = null;
      if (!target || !page?.height) return;
      pointer.turn = this.makeTurn(target.first, direction, y < page.y + page.height / 2);
    }
    if (!pointer.turn) return;
    if (!this.turn && Math.hypot(dx, dy) < 6) return;
    const turn = this.turn = pointer.turn;
    const { corner, direction, leaf } = turn;
    const inward = Math.max(.1, Math.min(2 * leaf.width, -direction * dx));
    turn.point = {
      x: corner.x - direction * inward,
      y: corner.y + Math.max(-leaf.height, Math.min(leaf.height, dy))
    };
    this.paintTurn(turn);
  }

  pointerUp(event) {
    this.pointers.delete(event.pointerId);
    if (this.pinch && this.pointers.size < 2) {
      this.pinch = null;
      if (this.zoom < 1.06) this.resetZoom();
      this.pointer = null;
      this.panDrag = null;
      return;
    }
    if (this.panDrag) {
      const moved = this.panDrag.moved;
      this.panDrag = null;
      this.pointer = null;
      if (!moved && event.isPrimary) this.handleTap(event);
      return;
    }
    if (!this.pointer || !event.isPrimary) return;
    const { x, y, time } = this.pointer;
    const dx = event.clientX - x, dy = event.clientY - y;
    this.pointer = null;
    if (this.turn) {
      const inward = -this.turn.direction * dx;
      const quick = performance.now() - time < 260 && inward > 52;
      this.settleTurn(quick || inward > this.turn.leaf.width * .32);
    } else if (Math.abs(dx) > 35 && Math.abs(dx) > 1.25 * Math.abs(dy)) {
      this.step((dx < 0 ? 1 : -1) * (this.rtl ? -1 : 1));
    } else if (Math.hypot(dx, dy) < 12) {
      this.handleTap(event);
    }
  }

  togglePageZoom(x,y){
    if(!this.active){setScrollZoom(scrollZoom>1.05?1:2,x,y);return;}
    if(this.zoom>1){this.resetZoom();return;}
    const rect=this.root.getBoundingClientRect();
    this.zoom = 2.1;
    this.panX=(rect.left+rect.width/2-x)*(this.zoom-1);
    this.panY=(rect.top+rect.height/2-y)*(this.zoom-1);
    this.applyTransform();
  }

  cancelTap(){
    this.lastTap=null;
    clearTimeout(this.tapTimer);
  }

  centerTap(x,y){
    const now=performance.now(),delay=Number(this.settings.doubleDelay)||300;
    const panel=this.settings.panelGesture,zoom=this.settings.zoomGesture;
    clearTimeout(this.tapTimer);
    if(this.lastTap&&now-this.lastTap.time<=delay&&Math.hypot(x-this.lastTap.x,y-this.lastTap.y)<42){
      this.lastTap=null;
      if(panel==='double')this.onChange('chrome');
      else if(zoom==='double')this.togglePageZoom(x,y);
      return;
    }
    this.lastTap={x,y,time:now};
    this.tapTimer=setTimeout(()=>{
      this.lastTap=null;
      if(panel==='tap'&&!this.root.hidden)this.onChange('chrome');
    },delay+5);
  }

  handleTap(event) {
    const bounds=this.root.getBoundingClientRect();
    const hit=(event.clientX-bounds.left)/bounds.width;
    const edge=Number(this.settings.tapWidth||24)/100;
    if(hit>edge&&hit<1-edge)this.centerTap(event.clientX,event.clientY);
    else if(this.zoom<=1&&this.settings.edgeAction!=='off')this.step((hit<=edge?-1:1)*(this.rtl?-1:1));
  }

  pageLayout(index, bounds) {
    const group = this.groups.find(group => group.first <= index && index < group.end);
    if (!group) return [];
    const boxes = this.pages.slice(group.first, group.end);
    if (this.rtl && boxes.length === 2) boxes.reverse();
    const gap = boxes.length === 2 ? parseFloat(getComputedStyle(this.strip).columnGap) || 2 : 0;
    const slot = (bounds.width - gap) / boxes.length;
    return boxes.map((box, i) => {
      const image = box.querySelector('.pageImage');
      const naturalWidth = image?.naturalWidth || 720, naturalHeight = image?.naturalHeight || 1000;
      const fit = readerFit(slot, bounds.height, naturalWidth, naturalHeight, this.fillLimit);
      const width = naturalWidth * fit, height = naturalHeight * fit;
      const inset = boxes.length === 1 ? (slot - width) / 2 : i === 0 ? slot - width : 0;
      return { image, x: i * (slot + gap) + inset, y: (bounds.height - height) / 2, width, height };
    });
  }

  makeTurn(index, direction, top) {
    const bounds = this.strip.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const current = this.pageLayout(this.index, bounds);
    const incoming = this.pageLayout(index, bounds);
    const leaf = direction > 0 ? current.at(-1) : current[0];
    if (!leaf?.image?.complete || !leaf.image.naturalWidth || !leaf.height || !incoming.length) return null;
    const back = direction > 0 ? incoming[0] : incoming.at(-1);
    const corner = { x: direction > 0 ? leaf.x + leaf.width : leaf.x, y: top ? leaf.y : leaf.y + leaf.height };
    return {
      index, direction, corner, point: corner, leaf, back, current, incoming, top,
      width: bounds.width, height: bounds.height,
      color: getComputedStyle(this.root).backgroundColor
    };
  }

  paintTurn(turn) {
    const canvas = this.canvas;
    const { width, height } = turn;
    if (canvas.hidden) {
      const scale = Math.min(devicePixelRatio || 1, 1500 / Math.max(width, height));
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      canvas.hidden = false;
    }
    const context = canvas.getContext('2d');
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    const { leaf, corner, point } = turn;
    const distance = Math.hypot(corner.x - point.x, corner.y - point.y);
    context.fillStyle = turn.color;
    context.fillRect(0, 0, width, height);
    if (turn.current.length === 2 && this.root.dataset.gutter === 'spine') paintReaderGutter(context, turn.current);
    if (distance < 1) {
      turn.current.forEach(page => drawReaderPage(context, page));
      return;
    }
    const nx = (corner.x - point.x) / distance, ny = (corner.y - point.y) / distance;
    const mx = (corner.x + point.x) / 2, my = (corner.y + point.y) / 2;
    const axis = nx * mx + ny * my;
    const corners = [
      [leaf.x, leaf.y], [leaf.x + leaf.width, leaf.y],
      [leaf.x + leaf.width, leaf.y + leaf.height], [leaf.x, leaf.y + leaf.height]
    ];
    const shadowWidth = Math.min(70, 10 + distance * .18);
    turn.incoming.forEach(page => drawReaderPage(context, page));
    turn.current.filter(page => page !== leaf).forEach(page => drawReaderPage(context, page));

    // The crease bisects the original corner and the grabbed corner. Shade both sides of it.
    const stationary = clipReaderLeaf(corners, nx, ny, axis, -1);
    const loose = clipReaderLeaf(corners, nx, ny, axis, 1);
    context.save();
    pathReaderLeaf(context, loose);
    context.clip();
    const shadow = context.createLinearGradient(mx - nx * 4, my - ny * 4, mx + nx * shadowWidth, my + ny * shadowWidth);
    shadow.addColorStop(0, 'rgba(0,0,0,.5)');
    shadow.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = shadow;
    context.fillRect(leaf.x, leaf.y, leaf.width, leaf.height);
    context.restore();

    context.save();
    pathReaderLeaf(context, stationary);
    context.clip();
    drawReaderPage(context, leaf);
    const crease = context.createLinearGradient(mx - nx * shadowWidth, my - ny * shadowWidth, mx, my);
    crease.addColorStop(0, 'rgba(0,0,0,0)');
    crease.addColorStop(1, 'rgba(0,0,0,.28)');
    context.fillStyle = crease;
    context.fillRect(leaf.x, leaf.y, leaf.width, leaf.height);
    context.restore();

    context.save();
    context.transform(1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny, 2 * nx * axis, 2 * ny * axis);
    pathReaderLeaf(context, loose);
    context.fillStyle = { black: '#141518', dark: '#22242b', sepia: '#e2cfa9', light: '#f3e8d6' }[this.settings.paper] || '#22242b';
    context.shadowColor = 'rgba(0,0,0,.5)';
    context.shadowBlur = Math.min(24, shadowWidth);
    context.shadowOffsetY = 4;
    context.fill();
    context.shadowColor = 'transparent';
    context.clip();
    context.save();
    context.translate(2 * leaf.x + leaf.width, 0);
    context.scale(-1, 1);
    drawReaderPage(context, turn.back, leaf);
    context.restore();
    const gloss = context.createLinearGradient(mx, my, mx + nx * shadowWidth, my + ny * shadowWidth);
    gloss.addColorStop(0, 'rgba(32,20,13,.58)');
    gloss.addColorStop(.35, 'rgba(255,247,228,.36)');
    gloss.addColorStop(1, 'rgba(255,247,228,.03)');
    context.fillStyle = gloss;
    context.fillRect(leaf.x, leaf.y, leaf.width, leaf.height);
    context.restore();
  }

  settleTurn(accepted) {
    const turn = this.turn;
    turn.accepted = accepted;
    const from = turn.point;
    const target = accepted ? {
      x: turn.corner.x - turn.direction * turn.leaf.width * 2,
      y: turn.corner.y
    } : turn.corner;
    const isTap = from === turn.corner;
    const started = performance.now();
    const duration = isTap ? 420 : accepted ? 240 : 180;
    const draw = now => {
      if (this.turn !== turn) return;
      const progress = Math.min(1, (now - started) / duration);
      const eased = isTap ? progress * progress * (3 - 2 * progress) : 1 - (1 - progress) ** 3;
      turn.point = {
        x: from.x + (target.x - from.x) * eased,
        y: from.y + (target.y - from.y) * eased + (isTap ? (turn.top ? 1 : -1) *
          Math.sin(progress * Math.PI) * turn.leaf.height * .14 : 0)
      };
      this.paintTurn(turn);
      if (progress < 1) this.turnFrame = requestAnimationFrame(draw);
      else {
        this.stopTurn();
        if (accepted) this.changePage(turn.index);
        else this.render();
      }
    };
    draw(started);
  }

  stopTurn() {
    cancelAnimationFrame(this.turnFrame);
    this.turnFrame = 0;
    this.turn = null;
    this.pointer = null;
    this.canvas.hidden = true;
  }
}

function drawReaderPage(context, source, dest = source) {
  const img = source.image;
  if (!img?.complete || !img.naturalWidth || !dest.height) return;
  const readerEl = document.getElementById('reader');
  const useSmart = readerEl?.querySelector('select[name="fill"]')?.value === 'smart';
  const crop = useSmart ? detectSmartCrop(img) : null;
  if (crop && (crop.t || crop.r || crop.b || crop.l)) {
    const nw = img.naturalWidth, nh = img.naturalHeight;
    context.drawImage(img, nw * crop.l, nh * crop.t, nw * (1 - crop.l - crop.r), nh * (1 - crop.t - crop.b),
      dest.x, dest.y, dest.width, dest.height);
    return;
  }
  context.drawImage(img, dest.x, dest.y, dest.width, dest.height);
}

let smartCropCanvas = null;
function detectSmartCrop(image) {
  if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return null;
  if (image._smartCrop !== undefined) return image._smartCrop;
  try {
    const cw = 96, ch = 128;
    if (!smartCropCanvas) {
      smartCropCanvas = document.createElement('canvas');
      smartCropCanvas.width = cw;
      smartCropCanvas.height = ch;
    }
    const ctx = smartCropCanvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(image, 0, 0, cw, ch);
    const data = ctx.getImageData(0, 0, cw, ch).data;
    const rowBlank = y => {
      let min = 255, max = 0, sum = 0, darkOrEdge = 0;
      const off = y * cw * 4;
      for (let x = 0; x < cw; x++) {
        const i = off + x * 4;
        const l = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
        if (l < min) min = l;
        if (l > max) max = l;
        sum += l;
      }
      const avg = sum / cw;
      for (let x = 0; x < cw; x++) {
        const i = off + x * 4;
        const l = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
        if (Math.abs(l - avg) > 18) darkOrEdge++;
      }
      return (avg > 234 || avg < 22) && darkOrEdge <= cw * 0.04 && (max - min) < 48;
    };
    const colBlank = x => {
      let min = 255, max = 0, sum = 0, darkOrEdge = 0;
      for (let y = 0; y < ch; y++) {
        const i = (y * cw + x) * 4;
        const l = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
        if (l < min) min = l;
        if (l > max) max = l;
        sum += l;
      }
      const avg = sum / ch;
      for (let y = 0; y < ch; y++) {
        const i = (y * cw + x) * 4;
        const l = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
        if (Math.abs(l - avg) > 18) darkOrEdge++;
      }
      return (avg > 234 || avg < 22) && darkOrEdge <= ch * 0.04 && (max - min) < 48;
    };
    const maxY = Math.floor(ch * 0.16), maxX = Math.floor(cw * 0.16);
    let top = 0, bottom = 0, left = 0, right = 0;
    while (top < maxY && rowBlank(top)) top++;
    while (bottom < maxY && rowBlank(ch - 1 - bottom)) bottom++;
    while (left < maxX && colBlank(left)) left++;
    while (right < maxX && colBlank(cw - 1 - right)) right++;
    const pad = 0.008;
    const t = Math.max(0, top / ch - pad);
    const b = Math.max(0, bottom / ch - pad);
    const l = Math.max(0, left / cw - pad);
    const r = Math.max(0, right / cw - pad);
    const res = (t + b + l + r) >= 0.015 ? { t, r, b, l } : { t: 0, r: 0, b: 0, l: 0 };
    image._smartCrop = res;
    return res;
  } catch {
    image._smartCrop = null;
    return null;
  }
}

window.applySmartCropToImage = (img, enabled) => {
  if (!img) return null;
  if (!enabled) {
    img.style.objectViewBox = '';
    delete img.dataset.smartCropped;
    return null;
  }
  const c = detectSmartCrop(img);
  if (c && (c.t || c.r || c.b || c.l)) {
    img.style.objectViewBox = `inset(${(c.t * 100).toFixed(2)}% ${(c.r * 100).toFixed(2)}% ${(c.b * 100).toFixed(2)}% ${(c.l * 100).toFixed(2)}%)`;
    img.dataset.smartCropped = '1';
    return c;
  }
  img.style.objectViewBox = '';
  delete img.dataset.smartCropped;
  return null;
};

function clipReaderLeaf(corners, nx, ny, axis, side) {
  const clipped = [];
  for (let i = 0; i < corners.length; i++) {
    const [x, y] = corners[i], [nextX, nextY] = corners[(i + 1) % corners.length];
    const from = side * (x * nx + y * ny - axis), to = side * (nextX * nx + nextY * ny - axis);
    if (from >= 0) clipped.push([x, y]);
    if ((from < 0) !== (to < 0)) {
      const ratio = from / (from - to);
      clipped.push([x + (nextX - x) * ratio, y + (nextY - y) * ratio]);
    }
  }
  return clipped;
}

function pathReaderLeaf(context, points) {
  context.beginPath();
  if (!points.length) return;
  context.moveTo(...points[0]);
  for (const point of points.slice(1)) context.lineTo(...point);
  context.closePath();
}

// Корешок между страницами разворота — как фон #strip в reader.css, чтобы при листании он не пропадал
function paintReaderGutter(context, pages) {
  const [a, b] = [...pages].sort((x, y) => x.x - y.x);
  const left = a.x + a.width, right = b.x;
  if (right - left < 4) return;
  const gradient = context.createLinearGradient(left, 0, right, 0);
  gradient.addColorStop(0, 'rgba(0,0,0,.55)');
  gradient.addColorStop(.5, 'rgba(255,255,255,.07)');
  gradient.addColorStop(1, 'rgba(0,0,0,.55)');
  context.fillStyle = gradient;
  context.fillRect(left, 0, right - left, context.canvas.height);
}

// Вписать страницу; если до заполнения слота не хватает не больше limit (1.06 = 6%), заполнить (лишнее уходит за край)
function readerFit(slotWidth, slotHeight, naturalWidth, naturalHeight, limit = 1.06) {
  const contain = Math.min(slotWidth / naturalWidth, slotHeight / naturalHeight);
  const cover = Math.max(slotWidth / naturalWidth, slotHeight / naturalHeight);
  return cover / contain <= limit ? cover : contain;
}
