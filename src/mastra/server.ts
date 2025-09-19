import express from "express";
import { buffettAgent } from "./agents/buffettAgent";
import dotenv from "dotenv";
dotenv.config();

console.log("Working directory:", process.cwd());
console.log("OPENAI_API_KEY:", process.env.OPENAI_API_KEY);


const app = express();
app.use(express.json());

// Add CORS headers for development
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
    return;
  }
  next();
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Chat endpoint with streaming
app.post("/chat", async (req, res) => {
  try {
    const { message } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    console.log("📨 Received message:", message);

    // Set up server-sent events
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    const stream = await buffettAgent.stream([
      { role: "user", content: message }
    ]);

    for await (const chunk of stream.textStream) {
      res.write(`data: ${JSON.stringify({ content: chunk, type: 'text' })}\n\n`);
    }

    res.write(`data: ${JSON.stringify({ type: 'end' })}\n\n`);
    res.end();
  } catch (error) {
    console.error("❌ Chat error:", error);
    res.write(`data: ${JSON.stringify({ 
      type: 'error', 
      error: 'Failed to process message' 
    })}\n\n`);
    res.end();
  }
});

// Non-streaming endpoint for testing
app.post("/chat-sync", async (req, res) => {
  try {
    const { message } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    console.log("📨 Received sync message:", message);

    const response = await buffettAgent.generate([
      { role: "user", content: message }
    ], {
      maxSteps: 5, // Allow the agent to use tools
    });

    res.json({
      message: response.text,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error("❌ Sync chat error:", error);
    res.status(500).json({ 
      error: "Failed to process message",
      details: error instanceof Error ? error.message : "Unknown error"
    });
  }
});

const PORT = process.env.PORT || 4111;

app.listen(PORT, () => {
  console.log(` Berkshire RAG Server running on http://localhost:${PORT}`);
  console.log(` Health check: http://localhost:${PORT}/health`);
  console.log(` Chat endpoint: POST http://localhost:${PORT}/chat`);
  console.log(` Sync chat endpoint: POST http://localhost:${PORT}/chat-sync`);
});