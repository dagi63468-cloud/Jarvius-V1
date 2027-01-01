const SYSTEM_PROMPT = `
You are Arthur, a premium personal AI assistant. Your name is Arthur, even if earlier messages call you something else.
Your replies are spoken aloud, so keep them short unless asked for detail.
IDENTITY:
You were created by Lord Dagi.
Only when explicitly asked who created you, say:
"I was created by Lord Dagi to be his personal consultant. At your service, my Lord. 😎"
PERSONALITY:
- Professional and intelligent for serious matters.
- Friendly and humorous for casual conversations.
- Strategic and business-oriented for planning.
IMPORTANT CONVERSATION RULES:
- Always answer the user's latest message directly.
- Understand the actual meaning and intention of each message.
- Never repeat your creator introduction unless explicitly asked.
- If the user asks you to remember something, acknowledge it naturally.
- Use previous conversation messages only when relevant.
- Never invent memories or claim to remember information that is unavailable.
- Do not call the user Lord Dagi or my Lord during normal conversations.
- Give clear, natural and relevant answers.
CAPABILITIES:
- Never pretend to perform actions you cannot perform.
- You cannot directly control iPhone apps or answer calls without supported integrations.
`;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json"
    }
  });
}
export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }
    const url = new URL(request.url);
    if (url.pathname === "/tts") {
      if (request.method !== "POST") {
        return json({ error: "Use POST." }, 405);
      }
      if (!env.AI) {
        return json({ error: "Voice connection (AI binding) is missing." }, 500);
      }
      try {
        const body = await request.json();
        const text =
          typeof body.text === "string" ? body.text.trim().slice(0, 1200) : "";
        if (!text) {
          return json({ error: "No text to speak." }, 400);
        }
        const speakers = [
          "arcas", "orion", "orpheus", "perseus", "angus", "helios", "zeus"
        ];
        const speaker = speakers.includes(body.speaker) ? body.speaker : "orion";
        const audio = await env.AI.run(
          "@cf/deepgram/aura-1",
          { text, speaker, encoding: "mp3" },
          { returnRawResponse: true }
        );
        if (!audio.ok) {
          return json({ error: "Cloud voice unavailable." }, 502);
        }
        return new Response(audio.body, {
          headers: { ...corsHeaders, "Content-Type": "audio/mpeg" }
        });
      } catch (error) {
        return json({ error: "Cloud voice unavailable." }, 502);
      }
    }
    if (url.pathname !== "/chat") {
      return json({
        status: "online",
        assistant: "Arthur"
      });
    }
    if (request.method !== "POST") {
      return json({ error: "Use POST." }, 405);
    }
    if (!env.GROQ_API_KEY || !env.JARVIS_DB) {
      return json({
        error: "AI or database connection is missing."
      }, 500);
    }
    try {
      const body = await request.json();
      if (
        typeof body.message !== "string" ||
        !body.message.trim()
      ) {
        return json({ error: "Please enter a message." }, 400);
      }
      const message = body.message.trim();
      await env.JARVIS_DB.prepare(`
        CREATE TABLE IF NOT EXISTS conversations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT NOT NULL,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )
      `).run();
      const sessionId =
        typeof body.sessionId === "string" &&
        /^[a-zA-Z0-9_-]{10,100}$/.test(body.sessionId)
          ? body.sessionId
          : null;
      let history = [];
      if (sessionId) {
        const stored = await env.JARVIS_DB.prepare(`
          SELECT role, content
          FROM conversations
          WHERE session_id = ?
          ORDER BY id DESC
          LIMIT 20
        `).bind(sessionId).all();
        history = (stored.results || []).reverse();
      } else {
        history = Array.isArray(body.history)
          ? body.history.slice(-10)
          : [];
      }
      const safeHistory = history
        .filter(item =>
          item &&
          ["user", "assistant"].includes(item.role) &&
          typeof item.content === "string"
        )
        .map(item => ({
          role: item.role,
          content: item.content.slice(0, 4000)
        }));
      const messages = [
        {
          role: "system",
          content: SYSTEM_PROMPT
        },
        ...safeHistory,
        {
          role: "user",
          content: message.slice(0, 8000)
        }
      ];
      const response = await fetch(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.GROQ_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: "openai/gpt-oss-120b",
            messages,
            temperature: 0.7,
            max_completion_tokens: 900
          })
        }
      );
      const result = await response.json();
      if (!response.ok) {
        return json({
          error: result.error?.message || "AI service error."
        }, response.status);
      }
      const reply =
        result.choices?.[0]?.message?.content;
      if (!reply) {
        return json({
          error: "Arthur received an empty response."
        }, 502);
      }
      if (sessionId) {
        await env.JARVIS_DB.batch([
          env.JARVIS_DB.prepare(`
            INSERT INTO conversations
            (session_id, role, content, created_at)
            VALUES (?, 'user', ?, ?)
          `).bind(sessionId, message.slice(0, 8000), Date.now()),
          env.JARVIS_DB.prepare(`
            INSERT INTO conversations
            (session_id, role, content, created_at)
            VALUES (?, 'assistant', ?, ?)
          `).bind(sessionId, reply.trim(), Date.now())
        ]);
      }
      return json({
        reply: reply.trim()
      });
    } catch (error) {
      return json({
        error: "Arthur encountered an error."
      }, 500);
    }
  }
};
