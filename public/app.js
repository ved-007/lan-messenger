/**
 * LAN Messenger - Client Application Logic
 */

(function () {
  'use strict';

  // DOM Elements
  const joinModal = document.getElementById('join-modal');
  const joinForm = document.getElementById('join-form');
  const usernameInput = document.getElementById('username-input');

  const connectionBadge = document.getElementById('connection-badge');
  const connectionText = document.getElementById('connection-text');

  const userListEl = document.getElementById('user-list');
  const userCountEl = document.getElementById('user-count');
  const mobileUserCountEl = document.getElementById('mobile-user-count');
  const sidebarEl = document.getElementById('sidebar');
  const sidebarToggleBtn = document.getElementById('sidebar-toggle');

  const messagesContainer = document.getElementById('messages-container');
  const typingIndicator = document.getElementById('typing-indicator');
  const typingText = document.getElementById('typing-text');

  const messageForm = document.getElementById('message-form');
  const messageInput = document.getElementById('message-input');
  const sendBtn = document.getElementById('send-btn');

  // Application State
  let ws = null;
  let selfUser = null; // { id, name, color }
  let onlineUsers = [];
  let typingUsers = new Map(); // senderId -> timeoutId
  let isTyping = false;
  let typingTimeout = null;
  
  // Reconnection logic state
  let reconnectAttempts = 0;
  let reconnectTimer = null;
  const MAX_RECONNECT_DELAY = 10000; // max 10s

  // Audio synthesizer context for subtle sound notifications
  let audioCtx = null;

  function initAudio() {
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        audioCtx = new AudioContext();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  }

  /**
   * Play simple offline synthesized chimes using Web Audio API
   */
  function playSound(type) {
    if (!audioCtx) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      const now = audioCtx.currentTime;

      if (type === 'receive') {
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.1); // E5
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.start(now);
        osc.stop(now + 0.2);
      } else if (type === 'send') {
        osc.frequency.setValueAtTime(440, now); // A4
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
      } else if (type === 'join') {
        osc.frequency.setValueAtTime(329.63, now); // E4
        osc.frequency.exponentialRampToValueAtTime(523.25, now + 0.15); // C5
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.start(now);
        osc.stop(now + 0.25);
      }
    } catch (e) {
      // Ignore audio policy errors
    }
  }

  /**
   * Format ISO Timestamp into user-friendly time string (e.g. 10:14 AM)
   */
  function formatTime(isoString) {
    const date = new Date(isoString);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  /**
   * Sanitize text against XSS before inserting into DOM
   */
  function escapeHTML(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /**
   * Update header connection status badge
   */
  function setConnectionStatus(status, text) {
    connectionBadge.className = `connection-badge status-${status}`;
    connectionText.textContent = text;

    const isConnected = status === 'connected';
    messageInput.disabled = !isConnected || !selfUser;
    sendBtn.disabled = !isConnected || !selfUser;
  }

  /**
   * Connect to WebSocket server
   */
  function connectWebSocket() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${location.host}`;

    setConnectionStatus('reconnecting', 'Connecting...');

    try {
      ws = new WebSocket(wsUrl);
    } catch (e) {
      scheduleReconnect();
      return;
    }

    ws.onopen = function () {
      console.log('[WS] Connected to LAN server');
      reconnectAttempts = 0;
      setConnectionStatus('connected', 'Online');

      // If user had already specified a display name, re-send join event automatically
      if (selfUser && selfUser.name) {
        ws.send(JSON.stringify({
          type: 'join',
          name: selfUser.name
        }));
      }
    };

    ws.onmessage = function (event) {
      try {
        const data = JSON.parse(event.data);
        handleServerMessage(data);
      } catch (err) {
        console.error('[WS] Error parsing message:', err);
      }
    };

    ws.onclose = function () {
      console.warn('[WS] Socket closed');
      setConnectionStatus('disconnected', 'Disconnected');
      scheduleReconnect();
    };

    ws.onerror = function (err) {
      console.error('[WS] Socket error:', err);
      ws.close();
    };
  }

  /**
   * Exponential backoff reconnection scheduler
   */
  function scheduleReconnect() {
    if (reconnectTimer) clearTimeout(reconnectTimer);

    reconnectAttempts++;
    const delay = Math.min(1000 * Math.pow(1.5, reconnectAttempts), MAX_RECONNECT_DELAY);
    const seconds = Math.ceil(delay / 1000);

    setConnectionStatus('reconnecting', `Reconnecting in ${seconds}s...`);

    reconnectTimer = setTimeout(() => {
      connectWebSocket();
    }, delay);
  }

  /**
   * Process incoming WebSocket events from server
   */
  function handleServerMessage(data) {
    switch (data.type) {
      case 'init':
        selfUser = data.self;
        onlineUsers = data.users || [];
        renderUserList();

        // Enable input fields
        messageInput.disabled = false;
        sendBtn.disabled = false;
        messageInput.focus();

        // Render recent message history
        messagesContainer.innerHTML = '';
        if (data.history && data.history.length > 0) {
          data.history.forEach(msg => renderMessage(msg, false));
        } else {
          renderWelcomeBanner();
        }
        scrollToBottom();
        break;

      case 'presence':
        onlineUsers = data.users || [];
        renderUserList();
        break;

      case 'chat_message':
        renderMessage(data, true);
        scrollToBottom();

        // Play sound if incoming message from another user
        if (selfUser && data.senderId !== selfUser.id) {
          playSound('receive');
        }
        break;

      case 'system':
        renderSystemMessage(data);
        scrollToBottom();
        if (data.text.includes('joined')) {
          playSound('join');
        }
        break;

      case 'typing':
        handleTypingEvent(data);
        break;

      default:
        console.log('[WS] Unknown payload:', data);
    }
  }

  /**
   * Render online user sidebar list
   */
  function renderUserList() {
    userCountEl.textContent = onlineUsers.length;
    mobileUserCountEl.textContent = onlineUsers.length;
    userListEl.innerHTML = '';

    onlineUsers.forEach(user => {
      const isSelf = selfUser && user.id === selfUser.id;
      const initial = (user.name || '?').charAt(0).toUpperCase();

      const userEl = document.createElement('div');
      userEl.className = 'user-item';
      userEl.innerHTML = `
        <div class="user-avatar" style="background-color: ${user.color}">
          ${escapeHTML(initial)}
        </div>
        <span class="user-name">${escapeHTML(user.name)}</span>
        ${isSelf ? '<span class="you-tag">You</span>' : ''}
      `;
      userListEl.appendChild(userEl);
    });
  }

  /**
   * Render chat message bubble
   */
  function renderMessage(msg, animate = true) {
    // Remove welcome banner if present
    const banner = messagesContainer.querySelector('.welcome-banner');
    if (banner) banner.remove();

    if (msg.type === 'system') {
      renderSystemMessage(msg);
      return;
    }

    const isSelf = selfUser && msg.senderId === selfUser.id;
    const groupEl = document.createElement('div');
    groupEl.className = `message-group ${isSelf ? 'outgoing' : 'incoming'}`;
    if (!animate) groupEl.style.animation = 'none';

    groupEl.innerHTML = `
      <div class="message-meta">
        <span class="message-sender" style="color: ${isSelf ? 'var(--accent-color)' : msg.senderColor}">
          ${escapeHTML(msg.senderName)}
        </span>
        <span class="message-time">${formatTime(msg.timestamp)}</span>
      </div>
      <div class="message-bubble">${escapeHTML(msg.text)}</div>
    `;

    messagesContainer.appendChild(groupEl);
  }

  /**
   * Render system event notice (join/leave)
   */
  function renderSystemMessage(msg) {
    const sysEl = document.createElement('div');
    sysEl.className = 'system-message';
    sysEl.textContent = `${msg.text} • ${formatTime(msg.timestamp)}`;
    messagesContainer.appendChild(sysEl);
  }

  function renderWelcomeBanner() {
    messagesContainer.innerHTML = `
      <div class="welcome-banner">
        <div class="banner-icon">💬</div>
        <h3>Welcome to LAN Messenger</h3>
        <p>Connect with anyone on your local WiFi network. No internet or account required.</p>
      </div>
    `;
  }

  function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  /**
   * Handle user typing status indicators
   */
  function handleTypingEvent(data) {
    if (data.isTyping) {
      if (typingUsers.has(data.senderId)) {
        clearTimeout(typingUsers.get(data.senderId));
      }
      const timeoutId = setTimeout(() => {
        typingUsers.delete(data.senderId);
        updateTypingUI();
      }, 3000);

      typingUsers.set(data.senderId, timeoutId);
      typingUsers.set(`${data.senderId}_name`, data.senderName);
    } else {
      if (typingUsers.has(data.senderId)) {
        clearTimeout(typingUsers.get(data.senderId));
        typingUsers.delete(data.senderId);
      }
    }
    updateTypingUI();
  }

  function updateTypingUI() {
    const names = [];
    for (const [key, value] of typingUsers.entries()) {
      if (!key.endsWith('_name') && typeof value !== 'string') {
        const name = typingUsers.get(`${key}_name`);
        if (name) names.push(name);
      }
    }

    if (names.length === 0) {
      typingIndicator.classList.add('hidden');
    } else {
      typingIndicator.classList.remove('hidden');
      if (names.length === 1) {
        typingText.textContent = `${names[0]} is typing...`;
      } else if (names.length === 2) {
        typingText.textContent = `${names[0]} and ${names[1]} are typing...`;
      } else {
        typingText.textContent = `Several people are typing...`;
      }
    }
  }

  function sendTypingSignal(typingState) {
    if (!ws || ws.readyState !== WebSocket.OPEN || !selfUser) return;
    if (isTyping === typingState) return;

    isTyping = typingState;
    ws.send(JSON.stringify({
      type: 'typing',
      isTyping: typingState
    }));
  }

  // Event Listeners

  // Join Modal Submission
  joinForm.addEventListener('submit', function (e) {
    e.preventDefault();
    initAudio();

    const name = usernameInput.value.trim();
    if (!name) return;

    joinModal.classList.add('hidden');

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'join',
        name: name
      }));
    } else {
      // Connect first, then send join
      selfUser = { name: name };
      connectWebSocket();
    }
  });

  // Message Sending
  messageForm.addEventListener('submit', function (e) {
    e.preventDefault();
    const text = messageInput.value.trim();
    if (!text || !ws || ws.readyState !== WebSocket.OPEN || !selfUser) return;

    // Send message to server
    ws.send(JSON.stringify({
      type: 'chat_message',
      text: text
    }));

    messageInput.value = '';
    sendTypingSignal(false);
    playSound('send');
    messageInput.focus();
  });

  // Typing Input Handling
  messageInput.addEventListener('input', function () {
    sendTypingSignal(true);

    if (typingTimeout) clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      sendTypingSignal(false);
    }, 2000);
  });

  // Mobile Sidebar Toggle
  sidebarToggleBtn.addEventListener('click', function () {
    sidebarEl.classList.toggle('open');
  });

  // Close sidebar on click outside on mobile
  document.addEventListener('click', function (e) {
    if (window.innerWidth <= 768) {
      if (!sidebarEl.contains(e.target) && !sidebarToggleBtn.contains(e.target)) {
        sidebarEl.classList.remove('open');
      }
    }
  });

  // Initial setup: Focus username input on page load and connect socket
  window.addEventListener('DOMContentLoaded', function () {
    usernameInput.focus();
    connectWebSocket();
  });

})();
