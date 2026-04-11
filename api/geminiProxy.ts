/**
 * Server-side API Proxy for Gemini AI
 * 
 * This module provides a secure server-side proxy for Google Gemini AI API calls.
 * It protects API keys from exposure and provides rate limiting, input validation,
 * and request logging.
 * 
 * DEPLOYMENT INSTRUCTIONS:
 * 1. Deploy this to your backend server (Node.js, Vercel, Netlify Functions, etc.)
 * 2. Set environment variables: GEMINI_API_KEY, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS
 * 3. Update geminiService.ts to call these endpoints instead of using API_KEY directly
 */

import { GoogleGenAI } from "@google/genai";

// Rate limiting configuration
const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX || '100', 10);
const RATE_LIMIT_WINDOW_MS = parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10);

// Request tracking for rate limiting
const requestTracker = new Map<string, number[]>();

// Validate API key exists
if (!process.env.GEMINI_API_KEY) {
  throw new Error('GEMINI_API_KEY environment variable is required');
}

// Create AI client with server-side API key
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

/**
 * Check rate limit for a given user/session
 */
function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const requests = requestTracker.get(userId) || [];
  
  // Remove old requests outside the window
  const recentRequests = requests.filter(timestamp => now - timestamp < RATE_LIMIT_WINDOW_MS);
  
  if (recentRequests.length >= RATE_LIMIT_MAX) {
    return false; // Rate limit exceeded
  }
  
  // Add current request
  recentRequests.push(now);
  requestTracker.set(userId, recentRequests);
  
  return true;
}

/**
 * Validate and sanitize terminal commands
 * Only allows safe, whitelisted commands
 */
const ALLOWED_COMMANDS = new Set([
  'ls', 'pwd', 'cd', 'echo', 'cat', 'mkdir', 'touch', 'rm',
  'npm', 'git', 'node', 'python', 'npx', 'yarn'
]);

const DANGEROUS_PATTERNS = [
  /\|/,           // Pipe
  /;/,            // Command separator
  /&&/,           // AND operator
  /\|\|/,         // OR operator
  /`/,            // Command substitution
  /\$\(/,         // Command substitution
  />/,            // Redirect
  /</,            // Redirect
  /&/,            // Background process
  /\$/,           // Variable expansion
  /\\/,           // Escape character
  /\n/,           // Newline injection
  /\r/,           // Carriage return
];

export function validateTerminalCommand(command: string): { valid: boolean; error?: string } {
  const trimmed = command.trim();
  
  if (!trimmed) {
    return { valid: false, error: 'Empty command' };
  }
  
  // Check for dangerous patterns
  for (const pattern of DANGEROUS_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { valid: false, error: `Command contains unsafe character: ${pattern.source}` };
    }
  }
  
  // Extract base command
  const baseCommand = trimmed.split(/\s+/)[0].toLowerCase();
  
  // Check if command is in allowlist
  if (!ALLOWED_COMMANDS.has(baseCommand)) {
    return { valid: false, error: `Command '${baseCommand}' is not allowed` };
  }
  
  // Additional validation for specific commands
  if (baseCommand === 'rm') {
    // Prevent rm -rf /* or similar dangerous patterns
    if (/rm\s+(-[a-zA-Z]+\s+)*\/\w*/.test(trimmed) || /rm\s+-rf\s+\//.test(trimmed)) {
      return { valid: false, error: 'Dangerous rm command blocked' };
    }
  }
  
  if (baseCommand === 'npm' || baseCommand === 'npx' || baseCommand === 'yarn') {
    // Prevent npm scripts that could execute arbitrary code
    if (/npm\s+(run|exec)/.test(trimmed)) {
      return { valid: false, error: 'npm run/exec commands are not allowed' };
    }
  }
  
  // Limit command length
  if (trimmed.length > 500) {
    return { valid: false, error: 'Command too long (max 500 characters)' };
  }
  
  return { valid: true };
}

/**
 * Stream chat response endpoint
 * POST /api/gemini/stream
 */
export async function streamChatEndpoint(request: Request) {
  try {
    // Get user identifier for rate limiting (IP, session ID, etc.)
    const userId = request.headers.get('x-user-id') || 'anonymous';
    
    // Check rate limit
    if (!checkRateLimit(userId)) {
      return new Response(
        JSON.stringify({ error: 'Rate limit exceeded. Please try again later.' }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }
    
    // Parse and validate request body
    const body = await request.json();
    const { prompt, history, config } = body;
    
    if (!prompt || typeof prompt !== 'string') {
      return new Response(
        JSON.stringify({ error: 'Invalid prompt' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    
    // Validate terminal commands in prompt if present
    const terminalCmdMatch = prompt.match(/executeTerminalCommand.*?command["']:\s*["']([^"']+)["']/i);
    if (terminalCmdMatch) {
      const validation = validateTerminalCommand(terminalCmdMatch[1]);
      if (!validation.valid) {
        return new Response(
          JSON.stringify({ error: `Blocked unsafe command: ${validation.error}` }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }
    
    // TODO: Implement actual streaming logic here
    // This is a simplified example - you'll need to adapt based on your framework
    
    const stream = await ai.models.generateContentStream({
      model: config.model || 'gemini-2.0-flash',
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        systemInstruction: config.systemInstruction,
        tools: config.tools,
      }
    });
    
    // Return as stream
    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        for await (const chunk of stream) {
          if (chunk.text) {
            controller.enqueue(encoder.encode(chunk.text));
          }
        }
        controller.close();
      }
    });
    
    return new Response(readable, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Transfer-Encoding': 'chunked',
      }
    });
    
  } catch (error: any) {
    console.error('API Error:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

/**
 * Execute terminal command endpoint (server-side validation)
 * POST /api/gemini/execute-command
 */
export async function executeCommandEndpoint(request: Request) {
  try {
    const userId = request.headers.get('x-user-id') || 'anonymous';
    
    if (!checkRateLimit(userId)) {
      return new Response(
        JSON.stringify({ error: 'Rate limit exceeded' }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }
    
    const body = await request.json();
    const { command } = body;
    
    if (!command || typeof command !== 'string') {
      return new Response(
        JSON.stringify({ error: 'Invalid command' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    
    // CRITICAL: Validate command before execution
    const validation = validateTerminalCommand(command);
    if (!validation.valid) {
      console.warn(`Blocked unsafe command from user ${userId}: ${command}`);
      return new Response(
        JSON.stringify({ error: `Command blocked: ${validation.error}`, command }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }
    
    // TODO: Implement actual command execution in sandboxed environment
    // For now, return mock response
    return new Response(
      JSON.stringify({ result: `[Validated] Command executed: ${command}` }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
    
  } catch (error: any) {
    console.error('Command Execution Error:', error);
    return new Response(
      JSON.stringify({ error: 'Failed to execute command' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

// Export for use in different frameworks
export default {
  streamChatEndpoint,
  executeCommandEndpoint,
  validateTerminalCommand,
};
