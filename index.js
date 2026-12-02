/* 用户消息滑动控件 - 对齐修正版 */
.mes {
    position: relative !important;
    overflow: visible !important;
}

/* 左右按钮统一底边对齐 */
.user-swipe-left {
    position: absolute !important;
    bottom: 5px !important;
    left: 5px !important;
    z-index: 100 !important;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 18px !important;
    color: var(--SmartThemeBodyColor, #ccc) !important;
    opacity: 0.7;
    transition: opacity 0.2s;
    cursor: pointer;
    width: 28px;
    height: 28px;
}

.user-swipe-left:hover {
    opacity: 1;
}

.user-swipe-right-container {
    position: absolute !important;
    bottom: 5px !important;
    right: 5px !important;
    z-index: 100 !important;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
}

.user-swipe-right {
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 18px !important;
    color: var(--SmartThemeBodyColor, #ccc) !important;
    opacity: 0.7;
    transition: opacity 0.2s;
    cursor: pointer;
    width: 28px;
    height: 28px;
}

.user-swipe-right:hover {
    opacity: 1;
}

.user-swipe-counter {
    font-size: 11px !important;
    color: var(--SmartThemeBodyColor, #ccc) !important;
    line-height: 1;
    opacity: 0.8;
    margin-top: -4px;
    user-select: none;
    cursor: default;
}

/* 注入的专属图层按钮 */
.user-swipe-menu-btn {
    cursor: pointer;
    opacity: 0.7;
    transition: opacity 0.2s;
}
.user-swipe-menu-btn:hover {
    opacity: 1;
}

/* 自建弹窗的样式，贴合 ST 原生风格 */
.user-swipe-modal-backdrop {
    position: fixed !important;
    top: 0; left: 0; right: 0; bottom: 0;
    background: rgba(0, 0, 0, 0.6) !important;
    z-index: 99999 !important;
    display: flex;
    align-items: center;
    justify-content: center;
}
.user-swipe-modal {
    background: var(--SmartThemeBlurTintColor, #2a2a2a) !important;
    border: 1px solid var(--SmartThemeBorderColor, #444) !important;
    border-radius: 8px;
    padding: 20px;
    min-width: 280px;
    max-width: 90vw;
    box-shadow: 0 4px 20px rgba(0,0,0,0.5);
    color: var(--SmartThemeBodyColor, #eee) !important;
    text-align: center;
}
.user-swipe-modal-title {
    font-size: 16px;
    margin-bottom: 20px;
    font-weight: bold;
}
.user-swipe-modal-buttons {
    display: flex;
    gap: 10px;
    justify-content: center;
    flex-wrap: wrap;
}
.user-swipe-modal-btn {
    padding: 6px 14px;
    border-radius: 4px;
    background: var(--SmartThemeBorderColor, #555) !important;
    color: var(--SmartThemeBodyColor, #eee) !important;
    cursor: pointer;
    border: none;
    font-size: 14px;
    transition: opacity 0.2s;
}
.user-swipe-modal-btn:hover {
    opacity: 0.8;
}
.user-swipe-modal-btn-primary {
    background: var(--SmartThemeQuoteColor, #7a5c9e) !important;
    color: #fff !important;
        }
