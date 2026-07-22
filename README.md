# 📡 LAN Messenger

A lightweight, zero-configuration real-time text chat web application for local area networks (WiFi / LAN). Built with **Node.js**, **Express**, and standard **WebSockets** (`ws`).

No internet connection, external APIs, cloud databases, or client software installations are required. Anyone connected to the same WiFi network can open the app in any modern web browser to chat in real time.

---

## 🚀 Quick Start

### 1. Prerequisites
- [Node.js](https://nodejs.org/) (v16 or higher recommended) installed on the host machine.

### 2. Installation
Open a terminal in the project directory and run:

```bash
npm install
```

### 3. Start the Server
Run the startup command:

```bash
npm start
```
*(Or directly with `node server.js`)*

Upon startup, the server will output its local IP addresses in the console:

```text
==================================================
  📡 LAN MESSENGER SERVER IS RUNNING
==================================================
 Local Access:    http://localhost:3000

 Network Access (Share this link with WiFi users):
 ➜ http://192.168.1.50:3000
==================================================
```

---

## 📱 How Others Connect on WiFi

1. Make sure all devices (phones, laptops, tablets) are connected to the **same WiFi network** as the host.
2. Share the printed `http://<host-ip>:3000` address (e.g. `http://192.168.1.50:3000`).
3. Other users simply open that URL in their web browser (Chrome, Safari, Edge, Firefox, etc.).
4. Type in a **Display Name** and click **Join Room**.

---

## ✨ Features

- **Zero External Dependencies at Runtime**: 100% offline local network communication.
- **In-Memory Store**: Chat messages and active user lists are kept strictly in server memory.
- **Recent Message History**: Newly joined users automatically receive the last 50 chat messages so they can catch up on context.
- **Live Presence**: Real-time "Who's Online" list showing active users with color-coded avatar initial chips.
- **Typing Indicators**: Displays when other users are currently typing a message.
- **Offline Audio Cues**: Synthesized notification chimes built using Web Audio API (no external sound files required).
- **Resilient WebSockets**: Includes ping-pong heartbeats to prune dropped connections and auto-reconnect backoff on the client.
- **Responsive Dark Theme**: Modern glassmorphic interface designed for both desktop browsers and mobile screens.

---

## 🛠️ Troubleshooting

### Cannot connect from another device on WiFi?
1. **Firewall Blocking Port 3000**:
   - **Windows**: When starting Node.js for the first time, Windows Defender Firewall may prompt to allow access. Make sure to check **Private networks (such as home or work network)** and click *Allow access*.
   - If blocked manually, open Windows Firewall Settings -> Allow an app through Windows Firewall -> ensure Node.js is allowed on Private networks, or open inbound TCP port `3000`.
   - **macOS / Linux**: Ensure `ufw` or local firewalls allow incoming connections on port `3000`:
     ```bash
     sudo ufw allow 3000/tcp
     ```

2. **Different WiFi Networks or Guest Network Isolation**:
   - Ensure all devices are on the exact same WiFi access point.
   - Some router "Guest WiFi" networks enable *AP Isolation*, which prevents devices on the network from talking directly to each other. Connect to the primary home/office WiFi network instead.

---

## 📁 Project Structure

```text
lan-messenger/
├── server.js          # Express server & WebSocket communication logic
├── package.json       # Node project configuration & dependencies
├── README.md          # Project documentation
└── public/            # Static frontend assets served by Express
    ├── index.html     # HTML5 structure & join modal
    ├── style.css      # Custom dark theme styles & animations
    └── app.js         # Client-side WebSocket & UI interaction logic
```

---

## 📄 License
MIT License
