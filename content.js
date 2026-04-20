// 平台配置来自 platform-config.js
const CONFIG = getPlatformConfigByHostname(window.location.hostname);

// 检查 class 是否匹配排除规则
function classMatchesPattern(className, patterns) {
  if (!className || !patterns || patterns.length === 0) return false;
  const classes = className.split(/\s+/);
  for (const cls of classes) {
    for (const pattern of patterns) {
      if (pattern.endsWith('*')) {
        const prefix = pattern.slice(0, -1);
        if (cls.startsWith(prefix)) return true;
      } else {
        if (cls === pattern) return true;
      }
    }
  }
  return false;
}

// 克隆元素并排除匹配的元素及其子树
function cloneAndExclude(el, patterns) {
  if (!el || !patterns || patterns.length === 0) return el.cloneNode(true);
  const clone = el.cloneNode(true);
  const toRemove =[];
  function walk(node) {
    if (node.nodeType !== 1) return;
    // 使用 getAttribute 避免 SVG className 对象问题
    const cls = node.getAttribute('class');
    if (cls && classMatchesPattern(cls, patterns)) {
      toRemove.push(node);
      // 不再遍历子节点 - 整个子树会随着父元素一起被移除
      return;
    }
    const children = Array.from(node.childNodes);
    for (const child of children) walk(child);
  }
  walk(clone);
  for (const node of toRemove) {
    if (node.parentNode) node.parentNode.removeChild(node);
  }
  return clone;
}

// 初始化 Turndown + GFM 插件
let td = null;
function initTurndown() {
  if (td || typeof TurndownService === 'undefined') return;
  try {
    td = new TurndownService({
      headingStyle: 'atx',
      bulletListMarker: '-',
      codeBlockStyle: 'fenced',
      fence: '```',
      emDelimiter: '*',
      strongDelimiter: '**'
    });
    // 启用 GFM 插件
    if (typeof turndownPluginGfm !== 'undefined') {
      td.use(turndownPluginGfm.gfm);
    }

    // 自定义代码块规则：处理标准 <pre><code>
    // 优先级必须高于 GFM 插件的规则
    td.addRule('fencedCodeBlock', {
      priority: 100,
      filter: function (node) {
        // 只匹配有 code 子元素且不是 GFM 错误处理的
        return node.nodeName === 'PRE' && 
               node.querySelector('code') && 
               !node.hasAttribute('data-gfm-keep');
      },
      replacement: function (content, node) {
        const codeEl = node.querySelector('code');
        if (!codeEl) return content;

        let lang = '';
        const cls = codeEl.getAttribute('class') || '';
        const match = cls.match(/language-(\S+)/);
        if (match) lang = match[1];

        let code = codeEl.textContent || codeEl.innerText || content;
        return '\n```' + lang + '\n' + code + '\n```\n';
      }
    });

    console.log(`[${CONFIG.id}] Turndown + GFM initialized`);
  } catch (e) {
    console.error(`[${CONFIG.id}] Turndown init failed:`, e);
  }
}

function htmlToMarkdown(html) {
  if (!html) return null;
  initTurndown();
  if (!td) return null;
  try {
    return td.turndown(html);
  } catch (e) {
    console.error("Turndown error:", e);
    return null;
  }
}

// 递归获取元素内的所有文本（用于 DeepSeek 代码块提取）
function getTextContent(el) {
  let text = '';
  el.childNodes.forEach(node => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      text += getTextContent(node);
    }
  });
  return text;
}

function getReplyMarkdown(index = -1) {
  if (!CONFIG) return "（无法获取回复内容）";
  try {
    let el;
    if (index !== -1) {
      const els = document.querySelectorAll(CONFIG.messageSelector);
      if (els && els.length > index) {
        el = els[index];
      }
    }
    
    if (!el) {
      el = CONFIG.getLastMessageEl();
    }

    if (!el) {
      console.warn(`[${CONFIG.id}] getLastMessageEl returned null`);
      return "（无法获取回复内容）";
    }
    // 清理干扰元素
    const clone = cloneAndExclude(el, CONFIG.excludeClassPrefixes);
    // 额外清理按钮等
    clone.querySelectorAll('button, [class*="copy"], [class*="toolbar"], [class*="action-bar"],[class*="feedback"], [class*="regenerate"], [class*="icon-wrapper"]').forEach(e => e.remove());

    // 直接检查 clone.innerHTML 用于调试
    console.log(`[${CONFIG.id}] clone.innerHTML sample:`, clone.innerHTML.substring(0, 500));

    // 预处理 Qwen Monaco 代码块：在 Turndown 之前提取纯代码文本
    clone.querySelectorAll('pre.qwen-markdown-code').forEach(pre => {
      const viewLines = pre.querySelectorAll('.view-line');
      if (viewLines.length === 0) return;

      // 提取语言
      let lang = '';
      const codeBody = pre.querySelector('.qwen-markdown-code-body');
      if (codeBody) {
        const cls = codeBody.getAttribute('class') || '';
        const match = cls.match(/\b(python|javascript|typescript|java|cpp|c|go|rust|ruby|php|swift|kotlin|bash|shell|html|css|json|yaml|sql)\b/);
        if (match) lang = match[1];
      }

      // 提取每一行纯文本
      let code = '';
      viewLines.forEach(line => {
        let lineText = line.innerHTML;
        lineText = lineText.replace(/&nbsp;/g, ' ');
        lineText = lineText.replace(/<[^>]+>/g, '');
        lineText = lineText.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
        code += lineText + '\n';
      });

      if (code.trim()) {
        // 用纯文本代码块替换整个 <pre> 元素
        const codeBlock = document.createElement('pre');
        const codeEl = document.createElement('code');
        if (lang) codeEl.className = 'language-' + lang;
        codeEl.textContent = code;
        codeBlock.appendChild(codeEl);
        pre.parentNode.replaceChild(codeBlock, pre);
      }
    });

    // 预处理 DeepSeek 代码块：提取纯代码文本
    clone.querySelectorAll('.ds-markdown .md-code-block').forEach(codeBlockWrapper => {
      // 查找实际的 <pre> 元素
      const preEl = codeBlockWrapper.querySelector('pre');
      if (!preEl) return;

      // 提取语言
      let lang = '';
      const langSpan = codeBlockWrapper.querySelector('.d813de27');
      if (langSpan) {
        lang = langSpan.textContent.trim().toLowerCase();
        // 映射到标准语言标识符
        const langMap = {
          'python': 'python',
          'go': 'go',
          'java': 'java',
          'javascript': 'javascript',
          'typescript': 'typescript',
          'cpp': 'cpp',
          'c': 'c',
          'rust': 'rust',
          'ruby': 'ruby',
          'php': 'php',
          'swift': 'swift',
          'kotlin': 'kotlin',
          'bash': 'bash',
          'shell': 'bash',
          'html': 'html',
          'css': 'css',
          'json': 'json',
          'yaml': 'yaml',
          'sql': 'sql'
        };
        lang = langMap[lang] || lang;
      }

      // 提取代码内容
      let code = preEl.textContent || preEl.innerText || '';
      if (code.trim()) {
        // 用纯文本代码块替换整个结构
        const newCodeBlock = document.createElement('pre');
        const codeEl = document.createElement('code');
        if (lang) codeEl.className = 'language-' + lang;
        codeEl.textContent = code;
        newCodeBlock.appendChild(codeEl);
        codeBlockWrapper.parentNode.replaceChild(newCodeBlock, codeBlockWrapper);
      }
    });

    // 预处理 Qwen 表格：移除 <th>/<td> 内部的 <div> 包装层，避免 Turndown 产生多余换行
    clone.querySelectorAll('table.qwen-markdown-table th, table.qwen-markdown-table td').forEach(cell => {
      const innerDiv = cell.querySelector(':scope > div');
      if (innerDiv) {
        // 将 innerDiv 的子节点移到 cell 中，然后移除 innerDiv
        while (innerDiv.firstChild) {
          cell.insertBefore(innerDiv.firstChild, innerDiv);
        }
        innerDiv.remove();
      }
      // 移除 <span class="qwen-markdown-text"> 包装，保留纯文本
      const textSpan = cell.querySelector(':scope > span.qwen-markdown-text');
      if (textSpan) {
        while (textSpan.firstChild) {
          cell.insertBefore(textSpan.firstChild, textSpan);
        }
        textSpan.remove();
      }
    });

    // 移除表格外层包装 div，让 <table> 直接暴露给 Turndown
    clone.querySelectorAll('.qwen-markdown-table-wrapper').forEach(wrapper => {
      const table = wrapper.querySelector('table.qwen-markdown-table');
      if (table && wrapper.parentNode) {
        wrapper.parentNode.replaceChild(table, wrapper);
      }
    });

    console.log(`[${CONFIG.id}] clone.innerHTML length:`, clone.innerHTML.length);
    console.log(`[${CONFIG.id}] clone.innerText length:`, (clone.innerText || '').length);
    // 调试：检查代码块是否保留
    const pres = clone.querySelectorAll('pre');
    console.log(`[${CONFIG.id}] <pre> elements found:`, pres.length);
    pres.forEach((pre, i) => {
      const code = pre.querySelector('code');
      console.log(`[${CONFIG.id}] pre[${i}] innerHTML:`, (pre.innerHTML || '').substring(0, 100), '| code exists:', !!code);
    });

    const md = htmlToMarkdown(clone.innerHTML);
    console.log(`[${CONFIG.id}] markdown length:`, (md || '').length);
    if (md) {
      // 输出前 500 字符用于调试
      console.log(`[${CONFIG.id}] markdown preview:`, md.substring(0, 500));
    }
    if (md && md.trim().length > 0) return md.trim();

    // 兜底：使用已过滤的 clone 的 innerText
    const text = clone.innerText?.trim();
    console.log(`[${CONFIG.id}] fallback text length:`, (text || '').length);
    if (text && text.length > 0) return text;

    return "（无法获取回复内容）";
  } catch (e) {
    console.error(`[${CONFIG.id}] getReplyMarkdown error:`, e);
    return "（无法获取回复内容）";
  }
}

function init() {
  if (!CONFIG) {
    console.log("Unknown host:", window.location.hostname);
    return;
  }

  console.log(`[${CONFIG.id}] Content script loaded on ${window.location.href}`);

  let prevIsReplying = false;
  let lastLoginStatus = null;
  let canFinishReply = false;
  let lastReportedUrl = window.location.href;

  function checkUrlChange() {
    if (window.location.href !== lastReportedUrl) {
      lastReportedUrl = window.location.href;
      window.parent.postMessage({ type: "URL_REPORT", platform: CONFIG.id, url: lastReportedUrl }, "*");
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const { type, payload } = event.data || {};
    if (type === "SEND_MESSAGE") handleSendMessage(payload);
    else if (type === "CHECK_LOGIN") checkLoginStatus();
    else if (type === "PING") window.parent.postMessage({ type: "PONG", platform: CONFIG.id }, "*");
    else if (type === "GET_CURRENT_URL") window.parent.postMessage({ type: "URL_REPORT", platform: CONFIG.id, url: window.location.href }, "*");
    else if (type === "REFRESH_MESSAGE") {
      const md = getReplyMarkdown(payload.index);
      window.parent.postMessage({ type: "REPLY_UPDATED", platform: CONFIG.id, text: md, msgId: payload.msgId }, "*");
    }
  });

  function checkLoginStatus() {
    try {
      const isLoggedIn = !!document.querySelector(CONFIG.loginCheck);
      if (isLoggedIn !== lastLoginStatus) {
        lastLoginStatus = isLoggedIn;
        window.parent.postMessage({ type: "STATUS_UPDATE", platform: CONFIG.id, isLoggedIn }, "*");
      }
    } catch (e) { console.error("Login check error:", e); }
  }

  // --- 🌟 改进的防抖与内容状态确认机制 ---
  let stableCheckTimer = null;
  // 连续 5 次（5 * 500ms = 2.5秒）检测到“按钮空闲 + 气泡内容长度无变化”，才认为回复真正结束。
  // 这可以极大改善因网络波动、DOM刷新、前端打字机动画未跑完导致的一半截断问题。
  const STABLE_REQUIRED_COUNT = 5; 

  function checkReplyStatus() {
    try {
      const isIdle = CONFIG.statusCheck();
      const isCurrentlyReplying = !isIdle;
      
      if (!canFinishReply) return;

      if (isCurrentlyReplying) {
        // 如果再次检测到是在回复中，立刻清除稳定性检查计时器（防抖核心）
        if (stableCheckTimer) {
          clearInterval(stableCheckTimer);
          stableCheckTimer = null;
          console.log(`[${CONFIG.id}] Reply resumed, cancelled stable check.`);
        }
        
        if (!prevIsReplying) {
          // 状态跃迁：刚开始回复
          window.parent.postMessage({ type: "REPLY_STARTED", platform: CONFIG.id }, "*");
          prevIsReplying = true;
        }
      } else {
        // 检测到空闲（可能是真结束，也可能是DOM刷新造成的假空闲按钮）
        if (prevIsReplying && !stableCheckTimer) {
          console.log(`[${CONFIG.id}] Button appears idle, starting double-check stability timer...`);
          
          let stableCount = 0;
          let lastContentLength = -1;
          
          // 开启循环检测机制
          stableCheckTimer = setInterval(() => {
            // 1. 再次确认按钮状态：如果期间内按钮又变回了“回复中”，说明只是假动作闪烁，中断本轮检查
            if (!CONFIG.statusCheck()) {
               clearInterval(stableCheckTimer);
               stableCheckTimer = null;
               console.log(`[${CONFIG.id}] Button active again, aborting stable check.`);
               return;
            }

            // 2. 验证气泡字数稳定性：后端可能吐完数据了导致按钮空闲，但前端打字机效果还在慢慢渲染
            const el = CONFIG.getLastMessageEl();
            // 使用 innerText 可以过滤掉纯HTML标签变化，精准计算肉眼可见的字数变化
            const currentLength = el ? (el.innerText || '').length : 0;

            if (lastContentLength !== currentLength) {
               // 字数还在变化，说明依然在生成中，重置稳定计数器
               lastContentLength = currentLength;
               stableCount = 0; 
               // console.log(`[${CONFIG.id}] Content growing, resetting stable count. Length: ${currentLength}`);
            } else {
               stableCount++;
               if (stableCount >= STABLE_REQUIRED_COUNT) {
                 // 按钮和文本长度连续 2.5 秒不再发生变化，我们才安全地认为真正结束了
                 clearInterval(stableCheckTimer);
                 stableCheckTimer = null;
                 prevIsReplying = false;
                 
                 const lastEl = CONFIG.getLastMessageEl();
                 const els = document.querySelectorAll(CONFIG.messageSelector);
                 const index = Array.from(els).indexOf(lastEl);
                 
                 const md = getReplyMarkdown(index);
                 window.parent.postMessage({ type: "REPLY_FINISHED", platform: CONFIG.id, text: md, index: index }, "*");
                 console.log(`[${CONFIG.id}] Reply officially finished and extracted with index ${index}.`);
               }
            }
          }, 500);
        }
      }
    } catch (e) { console.error("Status check error:", e); }
  }

  async function handleSendMessage(text) {
    try {
      // 优先使用自定义 sendMessage 函数写入内容
      if (CONFIG.sendMessage) {
        CONFIG.sendMessage(text);
      } else {
        // 默认 textarea 方法
        const textarea = document.querySelector(CONFIG.input);
        if (!textarea) {
          window.parent.postMessage({ type: "SEND_ERROR", platform: CONFIG.id, error: "输入框未找到" }, "*");
          return;
        }
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
        nativeInputValueSetter.call(textarea, text);
        textarea.dispatchEvent(new Event("input", { bubbles: true, cancelable: true }));
        textarea.dispatchEvent(new Event("change", { bubbles: true }));
        textarea.focus();
      }

      // 点击发送按钮（共用逻辑）
      setTimeout(() => {
        const btn = document.querySelector(CONFIG.sendBtn);
        if (btn) {
          btn.click();
          canFinishReply = false;
          prevIsReplying = false;
          // 发送前清除任何可能正在进行的结束检查器
          if (stableCheckTimer) {
             clearInterval(stableCheckTimer);
             stableCheckTimer = null;
          }
          // 给予 1500ms 的缓冲期，防止由于网络极慢造成的按钮迟迟没变成“回复中”，结果提前判定为空闲
          setTimeout(() => { canFinishReply = true; checkReplyStatus(); }, 1500);
        } else {
          window.parent.postMessage({ type: "SEND_ERROR", platform: CONFIG.id, error: "发送按钮未找到" }, "*");
        }
      }, 150);
    } catch (e) { console.error("Send message error:", e); }
  }

  const observer = new MutationObserver(() => { checkLoginStatus(); checkReplyStatus(); checkUrlChange(); });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'disabled'] });

  setTimeout(() => { checkLoginStatus(); checkReplyStatus(); checkUrlChange(); }, 1000);
  setInterval(() => { checkLoginStatus(); checkReplyStatus(); checkUrlChange(); }, 2000);
}

init();