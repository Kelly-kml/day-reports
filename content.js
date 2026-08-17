/*!
 * 日报助手 (Day Report Assistant)
 * https://github.com/Kelly-kml/day-reports
 *
 * Copyright (c) 2026 Kelly-kml
 * Released under the MIT License.
 */
const FLOATING_HOST_ID = "day-reports-floating-host";
const POSITION_KEY = "floating-position";

let floatingHost = null;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "SHOW_FLOATING_ASSISTANT") return;
  mountFloatingAssistant(true)
    .then(() => {
      sendResponse({ ok: true });
    })
    .catch((error) => {
      sendResponse({ ok: false, error: error?.message || "打开悬浮窗失败" });
    });
  return true;
});

async function mountFloatingAssistant(expand) {
  if (floatingHost) {
    if (expand) setExpanded(floatingHost.shadowRoot, true);
    return;
  }

  floatingHost = document.createElement("div");
  floatingHost.id = FLOATING_HOST_ID;
  const shadow = floatingHost.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host {
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        pointer-events: none;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      }
      .launcher {
        position: fixed;
        right: 28px;
        bottom: 28px;
        width: 52px;
        height: 52px;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 0;
        border-radius: 16px;
        color: #fff;
        background: #1769e0;
        box-shadow: 0 8px 24px rgba(23, 105, 224, .28);
        cursor: pointer;
        pointer-events: auto;
        transition: transform 140ms ease, box-shadow 140ms ease;
      }
      .launcher:hover {
        transform: translateY(-2px);
        box-shadow: 0 10px 28px rgba(23, 105, 224, .34);
      }
      .launcher-icon {
        width: 23px;
        height: 23px;
        padding: 5px;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 3px;
        border: 2px solid currentColor;
        border-radius: 6px;
      }
      .launcher-icon i {
        display: block;
        height: 2px;
        border-radius: 2px;
        background: currentColor;
      }
      .launcher-icon i:nth-child(2) { width: 70%; }
      .panel {
        position: fixed;
        right: 20px;
        bottom: 20px;
        width: min(820px, calc(100vw - 32px));
        height: min(620px, calc(100vh - 32px));
        display: none;
        overflow: hidden;
        border: 1px solid rgba(30, 40, 52, .14);
        border-radius: 16px;
        background: #fff;
        box-shadow: 0 18px 56px rgba(22, 30, 42, .22);
        pointer-events: auto;
        isolation: isolate;
      }
      .panel.expanded {
        display: flex;
        flex-direction: column;
      }
      .panel-bar {
        height: 42px;
        flex: none;
        display: flex;
        align-items: center;
        padding: 0 8px 0 14px;
        color: #30353a;
        background: #fff;
        border-bottom: 1px solid #e8eaed;
        cursor: grab;
        user-select: none;
        touch-action: none;
      }
      .panel-bar:active { cursor: grabbing; }
      .panel-title {
        font-size: 13px;
        font-weight: 600;
      }
      .panel-actions {
        margin-left: auto;
        display: flex;
        gap: 4px;
      }
      .panel-action {
        width: 30px;
        height: 30px;
        border: 0;
        border-radius: 6px;
        color: #697079;
        background: transparent;
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
      }
      .panel-action:hover {
        color: #202124;
        background: #f1f3f4;
      }
      .open-tab {
        width: auto;
        padding: 0 9px;
        border: 1px solid #d8dce1;
        color: #4f5863;
        font-family: inherit;
        font-size: 11px;
      }
      iframe {
        width: 100%;
        min-height: 0;
        flex: 1;
        border: 0;
        background: #f5f6f7;
      }
    </style>
    <button class="launcher" title="打开日报助手" aria-label="打开日报助手">
      <span class="launcher-icon"><i></i><i></i><i></i></span>
    </button>
    <section class="panel" aria-label="日报助手">
      <div class="panel-bar">
        <span class="panel-title">日报助手</span>
        <div class="panel-actions">
          <button class="panel-action open-tab" title="在新的浏览器页签中打开">打开独立页签</button>
          <button class="panel-action collapse" title="收起" aria-label="收起">−</button>
          <button class="panel-action close" title="关闭悬浮助手" aria-label="关闭悬浮助手">×</button>
        </div>
      </div>
      <iframe src="${chrome.runtime.getURL("popup.html?embedded=1")}" title="日报助手"></iframe>
    </section>
  `;

  document.documentElement.appendChild(floatingHost);
  const panel = shadow.querySelector(".panel");
  const saved = await chrome.storage.local.get(POSITION_KEY);
  applySavedPosition(panel, saved[POSITION_KEY]);

  shadow.querySelector(".launcher").addEventListener("click", () => setExpanded(shadow, true));
  shadow.querySelector(".open-tab").addEventListener("click", () => {
    window.open(chrome.runtime.getURL("popup.html?standalone=1"), "_blank", "noopener");
  });
  shadow.querySelector(".collapse").addEventListener("click", () => setExpanded(shadow, false));
  shadow.querySelector(".close").addEventListener("click", removeFloatingAssistant);
  enableDragging(panel, shadow.querySelector(".panel-bar"));

  if (expand) setExpanded(shadow, true);
}

function setExpanded(shadow, expanded) {
  shadow.querySelector(".panel").classList.toggle("expanded", expanded);
  shadow.querySelector(".launcher").style.display = expanded ? "none" : "flex";
}

function removeFloatingAssistant() {
  floatingHost?.remove();
  floatingHost = null;
}

function applySavedPosition(panel, position) {
  if (!position) return;
  const panelWidth = panel.offsetWidth || Math.min(820, window.innerWidth - 32);
  const panelHeight = panel.offsetHeight || Math.min(620, window.innerHeight - 32);
  const maxLeft = Math.max(8, window.innerWidth - panelWidth - 8);
  const maxTop = Math.max(8, window.innerHeight - panelHeight - 8);
  panel.style.left = `${Math.min(Math.max(8, position.left), maxLeft)}px`;
  panel.style.top = `${Math.min(Math.max(8, position.top), maxTop)}px`;
  panel.style.right = "auto";
  panel.style.bottom = "auto";
}

function enableDragging(panel, handle) {
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest("button")) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = rect.left;
    const startTop = rect.top;
    handle.setPointerCapture(event.pointerId);

    const move = (moveEvent) => {
      const maxLeft = Math.max(8, window.innerWidth - panel.offsetWidth - 8);
      const maxTop = Math.max(8, window.innerHeight - panel.offsetHeight - 8);
      const left = Math.min(Math.max(8, startLeft + moveEvent.clientX - startX), maxLeft);
      const top = Math.min(Math.max(8, startTop + moveEvent.clientY - startY), maxTop);
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
      panel.style.right = "auto";
      panel.style.bottom = "auto";
    };

    const end = (endEvent) => {
      if (handle.hasPointerCapture(endEvent.pointerId)) {
        handle.releasePointerCapture(endEvent.pointerId);
      }
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      const finalRect = panel.getBoundingClientRect();
      chrome.storage.local.set({
        [POSITION_KEY]: {
          left: finalRect.left,
          top: finalRect.top,
        },
      });
    };

    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  });
}
