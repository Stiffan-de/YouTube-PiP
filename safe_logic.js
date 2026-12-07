document.addEventListener('DOMContentLoaded', () => {
    const defaults = {
        openInSameTab: false,
        buttonPosition: 'before-fullscreen',
        autoPipOnTabSwitch: false,
        doubleClickPip: false,
        hotkeyPip: { alt: true, ctrl: false, shift: false, meta: false, key: 'j' },
        hotkeyFs:  { alt: true, ctrl: false, shift: false, meta: false, key: 'k' }
    };

    // Загрузка текущих настроек
    chrome.storage.local.get(['pip_settings_v3'], (result) => {
        const settings = result.pip_settings_v3 || {};
        const current = { ...defaults, ...settings };

        document.getElementById('sameTab').checked = current.openInSameTab;
        document.getElementById('autoPip').checked = current.autoPipOnTabSwitch;
        document.getElementById('doubleClick').checked = current.doubleClickPip;
        document.getElementById('position').value = current.buttonPosition;
        
        updateHotkeyInput('hotkeyPip', current.hotkeyPip);
        updateHotkeyInput('hotkeyFs', current.hotkeyFs);
    });

    // Вспомогательная функция для отображения хоткея
        function updateHotkeyInput(id, hk) {
        const input = document.getElementById(id);
        const parts = [];
        if (hk.ctrl) parts.push('Ctrl');
        if (hk.alt) parts.push('Alt');
        if (hk.shift) parts.push('Shift');
        if (hk.meta) parts.push('Meta');
        
        // Отображаем латинскую букву, даже если нажали русскую
        let displayKey = (hk.key || '').toUpperCase();
        if (hk.code && hk.code.startsWith('Key')) {
            displayKey = hk.code.replace('Key', '').toUpperCase();
        } else if (hk.code && hk.code.startsWith('Digit')) {
            displayKey = hk.code.replace('Digit', '');
        }
        
        parts.push(displayKey);
        input.value = parts.join('+');
        input.dataset.hotkey = JSON.stringify(hk);
    }

    function setupHotkeyRecording(inputId) {
        const input = document.getElementById(inputId);
        
        input.addEventListener('keydown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            
            if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;

            const hk = {
                alt: e.altKey,
                ctrl: e.ctrlKey,
                shift: e.shiftKey,
                meta: e.metaKey,
                key: e.key.toLowerCase(),
                code: e.code // <--- Сохраняем физический код клавиши (например, KeyJ)
            };
            
            updateHotkeyInput(inputId, hk);
        });
    }

    // Запись нового хоткея при нажатии клавиш
    function setupHotkeyRecording(inputId) {
        const input = document.getElementById(inputId);
        
        input.addEventListener('keydown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            
            if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;

            const hk = {
                alt: e.altKey,
                ctrl: e.ctrlKey,
                shift: e.shiftKey,
                meta: e.metaKey,
                key: e.key.toLowerCase()
            };
            
            updateHotkeyInput(inputId, hk);
        });
    }

    setupHotkeyRecording('hotkeyPip');
    setupHotkeyRecording('hotkeyFs');

    // Сохранение настроек
    document.getElementById('saveBtn').addEventListener('click', () => {
        const newSettings = {
            openInSameTab: document.getElementById('sameTab').checked,
            autoPipOnTabSwitch: document.getElementById('autoPip').checked,
            doubleClickPip: document.getElementById('doubleClick').checked,
            buttonPosition: document.getElementById('position').value,
            hotkeyPip: JSON.parse(document.getElementById('hotkeyPip').dataset.hotkey),
            hotkeyFs: JSON.parse(document.getElementById('hotkeyFs').dataset.hotkey)
        };

        chrome.storage.local.set({ 'pip_settings_v3': newSettings }, () => {
            // Отправляем сообщение на открытые вкладки YouTube, чтобы они применили настройки
            chrome.tabs.query({ url: "*://*.youtube.com/*" }, (tabs) => {
                tabs.forEach(tab => {
                    chrome.tabs.sendMessage(tab.id, { type: 'reload_settings' }).catch(() => {});
                });
            });
            
            const btn = document.getElementById('saveBtn');
            btn.textContent = 'Сохранено!';
            btn.style.backgroundColor = '#008000';
            setTimeout(() => {
                btn.textContent = 'Сохранить и применить';
                btn.style.backgroundColor = '#ff0000';
            }, 1500);
        });
    });
});