// ==========================================================
// 平台配置来自 platform-config.js（已全局加载）
// ==========================================================

// ==========================================================
// 状态管理
// ==========================================================
const platformState = {};
let selectedPlatforms = new Set();
let messageList = [];
let messageIdCounter = 0;
let unreadCount = 0;
let firstUnreadMsgId = null;
let hasActiveReply = false;
let userScrolledUp = false;
let queueDebounceTimers = {};
let readMsgIds = new Set();
let currentUrls = {};

PLATFORMS.forEach(p => {
  platformState[p.id] = { isLoggedIn: false, isReplying: false, queue: [], currentMsgId: null };
  currentUrls[p.id] = p.url;
});

// DOM 引用
let els;

// ==========================================================
// 工具函数
// ==========================================================
function generateId() { return "msg_" + (++messageIdCounter) + "_" + Date.now(); }
function escapeHtml(text) { const d = document.createElement('div'); d.textContent = text; return d.innerHTML; }
function getPlatformConfig(id) { return PLATFORMS.find(p => p.id === id); }

// Markdown 渲染（使用 markdown-it）
let md = null;
function getMd() {
  if (md) return md;
  if (typeof markdownit === 'undefined') return null;
  md = window.markdownit({ html: true, breaks: true, linkify: true, typographer: true });
  return md;
}

function renderMarkdown(text) {
  const parser = getMd();
  if (!parser) return escapeHtml(text);
  try {
    return parser.render(text);
  } catch (e) {
    return escapeHtml(text);
  }
}

// 为代码块添加复制按钮
function enhanceCodeBlocks(container) {
  const pres = container.querySelectorAll('pre');
  pres.forEach(pre => {
    if (pre.querySelector('.code-header')) return; // 已处理
    const code = pre.querySelector('code');
    if (!code) return;

    // 提取语言
    let lang = '';
    const cls = code.className || '';
    const match = cls.match(/language-(\S+)/);
    if (match) lang = match[1];

    // 创建 header
    const header = document.createElement('div');
    header.className = 'code-header';
    header.innerHTML = `<span class="code-lang">${lang || 'text'}</span>
      <button class="code-copy-btn" title="复制代码">复制</button>`;

    // 复制按钮事件
    header.querySelector('.code-copy-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      const btn = e.target;
      try {
        await navigator.clipboard.writeText(code.textContent);
        btn.textContent = '已复制 ✓';
        btn.classList.add('copied');
        setTimeout(() => { btn.textContent = '复制'; btn.classList.remove('copied'); }, 2000);
      } catch (err) {
        // 降级方案
        const range = document.createRange();
        range.selectNodeContents(code);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.execCommand('copy');
        sel.removeAllRanges();
        btn.textContent = '已复制 ✓';
        btn.classList.add('copied');
        setTimeout(() => { btn.textContent = '复制'; btn.classList.remove('copied'); }, 2000);
      }
    });

    pre.insertBefore(header, pre.firstChild);
  });
}

// ==========================================================
// UI 渲染
// ==========================================================
function initUI() {
  PLATFORMS.forEach(p => {
    const wrap = document.createElement("div");
    wrap.className = "avatar-wrapper";
    wrap.id = `avatar-${p.id}`;
    wrap.innerHTML = `
      <img src="${p.icon}" class="avatar" title="${p.name} - 点击查看窗口">
      <div class="avatar-status"></div>
      <div class="avatar-name">${p.name}</div>
    `;
    wrap.addEventListener("click", () => showIframe(p.id));
    let pressTimer;
    wrap.addEventListener("mousedown", () => { pressTimer = setTimeout(() => toggleSelectPlatform(p.id), 500); });
    wrap.addEventListener("mouseup", () => clearTimeout(pressTimer));
    wrap.addEventListener("mouseleave", () => clearTimeout(pressTimer));
    wrap.addEventListener("touchstart", (e) => { pressTimer = setTimeout(() => { e.preventDefault(); toggleSelectPlatform(p.id); }, 500); });
    wrap.addEventListener("touchend", () => clearTimeout(pressTimer));
    wrap.addEventListener("touchmove", () => clearTimeout(pressTimer));
    els.avatars.appendChild(wrap);

    const atItem = document.createElement("div");
    atItem.className = "at-item";
    atItem.dataset.id = p.id;
    atItem.innerHTML = `<div class="at-check"></div><img src="${p.icon}" alt="${p.name}"><span>${p.name}</span>`;
    atItem.addEventListener("click", () => toggleSelectPlatform(p.id));
    els.atPopup.appendChild(atItem);

    const wrapper = document.createElement("div");
    wrapper.className = "iframe-wrapper";
    wrapper.id = `iframe-wrapper-${p.id}`;
    wrapper.innerHTML = `
      <div class="iframe-header">
        <span class="iframe-title"><img src="${p.icon}" alt="${p.name}">${p.name}</span>
        <span class="iframe-close" data-id="${p.id}">×</span>
      </div>
      <iframe class="iframe-content" id="iframe-${p.id}" src="${p.url}"></iframe>
    `;
    wrapper.querySelector('.iframe-close').addEventListener('click', () => hideIframe(p.id));
    wrapper.querySelector('.iframe-title').addEventListener('click', () => window.open(currentUrls[p.id] || p.url, '_blank'));
    wrapper.querySelector('.iframe-title').style.cursor = 'pointer';
    els.iframeContainer.appendChild(wrapper);
  });
}

function addMessageToUI(msg) {
  if (els.emptyState) els.emptyState.style.display = 'none';
  messageList.push(msg);
  const div = document.createElement("div");
  div.className = `message-row ${msg.type}`;
  div.id = `msg-${msg.id}`;

  let avatarSrc = "";
  if (msg.type === "bot") {
    const pc = getPlatformConfig(msg.platform);
    avatarSrc = pc ? pc.icon : "";
  }

  // @ 标签（用户消息）
  let atTagsHtml = "";
  if (msg.type === "user" && msg.atTargets && msg.atTargets.length > 0) {
    atTagsHtml = '<div class="at-tags">';
    msg.atTargets.forEach(tid => {
      const pc = getPlatformConfig(tid);
      if (pc) atTagsHtml += `<span class="at-tag"><img src="${pc.icon}" alt="${pc.name}">${pc.name}</span>`;
    });
    atTagsHtml += '</div>';
  }

  let quoteHtml = "";
  if (msg.replyTo) {
    const ref = messageList.find(m => m.id === msg.replyTo);
    if (ref) {
      const short = escapeHtml(ref.text.substring(0, 60) + (ref.text.length > 60 ? "..." : ""));
      quoteHtml = `<div class="quote-block" data-ref="${ref.id}">引用: ${short}</div>`;
    }
  }

  if (msg.type === "user") {
    div.innerHTML = `<div class="bubble">${atTagsHtml}${quoteHtml}<div class="content">${escapeHtml(msg.text)}</div></div>`;
  } else {
    const renderedContent = msg.isLoading ? getLoadingHtml() : renderMarkdown(msg.text);
    const refreshBtnHtml = !msg.isLoading ? `<div class="refresh-btn" title="刷新回复" data-id="${msg.id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg></div>` : '';
    div.innerHTML = `
      <img src="${avatarSrc}" class="msg-avatar" data-platform="${msg.platform}" title="点击查看 ${msg.platform} 窗口">
      <div class="bubble">${quoteHtml}<div class="content${msg.isLoading ? '' : ' rendered'}" id="content-${msg.id}">${renderedContent}</div>${refreshBtnHtml}</div>
    `;
    div.querySelector('.msg-avatar').addEventListener('click', () => showIframe(msg.platform));
    // 为代码块添加复制按钮
    if (!msg.isLoading) {
      enhanceCodeBlocks(div);
      const refreshBtn = div.querySelector('.refresh-btn');
      if (refreshBtn) refreshBtn.addEventListener('click', () => handleRefresh(msg.id));
    }
  }

  const qb = div.querySelector('.quote-block');
  if (qb) qb.addEventListener('click', () => scrollToMsg(qb.dataset.ref));

  els.chat.appendChild(div);
  if (!userScrolledUp) scrollToBottom(false);
}

function updateMessageContent(msgId, text, index = null) {
  const el = document.getElementById(`content-${msgId}`);
  if (el) {
    el.classList.add('rendered');
    el.innerHTML = renderMarkdown(text);
    enhanceCodeBlocks(el);
    
    // 如果之前有刷新按钮，确保它还在或重新绑定（如果是 bot 消息且结束加载）
    const bubble = el.closest('.bubble');
    if (bubble && !bubble.querySelector('.refresh-btn')) {
      const btn = document.createElement('div');
      btn.className = 'refresh-btn';
      btn.title = '刷新回复';
      btn.dataset.id = msgId;
      btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>`;
      btn.addEventListener('click', () => handleRefresh(msgId));
      bubble.appendChild(btn);
    }
  }
  const idx = messageList.findIndex(m => m.id === msgId);
  if (idx > -1) { 
    messageList[idx].text = text; 
    messageList[idx].isLoading = false; 
    if (index !== null) messageList[idx].index = index;
  }
  hasActiveReply = messageList.some(m => m.isLoading);
  markVisibleMessagesRead();
  updateUnreadFab();
}

function getLoadingHtml() {
  return `<span class="loading-dots"><span></span><span></span><span></span></span>`;
}

function scrollToMsg(id) {
  const el = document.getElementById(`msg-${id}`);
  if (el) {
    const headerH = document.querySelector('header') ? document.querySelector('header').offsetHeight : 56;
    const targetTop = el.offsetTop - headerH - 16;
    els.chat.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    el.style.transition = "background 0.3s";
    el.style.background = "rgba(79, 70, 229, 0.1)";
    setTimeout(() => el.style.background = "", 1500);
  }
}

function scrollToBottom(smooth = true) {
  els.chat.scrollTo({ top: els.chat.scrollHeight, behavior: smooth ? "smooth" : "instant" });
}

function showIframe(id) {
  els.overlay.classList.add("active");
  document.querySelectorAll(".iframe-wrapper").forEach(el => el.classList.remove("active"));
  const w = document.getElementById(`iframe-wrapper-${id}`);
  if (w) w.classList.add("active");
}

function hideIframe(id) {
  const w = document.getElementById(`iframe-wrapper-${id}`);
  if (w) w.classList.remove("active");
  els.overlay.classList.remove("active");
}

function updateUnreadFab() {
  unreadCount = 0;
  firstUnreadMsgId = null;
  for (const msg of messageList) {
    if (msg.type === "bot" && !msg.isLoading && !readMsgIds.has(msg.id)) {
      unreadCount++;
      if (!firstUnreadMsgId) firstUnreadMsgId = msg.id;
    }
  }
  if (unreadCount > 0 && !hasActiveReply) {
    els.fabUnread.style.display = "flex";
    els.fabUnread.classList.add("has-unread");
  } else {
    els.fabUnread.style.display = "none";
    els.fabUnread.classList.remove("has-unread");
  }
}

function updateFabBottom() {
  const threshold = 80;
  const isAtBottom = (els.chat.scrollHeight - els.chat.scrollTop - els.chat.clientHeight) < threshold;
  els.fabBottom.style.display = isAtBottom ? "none" : "flex";
}

// dropdown menu removed

function updateAtUI() {
  if (selectedPlatforms.size > 0) {
    els.btnAt.classList.add("active");
  } else {
    els.btnAt.classList.remove("active");
  }
  const bar = document.getElementById("atBar");
  if (!bar) return;
  bar.innerHTML = '';
  if (selectedPlatforms.size > 0) {
    selectedPlatforms.forEach(pid => {
      const pc = getPlatformConfig(pid);
      if (!pc) return;
      const tag = document.createElement("span");
      tag.className = "at-bar-tag";
      tag.innerHTML = `<img src="${pc.icon}" alt="${pc.name}">${pc.name}<span class="at-bar-remove">×</span>`;
      tag.addEventListener("click", () => toggleSelectPlatform(pid));
      bar.appendChild(tag);
    });
  }
}

function markVisibleMessagesRead() {
  const chatRect = els.chat.getBoundingClientRect();
  const threshold = 20;
  for (const msg of messageList) {
    if (readMsgIds.has(msg.id)) continue;
    if (msg.type !== "bot" || msg.isLoading) continue;
    const el = document.getElementById(`msg-${msg.id}`);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.top < chatRect.bottom - threshold && rect.bottom > chatRect.top + threshold) {
      readMsgIds.add(msg.id);
    }
  }
}

// ==========================================================
// @ 选择
// ==========================================================
function toggleSelectPlatform(id) {
  if (selectedPlatforms.has(id)) selectedPlatforms.delete(id);
  else selectedPlatforms.add(id);
  const atItem = document.querySelector(`.at-item[data-id="${id}"]`);
  const avatar = document.getElementById(`avatar-${id}`);
  if (atItem) {
    atItem.classList.toggle("selected");
    const check = atItem.querySelector('.at-check');
    check.textContent = atItem.classList.contains('selected') ? '✓' : '';
  }
  if (avatar) avatar.classList.toggle("selected");
  updateAtUI();
}

// ==========================================================
// 发送 & 队列
// ==========================================================
function handleSend() {
  const text = els.input.value.trim();
  if (!text) return;
  els.atPopup.classList.remove("show");

  const userMsgId = generateId();
  const atTargets = selectedPlatforms.size > 0 ? Array.from(selectedPlatforms) : PLATFORMS.filter(p => platformState[p.id].isLoggedIn).map(p => p.id);

  addMessageToUI({ id: userMsgId, text, type: "user", timestamp: Date.now(), atTargets: atTargets.length > 0 ? atTargets : undefined });

  let targets;
  if (selectedPlatforms.size === 0) {
    targets = PLATFORMS.filter(p => platformState[p.id].isLoggedIn).map(p => p.id);
  } else {
    targets = Array.from(selectedPlatforms).filter(pid => platformState[pid].isLoggedIn);
  }

  if (targets.length === 0) {
    addMessageToUI({ id: generateId(), text: "没有在线的平台，请先登录至少一个平台", type: "bot", platform: "system", isLoading: false });
    return;
  }

  targets.forEach(pid => {
    platformState[pid].queue.push({ text, replyToId: userMsgId, atTargets: atTargets });
    processQueue(pid, atTargets);
  });

  els.input.value = "";
  els.input.style.height = "28px";
}

function handleRefresh(msgId) {
  const msg = messageList.find(m => m.id === msgId);
  if (!msg || msg.index === undefined) return;

  const btn = document.querySelector(`.refresh-btn[data-id="${msgId}"]`);
  if (btn) btn.classList.add('loading');

  const iframe = document.getElementById(`iframe-${msg.platform}`);
  if (iframe && iframe.contentWindow) {
    iframe.contentWindow.postMessage({ 
      type: "REFRESH_MESSAGE", 
      payload: { index: msg.index, msgId: msgId } 
    }, "*");
  }
}

function processQueue(pid, atTargets) {
  if (queueDebounceTimers[pid]) { clearTimeout(queueDebounceTimers[pid]); queueDebounceTimers[pid] = null; }
  const state = platformState[pid];
  if (state.isReplying || state.queue.length === 0) return;

  const task = state.queue.shift();
  state.isReplying = true;
  state.currentMsgId = generateId();
  hasActiveReply = true;

  addMessageToUI({ id: state.currentMsgId, text: "", type: "bot", platform: pid, replyTo: task.replyToId, isLoading: true, atTargets: atTargets });

  const iframe = document.getElementById(`iframe-${pid}`);
  if (iframe && iframe.contentWindow) {
    iframe.contentWindow.postMessage({ type: "SEND_MESSAGE", payload: task.text }, "*");
  } else {
    state.isReplying = false;
    hasActiveReply = messageList.some(m => m.isLoading);
    updateMessageContent(state.currentMsgId, "发送失败：窗口未加载");
    processQueue(pid, atTargets);
  }
}

function scheduleNextQueue(pid) {
  if (queueDebounceTimers[pid]) clearTimeout(queueDebounceTimers[pid]);
  queueDebounceTimers[pid] = setTimeout(() => {
    queueDebounceTimers[pid] = null;
    platformState[pid].isReplying = false;
    const nextTask = platformState[pid].queue[0];
    const atTargets = nextTask ? nextTask.atTargets : [];
    processQueue(pid, atTargets);
  }, 500);
}

// ==========================================================
// 消息监听
// ==========================================================
window.addEventListener("message", (event) => {
  const { type, platform, isLoggedIn, text, error } = event.data || {};
  const state = platformState[platform];
  if (!state && type !== "PONG" && type !== "URL_REPORT") return;

  switch (type) {
    case "STATUS_UPDATE":
      state.isLoggedIn = isLoggedIn;
      const wrap = document.getElementById(`avatar-${platform}`);
      if (wrap) isLoggedIn ? wrap.classList.add("online") : wrap.classList.remove("online");
      break;
    case "REPLY_FINISHED":
      updateMessageContent(state.currentMsgId, text, event.data.index);
      scheduleNextQueue(platform);
      break;
    case "REPLY_UPDATED":
      const btn = document.querySelector(`.refresh-btn[data-id="${event.data.msgId}"]`);
      if (btn) btn.classList.remove('loading');
      updateMessageContent(event.data.msgId, text);
      break;
    case "SEND_ERROR":
      state.isReplying = false;
      hasActiveReply = messageList.some(m => m.isLoading);
      updateMessageContent(state.currentMsgId, `发送失败：${error}`);
      const nextTask = state.queue[0];
      const atTargets = nextTask ? nextTask.atTargets : [];
      processQueue(platform, atTargets);
      break;
    case "URL_REPORT":
      if (platform && event.data.url) currentUrls[platform] = event.data.url;
      break;
  }
});

// ==========================================================
// 初始化
// ==========================================================
document.addEventListener('DOMContentLoaded', () => {
  els = {
    avatars: document.getElementById("platformAvatars"),
    chat: document.getElementById("chatContainer"),
    emptyState: document.getElementById("emptyState"),
    input: document.getElementById("msgInput"),
    btnSend: document.getElementById("btnSend"),
    btnAt: document.getElementById("btnAt"),
    atPopup: document.getElementById("atPopup"),
    iframeContainer: document.getElementById("iframeContainer"),
    overlay: document.getElementById("iframeOverlay"),
    fabUnread: document.getElementById("fabUnread"),
    fabBottom: document.getElementById("fabBottom"),
    // btnDropdown and dropdownMenu removed
  };

  initUI();

  els.btnSend.addEventListener("click", handleSend);
  els.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  });
  els.input.addEventListener("input", () => {
    els.input.style.height = "28px";
    els.input.style.height = Math.min(els.input.scrollHeight, 160) + "px";
    els.input.style.overflowY = els.input.scrollHeight > 160 ? "auto" : "hidden";
  });

  els.btnAt.addEventListener("click", (e) => {
    e.stopPropagation();
    els.atPopup.classList.toggle("show");
    if (els.atPopup.classList.contains("show")) {
      const rect = els.btnAt.getBoundingClientRect();
      els.atPopup.style.left = rect.left + "px";
      els.atPopup.style.bottom = (window.innerHeight - rect.top + 8) + "px";
    }
  });

  els.overlay.addEventListener("click", () => {
    document.querySelectorAll(".iframe-wrapper.active").forEach(el => el.classList.remove("active"));
    els.overlay.classList.remove("active");
  });

  document.addEventListener("click", (e) => {
    if (!els.btnAt.contains(e.target) && !els.atPopup.contains(e.target)) els.atPopup.classList.remove("show");
  });

  els.chat.addEventListener("scroll", () => {
    userScrolledUp = (els.chat.scrollHeight - els.chat.scrollTop - els.chat.clientHeight) > 100;
    updateFabBottom();
    markVisibleMessagesRead();
    updateUnreadFab();
  });

  els.fabBottom.addEventListener("click", () => { userScrolledUp = false; scrollToBottom(); });
  els.fabUnread.addEventListener("click", () => {
    if (firstUnreadMsgId) {
      scrollToMsg(firstUnreadMsgId);
      readMsgIds.add(firstUnreadMsgId);
      firstUnreadMsgId = null;
      updateUnreadFab();
    }
  });
  updateFabBottom();

  setInterval(() => {
    PLATFORMS.forEach(p => {
      const iframe = document.getElementById(`iframe-${p.id}`);
      if (iframe && iframe.contentWindow) {
        iframe.contentWindow.postMessage({ type: "CHECK_LOGIN" }, "*");
        iframe.contentWindow.postMessage({ type: "GET_CURRENT_URL" }, "*");
      }
    });
  }, 5000);

  PLATFORMS.forEach(p => {
    const iframe = document.getElementById(`iframe-${p.id}`);
    if (iframe) {
      iframe.addEventListener('load', () => {
        setTimeout(() => {
          iframe.contentWindow.postMessage({ type: "PING" }, "*");
          iframe.contentWindow.postMessage({ type: "GET_CURRENT_URL" }, "*");
        }, 1500);
      });
    }
  });

  setTimeout(() => { markVisibleMessagesRead(); updateUnreadFab(); updateAtUI(); }, 500);

  // 离开网页提示：防止手机端下拉刷新导致聊天记录丢失
  window.addEventListener('beforeunload', (e) => {
    e.preventDefault();
    e.returnValue = '确定要离开吗？聊天记录将会丢失。';
    return e.returnValue;
  });

  // 获取你的滚动容器元素
  const scrollContainer = document.querySelector('#atBar');

  // 监听鼠标滚轮事件 → 转为横向滚动
  scrollContainer.addEventListener('wheel', (e) => {
    // 阻止默认上下滚动
    e.preventDefault();
    // 滚轮控制横向滚动（deltaY = 滚轮滚动距离）
    scrollContainer.scrollLeft += e.deltaY;
  });

});
