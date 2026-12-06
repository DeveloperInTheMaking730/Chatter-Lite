# Chatter Lite Standalone WebSocket Server

Run this lightweight Node.js (`ws`) server locally to power 1-on-1 real-time messaging across different devices or browsers.

## Quick Start

1. Open a terminal and navigate to this folder:
   ```bash
   cd standalone-server
   ```

2. Install the `ws` dependency:
   ```bash
   npm install
   ```

3. Start the WebSocket server (defaults to port `8080`):
   ```bash
   npm start
   ```
   You should see:
   `Chatter Lite standalone WebSocket server running on ws://localhost:8080`

## Connecting the Frontend

1. Open Chatter Lite in two browser tabs (or on two machines on the same network).
2. Make sure the mode toggle is set to **WebSocket** (not Demo Mode).
3. Click the **Endpoint** button (or **Server Code** button) and set the URL to:
   ```
   ws://localhost:8080
   ```
4. Enter a display name on each client, share your 6-character Friend Code, and accept the incoming connection request to start chatting.
