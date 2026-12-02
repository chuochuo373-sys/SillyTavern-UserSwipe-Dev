// User Swipe Plugin - Ultimate Version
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
        // 从当前上下文中获取头像文件名，如果没有则提供默认值
        let avatar = context?.user_avatar || 'user-default.png';
        return { name, avatar };
    }

    function parseAvatar(fileUrl) {
        if (!fileUrl) return 'user-default.png';
        const match = fileUrl.match(/file=([^&]+)/);
        return match ? match[1] : fileUrl;
    }

    // 1. 迁移旧数据
    function migrateUserSwipeData(message) {
        if (!message.user_swipes) {
            // 完全初始化
            const pInfo = { name: message.name || 'User', avatar: parseAvatar(message.force_avatar) };
            message.user_swipes = {
                versions: [{
                    text: message.mes || '',
                    personaName: pInfo.name,
                    personaAvatar: pInfo.avatar,
                    reasoning: message.reasoning || '',
                    files: message.files ? JSON.parse(JSON.stringify(message.files)) : [],
                    extra: message.extra ? JSON.parse(JSON.stringify(message.extra)) : {}
                }],
                currentIndex: 0
            };
            return;
        }

        const us = message.user_swipes;
        if (!us.versions) us.versions = [];
        if (us.versions.length === 0) {
            us.versions.push({ text: '', personaName: 'User', personaAvatar: 'user-default.png' });
            us.currentIndex = 0;
        }

        // 兼容旧版的字符串数组或没有元数据的对象
        let needSync = false;
        const defaultPersona = { name: message.name || 'User', avatar: parseAvatar(message.force_avatar) };

        us.versions = us.versions.map(v => {
            if (typeof v === 'string') {
                needSync = true;
                return {
                    text: v,
                    personaName: defaultPersona.name,
                    personaAvatar: defaultPersona.avatar,
                    reasoning: '',
                    files: [],
                    extra: {}
                };
            }
            // 补齐缺失字段
            let changed = false;
            if (v.personaName === undefined) { v.personaName = defaultPersona.name; changed = true; }
            if (v.personaAvatar === undefined) { v.personaAvatar = defaultPersona.avatar; changed = true; }
            if (v.reasoning === undefined) { v.reasoning = ''; changed = true; }
            if (v.files === undefined) { v.files = []; changed = true; }
            if (v.extra === undefined) { v.extra = {}; changed = true; }
            if (changed) needSync = true;
            return v;
        });

        if (typeof us.currentIndex !== 'number' || us.currentIndex < 0 || us.currentIndex >= us.versions.length) {
            us.currentIndex = 0;
            needSync = true;
        }

        if (needSync) getContext()?.saveChat?.();
    }

    // 2. 同步到 ST 标准字段
    function syncStandardFields(message) {
        const us = message.user_swipes;
        if (!us || !Array.isArray(us.versions)) return;
        
        // 只同步文本给 swipes，保持兼容性
        message.swipes = us.versions.map(v => v.text);
        message.swipe_id = us.currentIndex;
        
        const current = us.versions[us.currentIndex];
        if (current) {
            message.mes = current.text;
            message.name = current.personaName;
            message.force_avatar = `/thumbnail?type=persona&file=${current.personaAvatar}`;
            
            // 同步元数据
            message.reasoning = current.reasoning || '';
            message.files = current.files ? JSON.parse(JSON.stringify(current.files)) : [];
            if (current.extra) {
                message.extra = JSON.parse(JSON.stringify(current.extra));
            }
        }
    }

    // 3. 同步当前编辑内容
    function syncCurrentEdit(message) {
        const us = message?.user_swipes;
        if (!us || !Array.isArray(us.versions)) return;
        const current = us.versions[us.currentIndex];
        if (!current) return;

        let changed = false;
        if (typeof message.mes === 'string' && current.text !== message.mes) {
            current.text = message.mes;
            changed = true;
        }
        if (message.reasoning !== undefined && current.reasoning !== message.reasoning) {
            current.reasoning = message.reasoning;
            changed = true;
        }
        // 附件和extra通常变化较少，但在编辑界面可能被修改，一并同步
        if (message.files) {
            const currentFilesStr = JSON.stringify(current.files);
            const msgFilesStr = JSON.stringify(message.files);
            if (currentFilesStr !== msgFilesStr) {
                current.files = JSON.parse(msgFilesStr);
                changed = true;
            }
        }
        if (message.extra) {
            // extra 包含很多 ST 内部变量，只同步关键的
            if (message.extra.bias !== current.extra?.bias) {
                if (!current.extra) current.extra = {};
                current.extra.bias = message.extra.bias;
                changed = true;
            }
        }
        if (changed) getContext()?.saveChat?.();
    }

    // 4. 更新渲染
    function updateMessageContent(message, element, newText) {
        message.mes = newText;
        const mesText = element.querySelector('.mes_text');
        if (!mesText) return;
        const context = getContext();
        if (context?.renderMessageText) mesText.innerHTML = context.renderMessageText(message, newText);
        else if (window.renderMessageText) mesText.innerHTML = window.renderMessageText(message, newText);
        else mesText.textContent = newText;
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

    // 5. 调用原生多按钮弹窗
    async function showCustomPopup(title, options) {
        const context = getContext();
        if (!context?.Popup) {
            // 降级到原生 confirm
            const res = confirm(title + "\n(确定=第一个按钮, 取消=取消)");
            return res ? options[0].value : null;
        }
        // ST 原生 Popup 支持多按钮数组
        return new Promise((resolve) => {
            context.Popup.show({
                type: 'confirm',
                title: title,
                customButtons: options.map(opt => ({
                    text: opt.text,
                    result: opt.value,
                    class: opt.class || 'popup-button-ok'
                })),
                onClose: (result) => resolve(result)
            });
        });
    }

    // 6. 添加 UI 控件与交互
    function addSwipeControls(message, element) {
        if (!message?.is_user || !element) return;
        if (element.querySelector('.user-swipe-left, .user-swipe-right-container')) return;

        migrateUserSwipeData(message);

        // 创建左右按钮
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
            left.style.display = count > 1 ? 'flex' : 'none'; // 保持原逻辑，单版本不显示左箭头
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
            
            // 重新渲染楼层头和正文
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
                // 最后一条，点击新建
                triggerCreateSwipe(message, element, false);
            }
        });

        // 拦截删除按钮 (如果存在)
        const deleteBtn = element.querySelector('.mes_delete');
        if (deleteBtn && !deleteBtn.dataset.intercepted) {
            deleteBtn.dataset.intercepted = 'true';
            deleteBtn.addEventListener('click', async (e) => {
                const count = message.user_swipes.versions.length;
                if (count > 1 && !element.classList.contains('editing')) {
                    // 原生删除逻辑拦截
                    e.stopPropagation();
                    e.preventDefault();
                    
                    const choice = await showCustomPopup('确定删除这条消息吗？', [
                        { text: '删除当前Swipe', value: 'current', class: 'popup-button-cancel' },
                        { text: '删除整层楼', value: 'all', class: 'popup-button-cancel' },
                        { text: '取消', value: 'cancel', class: 'popup-button-ok' }
                    ]);
                    
                    if (choice === 'current') {
                        syncCurrentEdit(message);
                        message.user_swipes.versions.splice(message.user_swipes.currentIndex, 1);
                        message.user_swipes.currentIndex = Math.max(0, message.user_swipes.currentIndex - 1);
                        syncStandardFields(message);
                        // 强制重载页面或者局部刷新，这里简单处理为重新扫描
                        element.remove();
                        setTimeout(scan, 50);
                        getContext()?.saveChat?.();
                    } else if (choice === 'all') {
                        // 放行原生删除
                        deleteBtn.dataset.intercepted = 'false';
                        deleteBtn.click();
                    }
                }
            }, true);
        }
    }

    // 7. 注入操作菜单按钮
    function injectMenuButton(message, element) {
        if (!message?.is_user || !element) return;
        const buttons = element.querySelector('.mes_buttons');
        if (!buttons || buttons.querySelector('.user-swipe-menu-btn')) return;

        const btn = document.createElement('div');
        btn.className = 'mes_button user-swipe-menu-btn fa-solid fa-layer-group interactable';
        btn.title = '创建/复制 Swipe';
        
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            triggerCreateSwipe(message, element, true);
        });
        
        // 插入到小铅笔（编辑）图标后面
        const editBtn = buttons.querySelector('.mes_edit');
        if (editBtn) {
            editBtn.insertAdjacentElement('afterend', btn);
        } else {
            buttons.appendChild(btn);
        }
    }

    // 8. 新建/复制的通用逻辑
    async function triggerCreateSwipe(message, element, fromMenu) {
        const us = message.user_swipes;
        const current = us.versions[us.currentIndex];
        const currentPersona = getCurrentPersonaInfo();
        
        const isPersonaChanged = current.personaName !== currentPersona.name || current.personaAvatar !== currentPersona.avatar;
        const title = fromMenu ? '创建新 Swipe' : '是否创建新的 swipe？';
        
        let options = [];
        if (fromMenu) {
            options = [
                { text: '空白新建', value: 'blank' },
                { text: '复制当前', value: 'copy' },
                { text: '取消', value: 'cancel', class: 'popup-button-cancel' }
            ];
        } else {
            // 点击 > 的逻辑
            options = [
                { text: '确定', value: 'blank' },
                { text: '复制', value: 'copy' },
                { text: '取消', value: 'cancel', class: 'popup-button-cancel' }
            ];
        }

        const choice = await showCustomPopup(title, options);
        if (!choice || choice === 'cancel') return;

        syncCurrentEdit(message);

        let newText = '';
        if (choice === 'copy') {
            newText = current.text;
            // 如果是从 > 触发，且人设变了，自动替换名字
            if (!fromMenu && isPersonaChanged && current.personaName !== currentPersona.name) {
                newText = newText.replace(new RegExp(escapeRegExp(current.personaName), 'g'), currentPersona.name);
            }
        } else if (choice === 'blank') {
            newText = ''; // 空白
        }

        // 创建新版本，继承文件、思维链等元数据（如果复制的话，或者按你的要求默认继承再修改）
        const newVersion = {
            text: newText,
            personaName: currentPersona.name,
            personaAvatar: currentPersona.avatar,
            reasoning: choice === 'copy' ? current.reasoning : '',
            files: choice === 'copy' ? JSON.parse(JSON.stringify(current.files)) : [],
            extra: choice === 'copy' ? JSON.parse(JSON.stringify(current.extra)) : {}
        };
        if (!newVersion.extra) newVersion.extra = {};

        us.versions.push(newVersion);
        us.currentIndex = us.versions.length - 1;
        syncStandardFields(message);

        // 渲染更新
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

        // 如果是空白新建，自动进入编辑
        if (choice === 'blank' && !fromMenu) {
            triggerEdit(element);
        }
    }

    // 9. 周期性扫描与挂载
    function scan() {
        document.querySelectorAll('.mes[is_user="true"]').forEach(el => {
            const msg = getMessageFromElement(el);
            if (msg) {
                if (msg.user_swipes) syncCurrentEdit(msg);
                addSwipeControls(msg, el);
                injectMenuButton(msg, el);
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