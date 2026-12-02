// User Swipe Plugin - Stable Version
(function() {
    'use strict';
    const PLUGIN_NAME = 'user-swipe';
    console.log(`[${PLUGIN_NAME}] 加载中...`);

    function getContext() {
        try { return SillyTavern.getContext(); } catch { return window.SillyTavern?.getContext?.() || null; }
    }

    function escapeRegExp(s) {
        return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function getCurrentPersonaInfo() {
        const context = getContext();
        const name = context?.name1 || 'User';
        let avatar = context?.user_avatar || 'user-default.png';
        return { name, avatar };
    }

    function parseAvatar(fileUrl) {
        if (!fileUrl) return 'user-default.png';
        const match = String(fileUrl).match(/file=([^&]+)/);
        return match ? match[1] : fileUrl;
    }

    // 1. 极度防错的旧数据迁移
    function migrateUserSwipeData(message) {
        try {
            if (!message.user_swipes) {
                const pInfo = { name: message.name || 'User', avatar: parseAvatar(message.force_avatar) };
                message.user_swipes = {
                    versions: [{
                        text: message.mes || '',
                        personaName: pInfo.name,
                        personaAvatar: pInfo.avatar,
                        reasoning: message.reasoning || '',
                        files: Array.isArray(message.files) ? JSON.parse(JSON.stringify(message.files)) : [],
                        extra: typeof message.extra === 'object' && message.extra !== null ? JSON.parse(JSON.stringify(message.extra)) : {}
                    }],
                    currentIndex: 0
                };
                return;
            }

            const us = message.user_swipes;
            if (!Array.isArray(us.versions) || us.versions.length === 0) {
                us.versions = [{ text: message.mes || '', personaName: 'User', personaAvatar: 'user-default.png', reasoning: '', files: [], extra: {} }];
                us.currentIndex = 0;
                return;
            }

            const defaultPersona = { name: message.name || 'User', avatar: parseAvatar(message.force_avatar) };
            us.versions = us.versions.map(v => {
                if (!v || typeof v !== 'object') v = { text: String(v || '') };
                return {
                    text: v.text || '',
                    personaName: v.personaName || defaultPersona.name,
                    personaAvatar: v.personaAvatar || defaultPersona.avatar,
                    reasoning: v.reasoning || '',
                    files: Array.isArray(v.files) ? v.files : [],
                    extra: typeof v.extra === 'object' && v.extra !== null ? v.extra : {}
                };
            });

            if (typeof us.currentIndex !== 'number' || us.currentIndex < 0 || us.currentIndex >= us.versions.length) {
                us.currentIndex = 0;
            }
        } catch (e) {
            console.error('[UserSwipe] 迁移数据报错:', e);
        }
    }

    // 2. 同步字段
    function syncStandardFields(message) {
        const us = message.user_swipes;
        if (!us || !Array.isArray(us.versions)) return;
        
        message.swipes = us.versions.map(v => v.text);
        message.swipe_id = us.currentIndex;
        
        const current = us.versions[us.currentIndex];
        if (current) {
            message.mes = current.text;
            message.name = current.personaName;
            message.force_avatar = `/thumbnail?type=persona&file=${current.personaAvatar}`;
            message.reasoning = current.reasoning || '';
            message.files = JSON.parse(JSON.stringify(current.files || []));
            if (current.extra) message.extra = JSON.parse(JSON.stringify(current.extra));
        }
    }

    function syncCurrentEdit(message) {
        const us = message?.user_swipes;
        if (!us || !Array.isArray(us.versions)) return;
        const current = us.versions[us.currentIndex];
        if (!current) return;

        if (typeof message.mes === 'string') current.text = message.mes;
        if (message.reasoning !== undefined) current.reasoning = message.reasoning;
        if (Array.isArray(message.files)) current.files = JSON.parse(JSON.stringify(message.files));
        if (message.extra && message.extra.bias !== undefined) {
            if (!current.extra) current.extra = {};
            current.extra.bias = message.extra.bias;
        }
    }

    function updateMessageContent(message, element, newText) {
        message.mes = newText;
        const mesText = element.querySelector('.mes_text');
        if (!mesText) return;
        const context = getContext();
        try {
            if (context?.renderMessageText) mesText.innerHTML = context.renderMessageText(message, newText);
            else if (window.renderMessageText) mesText.innerHTML = window.renderMessageText(message, newText);
            else mesText.textContent = newText;
        } catch(e) { mesText.textContent = newText; }
    }

    function triggerEdit(element) {
        element?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    }

    function getMessageFromElement(element) {
        const context = getContext();
        if (!context?.chat) return null;
        const mesId = element.getAttribute('mesid');
        return mesId ? context.chat[mesId] : null;
    }

    // 3. 使用 ST 1.19+ 最稳定的多按钮弹窗 API
    async function showCustomPopup(title, options) {
        const context = getContext();
        if (context && typeof context.callGenericPopup === 'function') {
            try {
                return await context.callGenericPopup(title, context.POPUP_TYPE.CONFIRM, '', {
                    customButtons: options.map(opt => ({ text: opt.text, result: opt.value }))
                });
            } catch (e) {
                console.error('[UserSwipe] 原生弹窗失败，降级确认框', e);
            }
        }
        // 终极降级
        const res = confirm(title + "\n(确定=" + options[0].text + ", 取消=取消)");
        return res ? options[0].value : 'cancel';
    }

    // 4. 挂载控件
    function addSwipeControls(message, element) {
        if (!message?.is_user || !element) return;
        if (element.querySelector('.user-swipe-left, .user-swipe-right-container')) return;

        migrateUserSwipeData(message);

        const left = document.createElement('span');
        left.className = 'user-swipe-left fa-solid fa-chevron-left interactable';
        left.title = '上一个版本';

        const right = document.createElement('span');
        right.className = 'user-swipe-right fa-solid fa-chevron-right interactable';
        right.title = '下一个/新建';

        const counter = document.createElement('span');
        counter.className = 'user-swipe-counter';

        const rightContainer = document.createElement('div');
        rightContainer.className = 'user-swipe-right-container';
        rightContainer.appendChild(right);
        rightContainer.appendChild(counter);

        element.appendChild(left);
        element.appendChild(rightContainer);

        function updateUI() {
            const count = message.user_swipes.versions.length;
            const idx = message.user_swipes.currentIndex;
            left.style.display = count > 1 ? 'flex' : 'none';
            counter.textContent = `${idx + 1}/${count}`;
        }
        updateUI();

        function setVersion(newIndex) {
            syncCurrentEdit(message);
            const swipes = message.user_swipes;
            const total = swipes.versions.length;
            if (total === 0) return;
            
            newIndex = ((newIndex % total) + total) % total;
            swipes.currentIndex = newIndex;
            syncStandardFields(message);
            
            const headName = element.querySelector('.name_text');
            if (headName) headName.textContent = message.name;
            const avatarImg = element.querySelector('.avatar img');
            if (avatarImg && message.force_avatar) avatarImg.src = message.force_avatar;

            updateMessageContent(message, element, swipes.versions[newIndex].text);
            updateUI();
            getContext()?.saveChat?.();
        }

        left.addEventListener('click', (e) => {
            e.stopPropagation();
            setVersion(message.user_swipes.currentIndex - 1);
        });

        right.addEventListener('click', (e) => {
            e.stopPropagation();
            const swipes = message.user_swipes;
            if (swipes.currentIndex < swipes.versions.length - 1) {
                setVersion(swipes.currentIndex + 1);
            } else {
                triggerCreateSwipe(message, element, false);
            }
        });
    }

    // 5. 注入菜单
    function injectMenuButton(message, element) {
        if (!message?.is_user || !element) return;
        const buttons = element.querySelector('.mes_buttons');
        if (!buttons || buttons.querySelector('.user-swipe-menu-btn')) return;

        const btn = document.createElement('div');
        btn.className = 'mes_button user-swipe-menu-btn fa-solid fa-layer-group interactable';
        btn.title = '创建/复制 Swipe';
        
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            triggerCreateSwipe(message, element, true);
        });
        
        const editBtn = buttons.querySelector('.mes_edit');
        if (editBtn) {
            editBtn.insertAdjacentElement('afterend', btn);
        } else {
            buttons.appendChild(btn);
        }
    }

    async function triggerCreateSwipe(message, element, fromMenu) {
        const us = message.user_swipes;
        if (!us) return;
        const current = us.versions[us.currentIndex];
        const currentPersona = getCurrentPersonaInfo();
        
        const isPersonaChanged = current.personaName !== currentPersona.name || current.personaAvatar !== currentPersona.avatar;
        const title = fromMenu ? '创建新 Swipe' : '是否创建新的 swipe？';
        
        let options = fromMenu ? [
            { text: '空白新建', value: 'blank' },
            { text: '复制当前', value: 'copy' },
            { text: '取消', value: 'cancel' }
        ] : [
            { text: '确定', value: 'blank' },
            { text: '复制', value: 'copy' },
            { text: '取消', value: 'cancel' }
        ];

        const choice = await showCustomPopup(title, options);
        if (!choice || choice === 'cancel') return;

        syncCurrentEdit(message);

        let newText = '';
        if (choice === 'copy') {
            newText = current.text;
            if (!fromMenu && isPersonaChanged && current.personaName !== currentPersona.name) {
                newText = newText.replace(new RegExp(escapeRegExp(current.personaName), 'g'), currentPersona.name);
            }
        }

        const newVersion = {
            text: newText,
            personaName: currentPersona.name,
            personaAvatar: currentPersona.avatar,
            reasoning: choice === 'copy' ? current.reasoning : '',
            files: choice === 'copy' ? JSON.parse(JSON.stringify(current.files || [])) : [],
            extra: choice === 'copy' ? JSON.parse(JSON.stringify(current.extra || {})) : {}
        };

        us.versions.push(newVersion);
        us.currentIndex = us.versions.length - 1;
        syncStandardFields(message);

        const headName = element.querySelector('.name_text');
        if (headName) headName.textContent = message.name;
        const avatarImg = element.querySelector('.avatar img');
        if (avatarImg && message.force_avatar) avatarImg.src = message.force_avatar;

        updateMessageContent(message, element, newText);
        
        const count = us.versions.length;
        const left = element.querySelector('.user-swipe-left');
        const counter = element.querySelector('.user-swipe-counter');
        if (left) left.style.display = count > 1 ? 'flex' : 'none';
        if (counter) counter.textContent = `${us.currentIndex + 1}/${count}`;

        getContext()?.saveChat?.();

        if (choice === 'blank' && !fromMenu) {
            triggerEdit(element);
        }
    }

    function scan() {
        document.querySelectorAll('.mes[is_user="true"]').forEach(el => {
            try {
                const msg = getMessageFromElement(el);
                if (msg) {
                    if (msg.user_swipes) syncCurrentEdit(msg);
                    addSwipeControls(msg, el);
                    injectMenuButton(msg, el);
                }
            } catch (e) {
                console.error('[UserSwipe] 渲染楼层出错:', e);
            }
        });
    }

    const chat = document.getElementById('chat');
    if (chat) {
        new MutationObserver(() => setTimeout(scan, 50)).observe(chat, { childList: true, subtree: true });
    }
    setTimeout(scan, 500);
    setInterval(scan, 2000);
    console.log(`[${PLUGIN_NAME}] 初始化完成`);
})();
