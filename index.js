/* User Swipe v2.4.1 - Persona snapshots, reliable actions, and per-Swipe metadata */
(() => {
  'use strict';

  const PLUGIN = 'user-swipe';
  const KEY = 'user_swipes';
  const ROOT = 'user-swipe-controls';
  let observer = null;
  let queued = false;
  const bypassDelete = new WeakSet();

  const ctx = () => window.SillyTavern?.getContext?.() || {};
  const clone = value => {
    if (value === undefined) return undefined;
    try { return structuredClone(value); }
    catch { try { return JSON.parse(JSON.stringify(value)); } catch { return value; } }
  };

  function avatarFilename(value) {
    if (!value) return '';
    const raw = String(value);
    try {
      const url = new URL(raw, window.location.origin);
      const file = url.searchParams.get('file');
      if (file) return file;
    } catch {}
    const match = raw.match(/[?&]file=([^&]+)/);
    if (match) {
      try { return decodeURIComponent(match[1]); } catch { return match[1]; }
    }
    const last = raw.split('/').pop() || '';
    try { return decodeURIComponent(last); } catch { return last; }
  }

  function findAvatarByName(name) {
    if (!name) return '';
    const personaMap = ctx().power_user?.personas || {};
    for (const [file, pName] of Object.entries(personaMap)) {
      if (pName === name) return avatarFilename(file);
    }
    const domItems = document.querySelectorAll('#user_avatar_block .avatar-container, #user_avatar_block .avatar');
    for (const item of domItems) {
      const label = item.querySelector('.avatar_name, .ch_name')?.textContent?.trim();
      if (label === name) {
        const id = item.getAttribute('data-avatar-id') || item.querySelector('img')?.getAttribute('src');
        const filename = avatarFilename(id);
        if (filename) return filename;
      }
    }
    return '';
  }

  function currentPersona() {
    const c = ctx();
    const personaMap = c.power_user?.personas || {};
    const selectedEl = document.querySelector('#user_avatar_block .avatar-container.selected, #user_avatar_block .avatar.selected');
    const selectedDomId = selectedEl?.getAttribute('data-avatar-id');
    const selectedDomImg = selectedEl?.querySelector('img')?.getAttribute('src');
    const candidates = [
      c.user_avatar,
      c.power_user?.user_avatar,
      c.power_user?.persona_avatar,
      selectedDomId,
      selectedDomImg,
    ].filter(Boolean);

    let avatar = '';
    for (const candidate of candidates) {
      const filename = avatarFilename(candidate);
      if (filename && filename !== 'undefined' && filename !== 'null') { avatar = filename; break; }
    }

    const name = personaMap[avatar] || personaMap[c.user_avatar] || c.name1 || 'User';
    if (!avatar && name) avatar = findAvatarByName(name);
    return { name: String(name), avatar };
  }

  function avatarUrl(filename) {
    if (!filename) return '';
    const c = ctx();
    if (typeof c.getThumbnailUrl === 'function') {
      try { return c.getThumbnailUrl('persona', filename); } catch {}
    }
    return `/thumbnail?type=persona&file=${encodeURIComponent(filename)}`;
  }

  function makeVersion(text, persona, extra = {}, reasoning, files) {
    const savedExtra = clone(extra && typeof extra === 'object' ? extra : {}) || {};
    return {
      text: String(text ?? ''),
      personaName: String(persona?.name || 'User'),
      personaAvatar: String(persona?.avatar || ''),
      reasoning: String(reasoning ?? savedExtra.reasoning ?? ''),
      files: clone(files ?? savedExtra.files ?? []),
      extra: savedExtra,
    };
  }

  function normalizeVersion(version, fallbackPersona) {
    if (typeof version === 'string') return makeVersion(version, fallbackPersona);
    if (!version || typeof version !== 'object') return makeVersion('', fallbackPersona);
    const name = version.personaName || fallbackPersona.name || 'User';
    const avatar = version.personaAvatar || findAvatarByName(name) || fallbackPersona.avatar || '';
    return makeVersion(
      version.text,
      { name, avatar },
      version.extra || {},
      version.reasoning,
      version.files,
    );
  }

  function ensure(message, element = null) {
    if (!message?.is_user) return null;

    const legacyName = message.name || 'User';
    const domAvatar = element
      ? avatarFilename(element.querySelector('.mesAvatarWrapper img, .avatar img')?.getAttribute('src'))
      : '';
    const legacyAvatar = avatarFilename(message.force_avatar) || findAvatarByName(legacyName) || domAvatar;

    let data = message[KEY];
    if (Array.isArray(data)) {
      const legacyPersona = { name: legacyName, avatar: legacyAvatar };
      data = { versions: data.map(v => normalizeVersion(v, legacyPersona)), currentIndex: 0 };
    } else if (data && Array.isArray(data.versions)) {
      const fallback = { name: legacyName, avatar: '' };
      data.versions = data.versions.map(v => normalizeVersion(v, fallback));
    } else {
      const initialPersona = {
        name: message.name || currentPersona().name || 'User',
        avatar: legacyAvatar,
      };
      data = {
        versions: [makeVersion(message.mes || '', initialPersona, message.extra || {}, message.reasoning, message.files)],
        currentIndex: 0,
      };
    }

    if (!data.versions.length) {
      data.versions = [makeVersion('', currentPersona())];
    }

    const avatarByName = new Map();
    for (const v of data.versions) {
      if (v.personaName && v.personaAvatar && !avatarByName.has(v.personaName)) {
        avatarByName.set(v.personaName, v.personaAvatar);
      }
    }
    for (const v of data.versions) {
      if (!v.personaAvatar) {
        v.personaAvatar = avatarByName.get(v.personaName) || (v.personaName === legacyName ? legacyAvatar : '');
      }
    }

    const index = Number.isInteger(data.currentIndex) ? data.currentIndex : 0;
    data.currentIndex = Math.max(0, Math.min(index, data.versions.length - 1));
    message[KEY] = data;

    const active = data.versions[data.currentIndex];
    if (!message.force_avatar && active?.personaAvatar) {
      message.force_avatar = avatarUrl(active.personaAvatar);
    }
    
    // 安全垫：强制同步原生数据
    syncNativeSwipeData(message, data);

    return data;
  }

  function snapshot(message, version) {
    if (!version) return;
    version.text = String(message.mes ?? version.text ?? '');
    version.extra = clone(message.extra && typeof message.extra === 'object' ? message.extra : {}) || {};
    version.reasoning = String(message.reasoning ?? version.extra.reasoning ?? '');
    version.files = clone(message.files ?? version.extra.files ?? []);
  }

  function apply(message, version) {
    message.mes = version.text;
    message.name = version.personaName || 'User';
    message.extra = clone(version.extra || {}) || {};
    message.reasoning = version.reasoning || '';
    message.files = clone(version.files || []);
    if (version.reasoning) message.extra.reasoning = version.reasoning;
    if (Array.isArray(version.files)) message.extra.files = clone(version.files);
    const url = avatarUrl(version.personaAvatar);
    if (url) message.force_avatar = url;
    else delete message.force_avatar;
  }
  
  // 强制同步原生 swipes 数组，防止插件被禁用时崩溃
  function syncNativeSwipeData(message, data) {
    if (!message || !data || !Array.isArray(data.versions)) return;
    
    message.swipes = data.versions.map(v => v.text);
    message.swipe_id = data.currentIndex;
    
    if (!Array.isArray(message.swipe_info)) {
        message.swipe_info = [];
    }
    
    message.swipe_info.length = message.swipes.length;
    
    for (let i = 0; i < message.swipes.length; i++) {
        if (!message.swipe_info[i]) {
            message.swipe_info[i] = {
                send_date: message.send_date || Date.now(),
                gen_started: message.gen_started,
                gen_finished: message.gen_finished,
                extra: clone(data.versions[i].extra) || {}
            };
        }
    }
  }

  function save() {
    try {
      const result = ctx().saveChat?.();
      if (result?.catch) result.catch(error => console.error(`[${PLUGIN}] save failed`, error));
    } catch (error) {
      console.error(`[${PLUGIN}] save failed`, error);
    }
  }

  function messageFor(element) {
    const id = Number(element.getAttribute('mesid'));
    return Number.isInteger(id) ? ctx().chat?.[id] : null;
  }

  function updateHeader(message, element) {
    const name = element.querySelector('.ch_name .name_text, .name_text');
    if (name) name.textContent = message.name || 'User';
    const avatar = element.querySelector('.mesAvatarWrapper img, .avatar img');
    if (avatar && message.force_avatar) avatar.src = message.force_avatar;
  }

  function liveMessageElement(id, fallback) {
    return document.querySelector(`.mes[mesid="${id}"]`) || fallback;
  }

  function render(message, element, id) {
    const c = ctx();
    if (typeof c.updateMessageBlock === 'function') {
      try {
        c.updateMessageBlock(id, message, { rerenderMessage: true });
        const fresh = liveMessageElement(id, element);
        updateHeader(message, fresh);
        return fresh;
      } catch (error) {
        console.warn(`[${PLUGIN}] updateMessageBlock unavailable; using fallback`, error);
      }
    }
    const target = element.querySelector('.mes_text');
    if (target) {
      const formatter = c.messageFormatting || window.messageFormatting;
      if (typeof formatter === 'function') {
        try { target.innerHTML = formatter(message.mes, message.name, !!message.is_system, true, id, {}, false); }
        catch (error) { console.warn(`[${PLUGIN}] message formatting failed`, error); target.textContent = message.mes; }
      } else {
        target.textContent = message.mes;
        target.classList.add('user-swipe-plain-fallback');
      }
    }
    try { c.eventSource?.emit?.(c.event_types?.MESSAGE_UPDATED, id); } catch {}
    updateHeader(message, element);
    return element;
  }

  function updateControls(element, data) {
    const left = element.querySelector('.user-swipe-left');
    const counter = element.querySelector('.user-swipe-counter');
    if (left) left.hidden = data.versions.length < 2;
    if (counter) counter.textContent = `${data.currentIndex + 1}/${data.versions.length}`;
  }

  function switchTo(message, element, data, index) {
    snapshot(message, data.versions[data.currentIndex]);
    data.currentIndex = Math.max(0, Math.min(index, data.versions.length - 1));
    const version = data.versions[data.currentIndex];
    apply(message, version);
    
    syncNativeSwipeData(message, data); 
    
    element = render(message, element, Number(element.getAttribute('mesid')));
    updateControls(element, data);
    save();
    schedule();
  }

  const ACTION = { CANCEL: 'cancel', NEW: 'new', COPY: 'copy', DELETE: 'delete', DELETE_MESSAGE: 'delete-message' };

  async function choose(title, options) {
    const c = ctx();
    const Popup = c.Popup;
    const type = c.POPUP_TYPE?.TEXT;
    const results = c.POPUP_RESULT || {};
    if (typeof Popup === 'function' && type !== undefined) {
      try {
        const resultMap = new Map();
        const customButtons = options.filter(o => o.value !== ACTION.CANCEL).map((o, i) => {
          const result = results[`CUSTOM${i + 1}`] ?? (i + 1);
          resultMap.set(result, o.value);
          return { text: o.text, result };
        });
        const hasCancel = options.some(o => o.value === ACTION.CANCEL);
        const popup = new Popup(title, type, '', {
          customButtons,
          okButton: false,
          cancelButton: hasCancel ? '取消' : false,
          wide: false,
          large: false,
        });
        const result = await popup.show();
        if (resultMap.has(result)) return resultMap.get(result);
        return ACTION.CANCEL;
      } catch (error) {
        console.warn(`[${PLUGIN}] native Popup failed; using fallback`, error);
      }
    }
    return new Promise(resolve => {
      const backdrop = document.createElement('div');
      backdrop.className = 'user-swipe-dialog-backdrop';
      const dialog = document.createElement('section');
      dialog.className = 'user-swipe-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      const heading = document.createElement('div');
      heading.className = 'user-swipe-dialog-title';
      heading.textContent = title;
      const actions = document.createElement('div');
      actions.className = 'user-swipe-dialog-actions';
      dialog.append(heading, actions);
      backdrop.append(dialog);
      let finished = false;
      const close = value => {
        if (finished) return;
        finished = true;
        document.removeEventListener('keydown', onKey);
        backdrop.remove();
        resolve(value);
      };
      const onKey = event => { if (event.key === 'Escape') close(ACTION.CANCEL); };
      options.forEach((option, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = option.text;
        if (index === 0) button.classList.add('user-swipe-primary');
        button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); close(option.value); });
        actions.append(button);
      });
      backdrop.addEventListener('click', event => { if (event.target === backdrop) close(ACTION.CANCEL); });
      document.addEventListener('keydown', onKey);
      document.body.append(backdrop);
      actions.querySelector('button')?.focus();
    });
  }

  function actionMenu() {
    return choose('User Swipe 操作', [
      { text: '复制当前版本', value: ACTION.COPY },
      { text: '新建空白版本', value: ACTION.NEW },
      { text: '取消', value: ACTION.CANCEL },
    ]);
  }

  function copyVersion(source, persona) {
    let text = source.text;
    if (source.personaName && persona.name && source.personaName !== persona.name) {
      text = text.split(source.personaName).join(persona.name);
    }
    return makeVersion(text, persona, source.extra, source.reasoning, source.files);
  }

  async function create(message, element, data, mode) {
    snapshot(message, data.versions[data.currentIndex]);
    const nextPersona = currentPersona();
    const source = data.versions[data.currentIndex];
    const next = mode === ACTION.COPY
      ? copyVersion(source, nextPersona)
      : makeVersion('', nextPersona);
    data.versions.push(next);
    data.currentIndex = data.versions.length - 1;
    apply(message, next);
    
    syncNativeSwipeData(message, data); 
    
    element = render(message, element, Number(element.getAttribute('mesid')));
    updateControls(element, data);
    save();
    schedule();
  }

  async function deleteMessageNative(element) {
    const button = element.querySelector('.mes_edit_delete');
    if (!button) return;
    bypassDelete.add(button);
    button.click();
  }

  async function deleteCurrent(message, element, data) {
    if (data.versions.length === 1) {
      const choice = await choose('删除这条 User 消息？', [
        { text: '删除消息', value: ACTION.DELETE_MESSAGE },
        { text: '取消', value: ACTION.CANCEL },
      ]);
      if (choice === ACTION.DELETE_MESSAGE) await deleteMessageNative(element);
      return;
    }

    const choice = await choose('删除操作', [
      { text: '删除当前 Swipe', value: ACTION.DELETE },
      { text: '删除整条消息', value: ACTION.DELETE_MESSAGE },
      { text: '取消', value: ACTION.CANCEL },
    ]);
    if (choice === ACTION.DELETE_MESSAGE) {
      await deleteMessageNative(element);
      return;
    }
    if (choice !== ACTION.DELETE) return;

    element.querySelector('.mes_edit_cancel')?.click();

    snapshot(message, data.versions[data.currentIndex]);
    data.versions.splice(data.currentIndex, 1);
    data.currentIndex = Math.min(data.currentIndex, data.versions.length - 1);
    apply(message, data.versions[data.currentIndex]);
    syncNativeSwipeData(message, data); 
    element = render(message, element, Number(element.getAttribute('mesid')));
    updateControls(element, data);
    save();
    schedule();
  }

  async function openMenu(message, element, data) {
    const action = await actionMenu();
    if (action === ACTION.NEW || action === ACTION.COPY) await create(message, element, data, action);
  }

  function add(message, element) {
    if (!message?.is_user || element.querySelector(`.${ROOT}`)) return;
    const data = ensure(message, element);

    const wrap = document.createElement('div');
    wrap.className = ROOT;
    const left = document.createElement('button');
    left.type = 'button';
    left.className = 'user-swipe-left fa-solid fa-chevron-left';
    left.title = '上一个版本';

    const rightColumn = document.createElement('div');
    rightColumn.className = 'user-swipe-right-col';
    const right = document.createElement('button');
    right.type = 'button';
    right.className = 'user-swipe-right fa-solid fa-chevron-right';
    right.title = '下一个版本 / 管理版本';
    const counter = document.createElement('span');
    counter.className = 'user-swipe-counter';
    rightColumn.append(right, counter);
    wrap.append(left, rightColumn);
    element.append(wrap);

    left.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      switchTo(message, element, data, data.currentIndex - 1);
    });
    right.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      if (data.currentIndex < data.versions.length - 1) switchTo(message, element, data, data.currentIndex + 1);
      else openMenu(message, element, data);
    });

    const toolbar = element.querySelector('.mes_buttons');
    if (toolbar && !toolbar.querySelector('.user-swipe-manager')) {
      const manager = document.createElement('div');
      manager.className = 'mes_button user-swipe-manager fa-solid fa-layer-group interactable';
      manager.title = '管理 User Swipe';
      manager.setAttribute('role', 'button');
      manager.tabIndex = 0;
      const open = event => { event.preventDefault(); event.stopPropagation(); openMenu(message, element, data); };
      manager.addEventListener('click', open);
      manager.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') open(event);
      });
      toolbar.append(manager);
    }

    updateControls(element, data);
    updateHeader(message, element);
  }

  function interceptDelete(event) {
    const button = event.target.closest('.mes_edit_delete, .edit_delete');
    if (!button) return;
    if (bypassDelete.has(button)) {
      bypassDelete.delete(button);
      return;
    }
    const element = button.closest('.mes[is_user="true"]');
    if (!element) return;
    const message = messageFor(element);
    const data = message && ensure(message, element);
    if (!message || !data || data.versions.length < 1) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    deleteCurrent(message, element, data);
  }

  function scan() {
    queued = false;
    const c = ctx();
    if (!Array.isArray(c.chat)) return;
    document.querySelectorAll('.mes[is_user="true"]').forEach(element => {
      const message = messageFor(element);
      if (!message) return;
      if (element.querySelector(`.${ROOT}`)) {
        ensure(message, element);
        updateHeader(message, element);
      } else {
        add(message, element);
      }
    });
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(scan);
  }

  function install() {
    const c = ctx();
    for (const name of ['USER_MESSAGE_RENDERED', 'MESSAGE_UPDATED', 'MESSAGE_EDITED', 'CHAT_CHANGED']) {
      if (c.event_types?.[name]) c.eventSource?.on?.(c.event_types[name], schedule);
    }
    if (c.event_types?.PERSONA_CHANGED) c.eventSource?.on?.(c.event_types.PERSONA_CHANGED, schedule);

    document.addEventListener('click', interceptDelete, true);

    const chat = document.getElementById('chat');
    if (chat && !observer) {
      observer = new MutationObserver(schedule);
      observer.observe(chat, { childList: true, subtree: true });
    }
    schedule();
  }

  function init() {
    if (!document.getElementById('chat')) { setTimeout(init, 500); return; }
    install();
    console.info(`[${PLUGIN}] v2.4.1 ready`);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
