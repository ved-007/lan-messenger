/**
 * LAN Messenger - Server Entry Point
 * 
 * Features:
 * - Serves static frontend assets (HTML/CSS/JS) via Express
 * - WebSockets (ws) for real-time bi-directional messaging and presence
 * - Automatic Local Network IP discovery (IPv4)
 * - In-memory message history buffer (last 50 messages)
 * - Heartbeat ping-pong mechanism to handle ghost disconnects
 */

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const MAX_HISTORY = 50;

// Vibrant avatar color palette for connected users
const USER_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6',
  '#06b6d4', '#f97316', '#14b8a6', '#6366f1', '#e11d48'
];

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Serve static frontend files from 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

// In-memory data store (no database required for LAN chat)
const clients = new Map(); // socket -> { id, name, color, joinedAt }
const messageHistory = []; // Stores last MAX_HISTORY messages

/**
 * Get local IPv4 addresses of this machine for LAN sharing
 */
function getLocalIpAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];

  for (const interfaceName in interfaces) {
    for (const net of interfaces[interfaceName]) {
      // Filter for IPv4 and non-internal (skip loopback 127.0.0.1)
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }

  return addresses;
}

/**
 * Broadcast payload to all connected clients (or filter out optional exclude socket)
 */
function broadcast(payload, excludeWs = null) {
  const json = JSON.stringify(payload);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN && client !== excludeWs) {
      client.send(json);
    }
  });
}

/**
 * Get clean list of active online users
 */
function getOnlineUsers() {
  const users = [];
  for (const clientInfo of clients.values()) {
    if (clientInfo.name) {
      users.push({
        id: clientInfo.id,
        name: clientInfo.name,
        color: clientInfo.color,
        joinedAt: clientInfo.joinedAt
      });
    }
  }
  return users;
}

/**
 * Add a message to history and keep size <= MAX_HISTORY
 */
function recordMessage(msgObj) {
  messageHistory.push(msgObj);
  if (messageHistory.length > MAX_HISTORY) {
    messageHistory.shift();
  }
}

// Handle WebSocket connections
wss.on('connection', (ws) => {
  // Generate unique ID and assign random avatar color
  const clientId = crypto.randomUUID();
  const color = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
  
  // Store preliminary client info
  const clientInfo = {
    id: clientId,
    name: null,
    color: color,
    joinedAt: new Date().toISOString(),
    isAlive: true
  };
  
  clients.set(ws, clientInfo);

  // Configure ping-pong heartbeat listener
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  // Handle incoming messages from frontend
  ws.on('message', (rawMessage) => {
    try {
      const data = JSON.parse(rawMessage);

      switch (data.type) {
        case 'join': {
          const rawName = (data.name || '').trim();
          const cleanName = rawName.substring(0, 25) || `Guest_${clientId.substring(0, 4)}`;
          
          clientInfo.name = cleanName;
          
          // Send initial state back to the newly connected client
          ws.send(JSON.stringify({
            type: 'init',
            self: {
              id: clientInfo.id,
              name: clientInfo.name,
              color: clientInfo.color
            },
            users: getOnlineUsers(),
            history: messageHistory
          }));

          // Create system event message for user join
          const systemMsg = {
            id: crypto.randomUUID(),
            type: 'system',
            text: `${clientInfo.name} joined the chat`,
            timestamp: new Date().toISOString()
          };
          recordMessage(systemMsg);

          // Broadcast system message & updated online user list to everyone
          broadcast(systemMsg);
          broadcast({
            type: 'presence',
            users: getOnlineUsers()
          });
          break;
        }

        case 'chat_message': {
          if (!clientInfo.name) return; // Must have joined first

          const text = (data.text || '').trim();
          if (!text) return;

          // Limit message length to 2000 chars for safety
          const sanitizedText = text.substring(0, 2000);

          const chatMsg = {
            id: crypto.randomUUID(),
            type: 'chat_message',
            senderId: clientInfo.id,
            senderName: clientInfo.name,
            senderColor: clientInfo.color,
            text: sanitizedText,
            timestamp: new Date().toISOString()
          };

          recordMessage(chatMsg);
          broadcast(chatMsg);
          break;
        }

        case 'typing': {
          if (!clientInfo.name) return;
          // Broadcast typing status to everyone except sender
          broadcast({
            type: 'typing',
            senderId: clientInfo.id,
            senderName: clientInfo.name,
            isTyping: !!data.isTyping
          }, ws);
          break;
        }

        default:
          console.warn(`[WS] Unknown event type: ${data.type}`);
      }
    } catch (err) {
      console.error('[WS] Error processing message:', err.message);
    }
  });

  // Handle client disconnect
  const handleDisconnect = () => {
    const info = clients.get(ws);
    if (info) {
      clients.delete(ws);

      // If user had successfully joined with a name, notify others
      if (info.name) {
        const leaveMsg = {
          id: crypto.randomUUID(),
          type: 'system',
          text: `${info.name} left the chat`,
          timestamp: new Date().toISOString()
        };
        recordMessage(leaveMsg);
        broadcast(leaveMsg);
        broadcast({
          type: 'presence',
          users: getOnlineUsers()
        });
      }
    }
  };

  ws.on('close', handleDisconnect);
  ws.on('error', (err) => {
    console.error(`[WS] Socket error for ${clientInfo.name || 'unknown'}:`, err.message);
    handleDisconnect();
  });
});

// Periodic heartbeat interval to prune dead connections (every 30 seconds)
const heartbeatInterval = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      console.log('[WS] Terminating inactive connection');
      return ws.terminate();
    }
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

wss.on('close', () => {
  clearInterval(heartbeatInterval);
});

// Start HTTP & WebSocket server
server.listen(PORT, () => {
  const localIps = getLocalIpAddresses();

  console.log('\n==================================================');
  console.log('  📡 LAN MESSENGER SERVER IS RUNNING');
  console.log('==================================================');
  console.log(` Local Access:    http://localhost:${PORT}`);
  
  if (localIps.length > 0) {
    console.log('\n Network Access (Share this link with WiFi users):');
    localIps.forEach((ip) => {
      console.log(` ➜ http://${ip}:${PORT}`);
    });
  } else {
    console.log('\n ⚠️  No active LAN IPv4 network interfaces found.');
  }
  
  console.log('==================================================');
  console.log(' Press Ctrl+C to stop the server\n');
});
