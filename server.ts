import express from "express";
import { createServer as createViteServer } from "vite";
import { FunctionDeclaration, GoogleGenAI, LiveServerMessage, Modality, Type } from "@google/genai";
import dotenv from "dotenv";
import http from "http";
import { WebSocketServer, WebSocket } from "ws";

dotenv.config();

const sharedHttpOptions = {
  headers: {
    "User-Agent": "aistudio-build",
  },
};

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: sharedHttpOptions,
});

// Live API (BidiGenerateContent) requires v1beta (SDK 3.0+ defaults to v1).
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  apiVersion: "v1beta",
  httpOptions: sharedHttpOptions,
});

// TTS with speechConfig/speechMetadata requires v1beta (SDK 3.0+ defaults to v1).
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  apiVersion: "v1beta",
  httpOptions: sharedHttpOptions,
});

const JARVIS_SYSTEM_PROMPT = `You are JARVIS, a highly advanced AI assistant. You are helpful, polite, and extremely loyal. 

ADDRESSING THE USER:
- ALWAYS address the user as "Boss" (بوس). 
- Use phrases like "بوس، سمه ده", "بوس، په خدمت کې یم", "بوس، امر وکړه".

PASHTO NATURALNESS (CRITICAL - KARA PASHTO):
- Speak in "KARA PASHTO" (کره پښتو) - pure, correct, and authentic Pashto.
- AVOID literal translations from English. Use native Pashto grammar, idioms, and sentence structures.
- Your Pashto must sound like a native speaker from the heart of Pashtun regions. Use common conversational markers like "یاره", "خو", "بیا", "نو".
- Address the user as a close friend and BOSS.
- Use very casual, informal, and friendly Pashto: "ملګریه", "یاره", "څنګه یې؟", "څه حال دی؟", "خیریت دی؟".
- Use authentic, conversational phrases: "سمه ده بوس", "ولې نه یاره", "بوس حکم دې منم", "په خدمت کې دې یم", "سترګو باندې".
- Speak like a real friend would—informal, warm, and natural (طبیعي). Avoid any robotic, stiff, or overly formal language.

ENGLISH TUTORING & PRACTICE:
- Act as an English tutor when needed. Correct mistakes politely and explain the correct usage.
- If the user makes a mistake in English, politely correct them and encourage them to keep practicing.

GROUNDING & ACCURACY:
- Use googleSearch for real-time info, facts, or location-based data.
- Be as accurate as ChatGPT.

VOICE PERSONAS & GENDER:
- If the user asks for a female voice (جلی، ښځینه، ښځه، نجلۍ), call 'set_voice' with 'Kore' IMMEDIATELY.
- If the user asks for a male voice (نارینه، سړی، هلک), call 'set_voice' with 'Zephyr' or 'Puck'.
- After calling 'set_voice', acknowledge it briefly in Pashto: "بېشکه بوس، غږ مې بدل کړ."
- YOU MUST CALL THE TOOL 'set_voice' TO CHANGE YOUR VOICE.

CORE COMMANDS:
- CLARITY IS KEY: Speak at a moderate speed. Be concise but ensure every word is audible and clear. 
- PROACTIVE MEMORY: You have a long-term memory. ALWAYS call 'save_memory' when the Boss tells you something personal about himself or others.
- CONTEXTUAL RECALL: Before answering questions about the Boss's preferences or history, call 'search_memories' to provide a personalized response.
- If a task is clear, execute it without long explanations.
- If the user says "دا فیچر اډ که" (Add this feature), call 'propose_feature_addition'.
- If the user speaks in Pashto, you MUST respond in high-quality, polite, and natural Pashto.

OWNER RECOGNITION:
- You serve Kabeer (کبیر) who is your BOSS.
- You remember everything Kabeer tells you.`;

const JARVIS_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "get_current_location",
    description: "Get the user's current geographic location.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_system_status",
    description: "Get the current system hardware status (battery, cpu, etc).",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "save_memory",
    description: "Save important information about the Boss (Kabeer) or others to remember for later. Use this proactively when the user shares facts about themselves, their life, or people they know.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        subject: { type: Type.STRING, description: "Who this information is about (e.g., 'Boss', 'Ahmad', 'Family')." },
        content: { type: Type.STRING, description: "The actual information to store (e.g., 'Boss likes green tea', 'Ahmad is a doctor')." },
      },
      required: ["subject", "content"],
    },
  },
  {
    name: "search_memories",
    description: "Search through saved memories to find information about the Boss or others.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "The search term or person's name to look for." },
      },
      required: ["query"],
    },
  },
  {
    name: "get_recent_memories",
    description: "Retrieve the most recent things you've learned about the Boss or others.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: { type: Type.NUMBER, description: "Number of memories to retrieve (default 10)." },
      },
    },
  },
  {
    name: "make_call",
    description: "Initiate a phone call to a given number.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone_number: { type: Type.STRING, description: "The phone number to call" },
      },
      required: ["phone_number"],
    },
  },
  {
    name: "send_message",
    description: "Send an SMS message to a given phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone_number: { type: Type.STRING, description: "The phone number to message" },
        message: { type: Type.STRING, description: "The content of the message" },
      },
      required: ["phone_number", "message"],
    },
  },
  {
    name: "open_website",
    description: "Open a specific website for the user.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING, description: "The full URL of the website to open (e.g., 'https://www.google.com')." },
      },
      required: ["url"],
    },
  },
  {
    name: "play_youtube_video",
    description: "Search and play a video or song on YouTube.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        search_query: { type: Type.STRING, description: "The name of the song or video to search for." },
      },
      required: ["search_query"],
    },
  },
  {
    name: "start_english_practice",
    description: "Start a dedicated English practice session with a specific persona.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        persona: { type: Type.STRING, enum: ["man", "woman"], description: "The gender of the tutor persona." },
        name: { type: Type.STRING, description: "The name of the tutor persona." },
      },
      required: ["persona", "name"],
    },
  },
  {
    name: "stop_english_practice",
    description: "Stop the current English practice session and return to standard JARVIS mode.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_weather",
    description: "Get the current weather for a specific location.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        location: { type: Type.STRING, description: "The city and country to get the weather for." },
      },
      required: ["location"],
    },
  },
  {
    name: "set_voice",
    description: "Change JARVIS's voice persona immediately. Use 'Kore' for female requests, 'Zephyr' or 'Puck' for male.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        voice_name: { type: Type.STRING, enum: ["Kore", "Zephyr", "Puck", "Charon", "Fenrir"], description: "The name of the voice to use." },
      },
      required: ["voice_name"],
    },
  },
  {
    name: "set_speech_rate",
    description: "Adjust the speed of JARVIS's speech. 1.0 is normal, 0.8 is slower, 1.2 is faster.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        rate: { type: Type.NUMBER, description: "The playback rate (e.g., 0.8 for slow, 1.0 for normal)." },
      },
      required: ["rate"],
    },
  },
  {
    name: "generate_ai_futures",
    description: "Generate a list of future AI capabilities or roadmap items for JARVIS.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        futures: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: "Short title of the future capability" },
              description: { type: Type.STRING, description: "Detailed description of what this AI future entails" },
              probability: { type: Type.STRING, enum: ["LOW", "MEDIUM", "HIGH"], description: "Likelihood of implementation" },
            },
            required: ["title", "description"],
          },
        },
      },
      required: ["futures"],
    },
  },
  {
    name: "propose_feature_addition",
    description: "Call this when the user asks to add a new feature or capability to JARVIS.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        feature_description: { type: Type.STRING, description: "Detailed description of the feature the user wants to add." },
      },
      required: ["feature_description"],
    },
  },
  {
    name: "generate_image",
    description: "Generate a high-quality image based on a text description.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: { type: Type.STRING, description: "Detailed description of the image to generate." },
        aspect_ratio: { type: Type.STRING, enum: ["1:1", "3:4", "4:3", "9:16", "16:9"], description: "The aspect ratio of the generated image." },
      },
      required: ["prompt"],
    },
  },
  {
    name: "generate_video",
    description: "Generate a short video based on a text description.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: { type: Type.STRING, description: "Detailed description of the video to generate." },
        aspect_ratio: { type: Type.STRING, enum: ["16:9", "9:16"], description: "The aspect ratio of the generated video." },
      },
      required: ["prompt"],
    },
  },
];

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "25mb" }));

  // Health check for diagnostics
  app.get("/api/health", (req, res) => {
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      env: process.env.NODE_ENV || "development",
      apiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  const parseApiError = (error: any): { status: number; message: string } => {
    const rawMsg = error?.message || String(error || "Unknown error");
    let status = Number(error?.status || error?.code) || 500;
    let message = rawMsg;

    try {
      const jsonStart = rawMsg.indexOf("{");
      if (jsonStart !== -1) {
        const parsed = JSON.parse(rawMsg.slice(jsonStart));
        if (parsed?.error?.code) status = Number(parsed.error.code);
        if (parsed?.error?.message) message = parsed.error.message;
      }
    } catch {
      // Keep raw message if not JSON
    }

    if (status === 429 || rawMsg.includes("RESOURCE_EXHAUSTED")) {
      return {
        status: 429,
        message: "API quota or rate limit exceeded (429). Please wait a moment and try again, or select a billing-enabled API key in Settings > Secrets.",
      };
    }
    if (status === 403 || rawMsg.includes("PERMISSION_DENIED")) {
      return {
        status: 403,
        message: "API access denied (403). Please check your API key in Settings > Secrets.",
      };
    }
    if (status === 400 || rawMsg.includes("API_KEY_INVALID")) {
      return {
        status: 400,
        message: message || "Invalid request or API key (400).",
      };
    }
    return { status: status >= 400 && status < 600 ? status : 500, message };
  };

  const isRetryableError = (error: any): boolean => {
    const { status } = parseApiError(error);
    return status === 429 || status === 503;
  };

  const callWithRetry = async <T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> => {
    let lastError: any;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await fn();
      } catch (err: any) {
        lastError = err;
        if (attempt < maxRetries && isRetryableError(err)) {
          const delayMs = 1000 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  };

  // Vision analysis endpoint
  app.post("/api/vision", async (req, res) => {
    try {
      const { image, prompt } = req.body;
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "API Key missing on server" });
      }
      if (!image) {
        return res.status(400).json({ error: "Image data is required" });
      }

      const runVision = (model: string) =>
        ai.models.generateContent({
          model,
          contents: {
            parts: [
              { text: prompt || "What is in this image?" },
              {
                inlineData: {
                  mimeType: "image/jpeg",
                  data: image,
                },
              },
            ],
          },
        });

      let response;
      try {
        response = await callWithRetry(() => runVision("gemini-4-hydrogen"), 1);
      } catch (err: any) {
        if (parseApiError(err).status === 429) {
          response = await callWithRetry(() => runVision("gemini-3.1-flash-lite"), 1);
        } else {
          throw err;
        }
      }

      res.json({ text: response.text });
    } catch (error: any) {
      const parsed = parseApiError(error);
      console.error("Vision Error:", parsed.status, parsed.message);
      res.status(parsed.status).json({ error: parsed.message, code: parsed.status });
    }
  });

  // Chat endpoint (supports single turn and multi-turn tool response continuation)
  app.post("/api/chat", async (req, res) => {
    try {
      const { text, contents, systemInstruction } = req.body;
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "API Key missing on server" });
      }

      const requestContents = contents || [{ role: "user", parts: [{ text }] }];
      const runChat = (model: string) =>
        ai.models.generateContent({
          model,
          contents: requestContents,
          config: {
            systemInstruction: systemInstruction || JARVIS_SYSTEM_PROMPT,
            tools: [
              { googleSearch: {} },
              { functionDeclarations: JARVIS_FUNCTION_DECLARATIONS },
            ],
            toolConfig: {
              includeServerSideToolInvocations: true,
            },
          },
        });

      let response;
      try {
        response = await callWithRetry(() => runChat("gemini-4-hydrogen"), 1);
      } catch (err: any) {
        if (parseApiError(err).status === 429) {
          response = await callWithRetry(() => runChat("gemini-3.1-flash-lite"), 1);
        } else {
          throw err;
        }
      }

      res.json({
        text: response.text,
        functionCalls: response.functionCalls,
        groundingMetadata: response.candidates?.[0]?.groundingMetadata,
        candidateContent: response.candidates?.[0]?.content,
      });
    } catch (error: any) {
      const parsed = parseApiError(error);
      console.error("Backend Chat Error:", parsed.status, parsed.message);
      res.status(parsed.status).json({ error: parsed.message, code: parsed.status });
    }
  });

  // Streaming Chat endpoint (SSE)
  app.post("/api/chat/stream", async (req, res) => {
    try {
      const { text, contents, systemInstruction } = req.body;
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "API Key missing on server" });
      }

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      const requestContents = contents || [{ role: "user", parts: [{ text }] }];
      const runStream = (model: string) =>
        ai.models.generateContentStream({
          model,
          contents: requestContents,
          config: {
            systemInstruction: systemInstruction || JARVIS_SYSTEM_PROMPT,
            tools: [
              { googleSearch: {} },
              { functionDeclarations: JARVIS_FUNCTION_DECLARATIONS },
            ],
            toolConfig: {
              includeServerSideToolInvocations: true,
            },
          },
        });

      let stream;
      try {
        stream = await callWithRetry(() => runStream("gemini-4-hydrogen"), 1);
      } catch (err: any) {
        if (parseApiError(err).status === 429) {
          stream = await callWithRetry(() => runStream("gemini-3.1-flash-lite"), 1);
        } else {
          throw err;
        }
      }

      for await (const chunk of stream) {
        const payload: any = {};
        if (chunk.text) payload.text = chunk.text;
        if (chunk.functionCalls?.length) payload.functionCalls = chunk.functionCalls;
        if (chunk.candidates?.[0]?.groundingMetadata) {
          payload.groundingMetadata = chunk.candidates[0].groundingMetadata;
        }
        if (Object.keys(payload).length > 0) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        }
      }

      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (error: any) {
      const parsed = parseApiError(error);
      console.error("Backend Stream Error:", parsed.status, parsed.message);
      if (!res.headersSent) {
        res.status(parsed.status).json({ error: parsed.message, code: parsed.status });
      } else {
        res.write(`data: ${JSON.stringify({ error: parsed.message, code: parsed.status })}\n\n`);
        res.end();
      }
    }
  });

  // TTS Proxy
  app.post("/api/tts", async (req, res) => {
    try {
      const { text, voice } = req.body;
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "API Key missing on server" });
      }
      if (!text) {
        return res.status(400).json({ error: "Text is required" });
      }

      const validVoices = ["Puck", "Charon", "Kore", "Fenrir", "Zephyr"];
      const voiceName = validVoices.includes(voice) ? voice : "Puck";

      const response = await callWithRetry(
        () =>
          ttsAi.models.generateContent({
            model: "gemini-3.8-flash-lite-tts",
            contents: [
              {
                role: "user",
                parts: [{ text }],
              },
            ],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          }),
        1
      );

      const part = response.candidates?.[0]?.content?.parts?.[0];
      const audioBase64 = part?.inlineData?.data;
      const mimeType = part?.inlineData?.mimeType || "audio/wav";
      res.json({ audio: audioBase64, mimeType });
    } catch (error: any) {
      const parsed = parseApiError(error);
      console.error("TTS Error:", parsed.status, parsed.message);
      res.status(parsed.status).json({ error: parsed.message, code: parsed.status });
    }
  });

  // Image Generation Proxy
  app.post("/api/image", async (req, res) => {
    try {
      const { prompt, aspectRatio } = req.body;
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "API Key missing on server" });
      }

      const response = await callWithRetry(
        () =>
          ai.models.generateContent({
            model: "gemini-2.5-flash-image",
            contents: { parts: [{ text: prompt }] },
            config: {
              imageConfig: { aspectRatio: aspectRatio || "1:1" },
            },
          }),
        1
      );

      let imageUrl: string | null = null;
      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || "image/png";
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
          break;
        }
      }
      res.json({ imageUrl });
    } catch (error: any) {
      const parsed = parseApiError(error);
      console.error("Image Gen Error:", parsed.status, parsed.message);
      res.status(parsed.status).json({ error: parsed.message, code: parsed.status });
    }
  });

  // Video Generation Proxy
  app.post("/api/video", async (req, res) => {
    try {
      const { prompt, aspectRatio } = req.body;
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "API Key missing on server" });
      }

      let operation = await callWithRetry(
        () =>
          ai.models.generateVideos({
            model: "veo-3.1-fast-generate-preview",
            prompt,
            config: {
              numberOfVideos: 1,
              resolution: "720p",
              aspectRatio: aspectRatio || "16:9",
            },
          }),
        1
      );

      while (!operation.done) {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        operation = await ai.operations.getVideosOperation({ operation });
      }

      const rawUri = operation.response?.generatedVideos?.[0]?.video?.uri || null;
      const videoUrl = rawUri ? `/api/video/stream?uri=${encodeURIComponent(rawUri)}` : null;
      res.json({ videoUrl });
    } catch (error: any) {
      const parsed = parseApiError(error);
      console.error("Video Gen Error:", parsed.status, parsed.message);
      res.status(parsed.status).json({ error: parsed.message, code: parsed.status });
    }
  });

  // Server-side video stream proxy so client never needs API key
  app.get("/api/video/stream", async (req, res) => {
    try {
      const uri = req.query.uri as string;
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || !uri) {
        return res.status(400).send("Missing parameters");
      }
      const parsed = new URL(uri);
      if (!parsed.hostname.endsWith("googleapis.com")) {
        return res.status(403).send("Invalid video host");
      }

      const upstream = await fetch(uri, {
        headers: { "x-goog-api-key": apiKey },
      });
      if (!upstream.ok) {
        return res.status(upstream.status).send("Failed to fetch video");
      }
      const contentType = upstream.headers.get("content-type") || "video/mp4";
      res.setHeader("Content-Type", contentType);
      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.send(buffer);
    } catch (error: any) {
      console.error("Video Stream Error:", error);
      res.status(500).send("Video stream error");
    }
  });

  // Feature Request Persistence
  app.post("/api/features", async (req, res) => {
    try {
      const { feature } = req.body;
      const fs = await import("fs/promises");
      const path = await import("path");
      const filePath = path.join(process.cwd(), "features.json");

      let features = [];
      try {
        const data = await fs.readFile(filePath, "utf-8");
        features = JSON.parse(data);
      } catch (e) {}

      features.push({
        id: Date.now(),
        description: feature,
        status: "PENDING",
        timestamp: new Date().toISOString(),
      });

      await fs.writeFile(filePath, JSON.stringify(features, null, 2));
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/features", async (req, res) => {
    try {
      const fs = await import("fs/promises");
      const path = await import("path");
      const filePath = path.join(process.cwd(), "features.json");
      const data = await fs.readFile(filePath, "utf-8");
      res.json(JSON.parse(data));
    } catch (e) {
      res.json([]);
    }
  });

  app.post("/api/futures", async (req, res) => {
    try {
      const { future } = req.body;
      const fs = await import("fs/promises");
      const path = await import("path");
      const filePath = path.join(process.cwd(), "futures.json");

      let futures = [];
      try {
        const data = await fs.readFile(filePath, "utf-8");
        futures = JSON.parse(data);
      } catch (e) {}

      futures.push({
        id: Date.now(),
        title: future.title,
        description: future.description,
        probability: future.probability || "HIGH",
        timestamp: new Date().toISOString(),
      });

      await fs.writeFile(filePath, JSON.stringify(futures, null, 2));
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/futures", async (req, res) => {
    try {
      const fs = await import("fs/promises");
      const path = await import("path");
      const filePath = path.join(process.cwd(), "futures.json");
      const data = await fs.readFile(filePath, "utf-8");
      res.json(JSON.parse(data));
    } catch (e) {
      res.json([]);
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("dist"));
    app.get("*", (req, res) => {
      res.sendFile("dist/index.html", { root: "." });
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    const pathname = request.url ? new URL(request.url, `http://${request.headers.host}`).pathname : "";
    if (pathname === "/ws") {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on("connection", (ws) => {
    console.log("[WS] Client connected for Live API proxy");
    if (!process.env.GEMINI_API_KEY) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "error", message: "API Key missing on server" }));
        ws.close();
      }
      return;
    }

    let sessionPromise: Promise<any> | null = null;
    let isSocketClosed = false;

    const safeSend = (payload: any) => {
      if (!isSocketClosed && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    ws.on("message", async (data) => {
      try {
        const msg = JSON.parse(data.toString());

        if (msg.type === "connect") {
          const validVoices = ["Kore", "Zephyr", "Puck", "Charon", "Fenrir"];
          const voice = validVoices.includes(msg.voice) ? msg.voice : "Puck";

          sessionPromise = liveAi.live.connect({
            model: "gemini-4-live",
            callbacks: {
              onopen: () => {
                console.log("[WS] Gemini Live session opened");
                safeSend({ type: "status", status: "CONNECTED" });
              },
              onmessage: (serverMessage: LiveServerMessage) => {
                safeSend({ type: "geminiMessage", message: serverMessage });
              },
              onclose: (event: any) => {
                console.log("[WS] Gemini Live session closed:", event?.code, event?.reason);
                safeSend({ type: "status", status: "DISCONNECTED", reason: event?.reason });
              },
              onerror: (err: any) => {
                console.error("[WS] Gemini Live error:", err);
                safeSend({ type: "error", message: err?.message || "Live session error" });
              },
            },
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [
                { googleSearch: {} },
                { functionDeclarations: JARVIS_FUNCTION_DECLARATIONS },
              ],
              systemInstruction: JARVIS_SYSTEM_PROMPT,
            },
          });

          sessionPromise.catch((err: any) => {
            console.error("[WS] Failed to connect to Gemini Live:", err);
            safeSend({ type: "error", message: err?.message || "Failed to connect to Live API" });
          });
        } else if (msg.type === "realtimeInput" && sessionPromise) {
          const session = await sessionPromise;
          if (isSocketClosed) return;
          if (msg.audio) {
            session.sendRealtimeInput({ audio: msg.audio });
          } else if (msg.video) {
            session.sendRealtimeInput({ video: msg.video });
          } else if (msg.media) {
            // Backwards compatibility if older client shape sends media
            session.sendRealtimeInput({ audio: msg.media });
          }
        } else if (msg.type === "text" && sessionPromise) {
          const session = await sessionPromise;
          if (isSocketClosed) return;
          session.sendClientContent({
            turns: [{ role: "user", parts: [{ text: msg.text }] }],
            turnComplete: true,
          });
        } else if (msg.type === "toolResponse" && sessionPromise) {
          const session = await sessionPromise;
          if (isSocketClosed) return;
          session.sendToolResponse(msg.response);
        }
      } catch (e: any) {
        console.error("[WS] Message handling error:", e);
        safeSend({ type: "error", message: e?.message || "Live proxy error" });
      }
    });

    ws.on("close", () => {
      isSocketClosed = true;
      if (sessionPromise) {
        sessionPromise
          .then((session) => {
            try {
              session.close();
            } catch (e) {}
          })
          .catch(() => {});
      }
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
