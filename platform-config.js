// ==========================================================
// 统一平台配置
// 新增平台只需在此数组中添加一项，然后更新 manifest.json 即可
// {
//   id: "abc",                          // 唯一标识，必须与 hostname 映射对应
//   name: "abc",                        // 显示名
//   icon: "https://....png",                 // 图标 URL
//   url: "https://....",        // iframe 初始地址
//   hostname: "xxx.xxx.xxx",            // 域名，content.js 靠这个匹配
//   loginCheck: "[name='Setting']",          // 登录检测选择器
//   input: "",                // 输入框选择器（使用自定义 sendMessage 时留空）
//   sendBtn: ".send-button-container",                // 发送按钮选择器
//   excludeClassPrefixes: ['toolcall-title-name-text'], // 提取回复时排除的元素
//   statusCheck: () => {                 // 判断是否空闲
//     return !!document.querySelector('[name="Send"]');
//   },
//   getLastMessageEl: () => {            // 获取最后一条消息元素
//     const els = document.querySelectorAll('.segment-content-box');
//     return els.length > 0 ? els[els.length - 1] : null;
//   },
//   sendMessage: (text) => {             // 自定义输入框写入方法(可选，可删除)
//     const editor = document.querySelector('.chat-input-editor');
//     if (!editor) return;
//     editor.focus();
//     document.execCommand('selectAll', false, null);
//     document.execCommand('insertText', false, text);
//   }
// }
// ==========================================================

const PLATFORMS = [
  {
    id: "doubao",
    name: "豆包",
    icon: "https://lf-flow-web-cdn.doubao.com/obj/flow-doubao/doubao/chat/favicon.png",
    url: "https://www.doubao.com/chat/",
    hostname: "www.doubao.com",
    // ---- content.js 专用 ----
    loginCheck: '.object-cover',
    input: 'textarea',
    sendBtn: '#flow-end-msg-send',
    messageSelector: '.item-kDun2N',
    excludeClassPrefixes: ['header-wrapper*'],
    statusCheck: () => {
      const hasVoice = !!document.querySelector('[data-state="inactive"]');
      return hasVoice
    },
    getLastMessageEl: function() {
      const els = document.querySelectorAll(this.messageSelector);
      return els.length > 0 ? els[els.length - 1] : null;
    }
  },
  {
    id: "qwen",
    name: "Qwen",
    icon: "https://assets.alicdn.com/g/qwenweb/qwen-chat-fe/0.2.30/favicon.png",
    url: "https://chat.qwen.ai/",
    hostname: "chat.qwen.ai",
    // ---- content.js 专用 ----
    loginCheck: '[alt="User profile"]',
    input: "textarea.message-input-textarea",
    sendBtn: ".send-button",
    messageSelector: '.chat-response-message',
    excludeClassPrefixes: ['qwen-markdown-code-header', 'lower-center-item-label', 'qwen-chat-thinking-status-card-title-text','response-message-footer'],
    statusCheck: () => {
      return !!document.getElementsByClassName("send-button")[0];
    },
    getLastMessageEl: function() {
      const els = document.querySelectorAll(this.messageSelector);
      return els.length > 0 ? els[els.length - 1] : null;
    }
  },
  {
    id: "kimi",                          // 唯一标识，必须与 hostname 映射对应
    name: "Kimi",                        // 显示名
    icon: "https://statics.moonshot.cn/kimi-web-seo/assets/kimi-logo-CegIMkbU.png",                 // 图标 URL
    url: "https://www.kimi.com/",        // iframe 初始地址
    hostname: "www.kimi.com",            // 域名，content.js 靠这个匹配
    loginCheck: '[name="Setting"]',          // 登录检测选择器
    input: "",                // 输入框选择器（使用自定义 sendMessage 时留空）
    sendBtn: ".send-button-container",                // 发送按钮选择器
    messageSelector: '.segment-content-box',
    excludeClassPrefixes: ['toolcall-title-name-text', 'toolcall-title-container','segment-code-header-content'], // 提取回复时排除的元素
    statusCheck: () => {                 // 判断是否空闲
      return !!document.querySelector('[name="Send"]');
    },
    getLastMessageEl: function() {            // 获取最后一条消息元素
      const els = document.querySelectorAll(this.messageSelector);
      return els.length > 0 ? els[els.length - 1] : null;
    },
    sendMessage: (text) => {             // 自定义输入框写入方法
      const editor = document.querySelector('.chat-input-editor');
      if (!editor) return;
      editor.focus();
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, text);
    }
  },
  {
    id: "deepseek",                          // 唯一标识，必须与 hostname 映射对应
    name: "deepseek",                        // 显示名
    icon: "https://cdn.deepseek.com/chat/icon.png",                 // 图标 URL
    url: "https://chat.deepseek.com/",        // iframe 初始地址
    hostname: "chat.deepseek.com",            // 域名，content.js 靠这个匹配
    loginCheck: "._9d8da05",          // 登录检测选择器
    input: "textarea",                // 输入框选择器（使用自定义 sendMessage 时留空）
    sendBtn: "._52c986b",                // 发送按钮选择器
    messageSelector: '.ds-message',
    excludeClassPrefixes: ['_74c0879','f93f59e4'], // 提取回复时排除的元素
    statusCheck: () => {                 // 判断是否空闲
      return !!document.querySelector('path[d="M8.3125 0.981587C8.66767 1.0545 8.97902 1.20558 9.2627 1.43374C9.48724 1.61438 9.73029 1.85933 9.97949 2.10854L14.707 6.83608L13.293 8.25014L9 3.95717V15.0431H7V3.95717L2.70703 8.25014L1.29297 6.83608L6.02051 2.10854C6.26971 1.85933 6.51277 1.61438 6.7373 1.43374C6.97662 1.24126 7.28445 1.04542 7.6875 0.981587C7.8973 0.94841 8.1031 0.956564 8.3125 0.981587Z"]');
    },
    getLastMessageEl: function() {            // 获取最后一条消息元素
      const els = document.querySelectorAll(this.messageSelector);
      return els.length > 0 ? els[els.length - 1] : null;
    }
  }
];

// content.js 用：按 hostname 获取当前平台配置
function getPlatformConfigByHostname(hostname) {
  return PLATFORMS.find(p => p.hostname === hostname) || null;
}
