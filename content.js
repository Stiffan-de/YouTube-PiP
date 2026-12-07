(function () {
  'use strict';

  const CONFIG = {
    VERSION: '3.0.0',
    BUTTON_ID: 'tm-pip-btn-force',
    BUTTON_CLASS: 'tm-pip-player-button',
    FS_BUTTON_ID: 'tm-pip-fs-btn',
    FS_BUTTON_CLASS: 'tm-pip-fs-button',
    STYLE_ID: 'tm-pip-player-style-v30',
    SETTINGS_KEY: 'pip_settings_v3',
    DEFAULT_SETTINGS: {
      openInSameTab: false,
      buttonPosition: 'before-fullscreen',
      autoPipOnTabSwitch: false,
      doubleClickPip: false,
      hotkeyPip: { alt: true, ctrl: false, shift: false, meta: false, key: 'j' },
      hotkeyFs:  { alt: true, ctrl: false, shift: false, meta: false, key: 'k' }
    }
  };

  const Settings = {
    data: { ...CONFIG.DEFAULT_SETTINGS },

    load(callback) {
      chrome.storage.local.get([CONFIG.SETTINGS_KEY], (result) => {
        if (result[CONFIG.SETTINGS_KEY]) {
          this.data = { ...CONFIG.DEFAULT_SETTINGS, ...result[CONFIG.SETTINGS_KEY] };
        }
        if (!this.data.hotkeyPip || !this.data.hotkeyPip.key) this.data.hotkeyPip = { ...CONFIG.DEFAULT_SETTINGS.hotkeyPip };
        if (!this.data.hotkeyFs  || !this.data.hotkeyFs.key)  this.data.hotkeyFs  = { ...CONFIG.DEFAULT_SETTINGS.hotkeyFs };
        if (callback) callback();
      });
    },

    save() {
      const obj = {};
      obj[CONFIG.SETTINGS_KEY] = this.data;
      chrome.storage.local.set(obj);
    }
  };

  const State = {
    injected: false,
    fsInjected: false,
    observer: null,
    nativePipDetected: false,
    lastErrorAt: 0
  };

  const Utils = {
    getVideo() {
      return document.querySelector('#movie_player video.html5-main-video') ||
        document.querySelector('#movie_player video') ||
        document.querySelector('video');
    },
    getPlayer() {
      return document.querySelector('#movie_player') ||
        document.querySelector('.html5-video-player');
    },
    isEditableElement(el) {
      if (!el) return false;
      const tag = (el.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || el.isContentEditable;
    },
    createSvgPip(active = false) {
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');

      const rect1 = document.createElementNS(svgNS, 'rect');
      rect1.setAttribute('x', '3');
      rect1.setAttribute('y', '5');
      rect1.setAttribute('width', '18');
      rect1.setAttribute('height', '14');
      rect1.setAttribute('rx', '1.5');
      if (active) rect1.setAttribute('stroke-dasharray', '3 2');

      const rect2 = document.createElementNS(svgNS, 'rect');
      rect2.setAttribute('x', '12.5');
      rect2.setAttribute('y', '11');
      rect2.setAttribute('width', '6');
      rect2.setAttribute('height', '4.5');
      rect2.setAttribute('rx', '0.6');
      if (active) rect2.setAttribute('fill', 'currentColor');

      svg.appendChild(rect1);
      svg.appendChild(rect2);
      return svg;
    },
    createSvgFullscreen() {
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');

      const paths = [{ d: 'M4 9V4h5' }, { d: 'M20 9V4h-5' }, { d: 'M4 15v5h5' }, { d: 'M20 15v5h-5' }];
      paths.forEach(({ d }) => {
        const path = document.createElementNS(svgNS, 'path');
        path.setAttribute('d', d);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke-width', '2');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(path);
      });
      return svg;
    },
    formatHotkey(hk) {
      const parts = [];
      if (hk.ctrl) parts.push('Ctrl');
      if (hk.alt) parts.push('Alt');
      if (hk.shift) parts.push('Shift');
      if (hk.meta) parts.push('Meta');
      parts.push((hk.key || '').toUpperCase());
      return parts.join('+');
    },
    showToast(text) {
      let stack = document.getElementById('tm-pip-toast-stack');
      if (!stack) {
        stack = document.createElement('div');
        stack.id = 'tm-pip-toast-stack';
        stack.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:8px;align-items:center;z-index:999999;pointer-events:none;';
        document.body.appendChild(stack);
      }
      const toast = document.createElement('div');
      toast.textContent = text;
      toast.style.cssText = 'background:rgba(0,0,0,0.88);color:#fff;padding:10px 18px;border-radius:8px;font-family:sans-serif;font-size:14px;box-shadow:0 4px 12px rgba(0,0,0,0.5);transition:opacity 0.3s, transform 0.3s;';
      stack.appendChild(toast);
      setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translateY(6px)'; }, 2600);
      setTimeout(() => toast.remove(), 3000);
    }
  };

  const ErrorHandler = {
    handle(context, err) {
      const now = Date.now();
      if (now - State.lastErrorAt < 800) return;
      State.lastErrorAt = now;
      console.error(`[YouTube PiP] ${context}:`, err);
      const msg = (err && err.message) ? err.message : 'unknown error';
      if (context === 'PiP') {
        if (/NotAllowedError/.test(err && err.name)) Utils.showToast('⚠️ PiP blocked. Click on the page and try again.');
        else Utils.showToast('❌ PiP: ' + msg);
      } else if (context === 'Fullscreen') {
        Utils.showToast('❌ Fullscreen: ' + msg);
      }
    }
  };

  const Compat = {
    async exitPiP() {
      if (document.pictureInPictureElement) {
        try { await document.exitPictureInPicture(); } catch (e) {}
      }
    },
    async requestFullscreen(el) {
      const fn = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
      if (!fn) throw new Error('Fullscreen API is not available');
      return await fn.call(el);
    }
  };

  const Styles = {
    inject() {
      if (document.getElementById(CONFIG.STYLE_ID)) return;
      const style = document.createElement('style');
      style.id = CONFIG.STYLE_ID;
      style.textContent = `
        #${CONFIG.BUTTON_ID}, .${CONFIG.BUTTON_CLASS},
        #${CONFIG.FS_BUTTON_ID}, .${CONFIG.FS_BUTTON_CLASS} {
          width: 48px !important;
          height: 48px !important;
          min-width: 48px !important;
          display: inline-flex !important;
          justify-content: center !important;
          align-items: center !important;
          padding: 0 !important;
          margin: 0 2px !important;
          border: none !important;
          outline: none !important;
          background: transparent !important;
          color: currentColor !important;
          cursor: pointer !important;
          z-index: 99999 !important;
          flex-shrink: 0 !important;
          position: relative !important;
        }
        #${CONFIG.BUTTON_ID}:hover, .${CONFIG.BUTTON_CLASS}:hover,
        #${CONFIG.FS_BUTTON_ID}:hover, .${CONFIG.FS_BUTTON_CLASS}:hover {
          background: rgba(128, 128, 128, 0.2) !important;
        }
        #${CONFIG.BUTTON_ID} svg, .${CONFIG.BUTTON_CLASS} svg,
        #${CONFIG.FS_BUTTON_ID} svg, .${CONFIG.FS_BUTTON_CLASS} svg {
          width: 24px !important;
          height: 24px !important;
          fill: none !important;
          stroke: currentColor !important;
          stroke-width: 2 !important;
          stroke-linecap: round !important;
          stroke-linejoin: round !important;
          pointer-events: none !important;
        }
        .ytp-delhi-modern #${CONFIG.BUTTON_ID},
        .ytp-delhi-modern .${CONFIG.BUTTON_CLASS},
        .ytp-delhi-modern #${CONFIG.FS_BUTTON_ID},
        .ytp-delhi-modern .${CONFIG.FS_BUTTON_CLASS} {
          width: 40px !important;
          height: 40px !important;
          min-width: 40px !important;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }
  };

  const PiP = {
    async toggle(event) {
      if (event) {
        event.preventDefault();
        event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      }
      try {
        const video = Utils.getVideo();
        if (!video) return;

        if (!document.pictureInPictureEnabled) {
          Utils.showToast('❌ Picture-in-Picture is not supported.');
          return;
        }

        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          if (video.paused) await video.play().catch(() => {});
          await video.requestPictureInPicture();
        }
      } catch (err) {
        ErrorHandler.handle('PiP', err);
      }
    },
    isActive() { return !!document.pictureInPictureElement; }
  };

  const Fullscreen = {
    async enter(event) {
      if (event) {
        event.preventDefault();
        event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      }
      try {
        await Compat.exitPiP();
        const player = Utils.getPlayer();
        if (!player) return;
        await Compat.requestFullscreen(player);
      } catch (err) {
        ErrorHandler.handle('Fullscreen', err);
      }
    }
  };

  const NativeButton = {
    find(controls) {
      const selectors = [
        '.ytp-pip-button',
        'button[aria-label*="mini" i]',
        'button[aria-label*="picture" i]',
        'button[aria-label*="picture-in-picture" i]',
        'button[data-tooltip-target-id*="pip" i]'
      ];
      for (const sel of selectors) {
        const el = controls.querySelector(sel);
        if (el) return el;
      }
      return null;
    },
    adopt(nativeBtn) {
      if (!nativeBtn || State.nativePipDetected) return;
      State.nativePipDetected = true;
      console.log('[YouTube PiP] Native PiP button detected. Skipping injection.');
    }
  };

  const Button = {
    _bindPointer(btn, action) {
      let startX, startY, isDragging = false;

      btn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        startX = e.clientX; startY = e.clientY; isDragging = false;
      }, true);

      btn.addEventListener('pointermove', (e) => {
        if (startX !== undefined && startY !== undefined) {
          if (Math.abs(e.clientX - startX) > 5 || Math.abs(e.clientY - startY) > 5) isDragging = true;
        }
      }, true);

      btn.addEventListener('pointerup', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (!isDragging) action();
        startX = startY = undefined; isDragging = false;
      }, true);

      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
    },

    createPip() {
      const btn = document.createElement('button');
      btn.id = CONFIG.BUTTON_ID;
      btn.type = 'button';
      btn.className = `ytp-button ${CONFIG.BUTTON_CLASS}`;
      btn.setAttribute('aria-label', 'Picture-in-Picture');
      btn.setAttribute('title', `PiP — ${Utils.formatHotkey(Settings.data.hotkeyPip)}`);
      btn.appendChild(Utils.createSvgPip(PiP.isActive()));
      this._bindPointer(btn, () => PiP.toggle());
      return btn;
    },

    createFullscreen() {
      const btn = document.createElement('button');
      btn.id = CONFIG.FS_BUTTON_ID;
      btn.type = 'button';
      btn.className = `ytp-button ${CONFIG.FS_BUTTON_CLASS}`;
      btn.setAttribute('aria-label', 'Fullscreen');
      btn.setAttribute('title', `Fullscreen — ${Utils.formatHotkey(Settings.data.hotkeyFs)}`);
      btn.appendChild(Utils.createSvgFullscreen());
      this._bindPointer(btn, () => Fullscreen.enter());
      return btn;
    },

    refreshPipIcon() {
      const btn = document.getElementById(CONFIG.BUTTON_ID);
      if (!btn) return;
      btn.innerHTML = '';
      btn.appendChild(Utils.createSvgPip(PiP.isActive()));
    }
  };

  const Injector = {
    findControls() {
      const candidates = [
        '.ytp-right-controls-right',
        '.ytp-right-controls',
        '#movie_player .ytp-right-controls-right',
        '#movie_player .ytp-right-controls',
        '.ytp-chrome-controls .ytp-right-controls',
        '.ytp-chrome-bottom .ytp-right-controls'
      ];
      for (const sel of candidates) {
        const el = document.querySelector(sel);
        if (el) return el;
      }
      return null;
    },
    findFullscreenButton(controls) {
      return controls.querySelector('.ytp-fullscreen-button') ||
        controls.querySelector('button[aria-label*="full" i]') ||
        controls.querySelector('button[title*="full" i]');
    },
    injectPipButton() {
      Styles.inject();
      const controls = this.findControls();
      if (!controls) return false;

      const native = NativeButton.find(controls);
      if (native) {
        NativeButton.adopt(native);
        return true;
      }

      if (document.getElementById(CONFIG.BUTTON_ID)) return true;

      document.querySelectorAll(`.${CONFIG.BUTTON_CLASS}`).forEach(el => {
        if (el.id !== CONFIG.BUTTON_ID) el.remove();
      });

      const btn = Button.createPip();
      const fsBtn = this.findFullscreenButton(controls);
      const pos = Settings.data.buttonPosition;

      if (pos === 'start') {
        controls.insertBefore(btn, controls.firstChild);
      } else if (pos === 'after-fullscreen' && fsBtn) {
        controls.insertBefore(btn, fsBtn.nextSibling);
      } else if (fsBtn) {
        controls.insertBefore(btn, fsBtn);
      } else {
        controls.appendChild(btn);
      }

      State.injected = true;
      return true;
    },
    injectFullscreenButton() {
      Styles.inject();
      if (document.getElementById(CONFIG.FS_BUTTON_ID)) return true;
      const controls = this.findControls();
      if (!controls) return false;

      const btn = Button.createFullscreen();
      const pipBtn = document.getElementById(CONFIG.BUTTON_ID);
      if (pipBtn && pipBtn.parentNode === controls) {
        controls.insertBefore(btn, pipBtn.nextSibling);
      } else {
        const fsBtn = this.findFullscreenButton(controls);
        if (fsBtn) controls.insertBefore(btn, fsBtn);
        else controls.appendChild(btn);
      }
      State.fsInjected = true;
      return true;
    },
    removeFullscreenButton() {
      const btn = document.getElementById(CONFIG.FS_BUTTON_ID);
      if (btn) btn.remove();
      State.fsInjected = false;
    },
    updateButtons() {
      Button.refreshPipIcon();
      if (PiP.isActive()) {
        if (!document.getElementById(CONFIG.FS_BUTTON_ID)) this.injectFullscreenButton();
      } else {
        this.removeFullscreenButton();
      }
    },
    startWatching() {
      document.addEventListener('yt-navigate-finish', () => {
        setTimeout(() => { this.injectPipButton(); this.updateButtons(); }, 400);
        setTimeout(() => { this.injectPipButton(); this.updateButtons(); }, 1500);
      });

      if (State.observer) State.observer.disconnect();

      const player = Utils.getPlayer() || document.body;
      let isUpdating = false;
      
      State.observer = new MutationObserver(() => {
        if (isUpdating) return;
        isUpdating = true;
        
        requestAnimationFrame(() => {
            if (!document.getElementById(CONFIG.BUTTON_ID) && !State.nativePipDetected) {
                this.injectPipButton();
            }
            this.updateButtons();
            isUpdating = false;
        });
      });
      
      State.observer.observe(player, { childList: true, subtree: true });

      const video = Utils.getVideo();
      if (video) {
        video.addEventListener('enterpictureinpicture', () => this.updateButtons());
        video.addEventListener('leavepictureinpicture', () => this.updateButtons());
      }
    }
  };

    const Hotkey = {
    matches(e, hk) {
      // Проверяем модификаторы
      const modsMatch = e.altKey === hk.alt && e.ctrlKey === hk.ctrl &&
        e.shiftKey === hk.shift && e.metaKey === hk.meta;
      
      if (!modsMatch) return false;

      if (hk.code) {
        return e.code === hk.code;
      }
      return (e.key || '').toLowerCase() === hk.key;
    },
    register() {
      document.addEventListener('keydown', (e) => {
        if (Utils.isEditableElement(document.activeElement)) return;

        if (this.matches(e, Settings.data.hotkeyPip)) {
          e.preventDefault(); e.stopPropagation();
          PiP.toggle();
          return;
        }
        if (this.matches(e, Settings.data.hotkeyFs)) {
          e.preventDefault(); e.stopPropagation();
          Fullscreen.enter();
        }
      }, true);
    }
  };

  const DoubleClick = {
    init() {
      if (!Settings.data.doubleClickPip) return;
      const player = Utils.getPlayer();
      if (!player) return;
      player.addEventListener('dblclick', (e) => {
        if (e.target.closest('.ytp-chrome-bottom, .ytp-chrome-top')) return;
        e.preventDefault();
        e.stopPropagation();
        PiP.toggle();
      }, true);
    }
  };

  const AutoPiP = {
    init() {
      if (!Settings.data.autoPipOnTabSwitch) return;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && !PiP.isActive()) {
          const video = Utils.getVideo();
          if (video && !video.paused) PiP.toggle();
        }
      });
    }
  };

  const SameTab = {
    init() {
      if (!Settings.data.openInSameTab) return;

      const originalOpen = window.open;
      window.open = function(url, name, features) {
        if (url && typeof url === 'string' && !url.includes('youtube.com/redirect')) {
          window.location.href = url;
          return null;
        }
        return originalOpen.apply(this, arguments);
      };

      document.addEventListener('click', (e) => {
        const a = e.target.closest('a');
        if (a && a.target === '_blank' && a.href && !a.href.includes('youtube.com/redirect')) {
          e.preventDefault();
          window.location.href = a.href;
        }
      }, true);
    }
  };

  function init() {
    Settings.load(() => {
      Hotkey.register();
      Injector.injectPipButton();
      Injector.startWatching();
      SameTab.init();
      DoubleClick.init();
      AutoPiP.init();
    });

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (request.type === 'reload_settings') {
        Settings.load(() => {
          document.getElementById(CONFIG.BUTTON_ID)?.remove();
          document.getElementById(CONFIG.FS_BUTTON_ID)?.remove();
          State.nativePipDetected = false; 
          
          Injector.injectPipButton();
          Injector.updateButtons();
        });
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();