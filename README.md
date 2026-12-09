# Max Power AI

A local AI chat website built with React, Tailwind CSS, FastAPI, SQLite, and Ollama. Conversations are stored in a local SQLite database, and prompts are sent to your local Ollama server.

## Requirements

- Python 3.10 or newer
- Node.js 20.19+ or 22.12+
- [Ollama](https://ollama.com/) installed and running
- The Qwen2.5 7B model, distributed under the Apache 2.0 license

## Start Ollama

Download the model once:

    ollama pull qwen2.5:7b

Keep Ollama running. Its default API address is http://localhost:11434.

## Start the backend

From the project root:

    python -m venv .venv

Activate the environment, then install and start the API:

    python -m pip install -r backend/requirements.txt
    python -m uvicorn backend.app.main:app --reload --port 8000

On Windows PowerShell, activate with:

    .\.venv\Scripts\Activate.ps1

On macOS or Linux, use:

    source .venv/bin/activate

The API stores conversations in backend/data/maxpower.db. Set OLLAMA_BASE_URL, OLLAMA_MODEL, or DATABASE_PATH to override the defaults.

## Start the frontend

In a second terminal:

    cd frontend
    npm install
    npm run dev

Open the local URL printed by Vite, usually http://localhost:5173.

## API

- GET /api/health
- GET /api/conversations
- POST /api/conversations
- GET /api/conversations/{id}/messages
- DELETE /api/conversations/{id}
- POST /api/chat/stream (Server-Sent Events)

The Qwen2.5 7B model variant is licensed under Apache 2.0; see its model card for terms.
## Share a temporary public demo URL for free

This uses your PC to run the app and Ollama. Keep Ollama, FastAPI, Vite, and the ngrok tunnel running while people use the link. The ngrok free plan provides an assigned ngrok-free.app URL, with monthly request and bandwidth limits.

1. Create a free ngrok account and install the Windows CLI from https://ngrok.com/download/windows.
2. Add your ngrok authtoken in PowerShell (keep the token private):

       ngrok config add-authtoken YOUR_TOKEN

3. Copy the assigned hostname from your ngrok dashboard, without https://.
4. In one terminal, start FastAPI from the project root:

       python -m uvicorn backend.app.main:app --port 8000

5. In a second terminal, start Vite with that hostname:

       cd frontend
       $env:MAXPOWER_TUNNEL_HOST = "your-assigned-name.ngrok-free.app"
       npm.cmd run dev

6. In a third terminal, start the tunnel:

       ngrok http 5173

Open the HTTPS URL printed by ngrok. On the first visit, ngrok may show a confirmation page before opening the site. Anyone with the link can access the demo; stop the tunnel when you are finished sharing it.

Cloudflare Quick Tunnels are not suitable for this app because they do not support its streamed chat responses.

