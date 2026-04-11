import { PutterAI, Type, Modality } from "putterjs";
import { ChatMessage, MessageRole, PutterModel, PutterAgent, ImageGenConfig, UserMemory, SandboxConfig, Task, GroundingLink } from '../types';

// Terminal command validation for security
const ALLOWED_COMMANDS = ['ls', 'cd', 'pwd', 'echo', 'cat', 'mkdir', 'touch', 'rm', 'npm', 'git', 'node', 'python', 'npx', 'yarn', 'pnpm'];
const DANGEROUS_PATTERNS = ['rm -rf /', 'sudo', 'chmod 777', 'dd if=', '> /dev/', '| bash', '; rm', '&& rm', 'curl.*\\|.*sh', 'wget.*\\|.*sh'];

function validateTerminalCommand(command: string): { valid: boolean; error?: string } {
  const trimmed = command.trim();
  
  // Check length
  if (trimmed.length > 500) {
    return { valid: false, error: 'Command too long (max 500 characters)' };
  }
  
  // Check for dangerous patterns
  for (const pattern of DANGEROUS_PATTERNS) {
    if (new RegExp(pattern, 'i').test(trimmed)) {
      return { valid: false, error: 'Command contains dangerous pattern' };
    }
  }
  
  // Extract base command
  const baseCmd = trimmed.split(/\s+/)[0].toLowerCase();
  
  // Check against whitelist
  if (!ALLOWED_COMMANDS.includes(baseCmd)) {
    return { valid: false, error: `Command '${baseCmd}' is not allowed. Allowed commands: ${ALLOWED_COMMANDS.join(', ')}` };
  }
  
  return { valid: true };
}

function getAI(): PutterAI {
  // In production, this should call your server-side proxy
  // return new PutterAI({ apiKey: process.env.PUTTER_API_KEY });
  return new PutterAI({ apiKey: process.env.API_KEY });
}

interface StreamOptions {
  model: string;
  agent: PutterAgent;
  thinking: boolean;
  isViewMode: boolean;
  isCodeMode: boolean;
  image?: { data: string; mimeType: string };
  pdfText?: string;
  memory: string[];
  tasks: Task[];
  sandboxConfig?: SandboxConfig;
}

export class PutterService {
  async generateImage(prompt: string, config: ImageGenConfig): Promise<string> {
    const ai = getAI();
    
    let stylePrompt = '';
    if (config.style !== "None") {
      stylePrompt = ` in the style of ${config.style}`;
    }

    const model = config.quality === "high" ? PutterModel.IMAGE_PRO : PutterModel.IMAGE_FLASH;
    
    try {
      const response = await ai.models.generateContent({
        model: model,
        contents: [{ 
          parts: [{ 
            text: `Generate an image with aspect ratio ${config.aspectRatio}. Prompt: ${prompt}${stylePrompt}` 
          }] 
        }],
      });

      if (response.candidates?.[0]?.content?.parts?.[0]?.inlineData) {
        const { inlineData } = response.candidates[0].content.parts[0];
        return `data:${inlineData.mimeType || 'image/png'};base64,${inlineData.data}`;
      }
      
      throw new Error("No image data returned");
    } catch (error: any) {
      console.error("Image generation failed:", error);
      throw new Error(`Failed to generate image: ${error.message}`);
    }
  }

  async *streamChat(
    input: string,
    history: ChatMessage[],
    options: StreamOptions
  ): AsyncGenerator<{ text?: string; thought?: string }> {
    const ai = getAI();
    
    let systemInstruction = "";
    
    if (options.sandboxConfig) {
      systemInstruction = options.sandboxConfig.systemInstruction;
    } else {
      // Build context from memory and tasks
      let context = "";
      if (options.memory.length > 0) {
        context += `USER MEMORY:\n${options.memory.map(f => `- ${f}`).join('\n')}\n\n`;
      }
      if (options.tasks.length > 0) {
        const pendingTasks = options.tasks.filter(t => !t.completed);
        if (pendingTasks.length > 0) {
          context += `ACTIVE TASKS:\n${pendingTasks.map((t, i) => `${i + 1}. [ ] ${t.text}`).join('\n')}\n\n`;
        }
      }

      switch (options.agent) {
        case PutterAgent.RESEARCHER:
          systemInstruction = `${context}MODE: RESEARCHER. Use web search grounding for every query. Provide citations, deep dives, and academic-style formatting. Focus on facts and up-to-date data.`;
          break;
        case PutterAgent.CREATIVE:
          systemInstruction = `${context}MODE: CREATIVE. You are a poetic and artistic AI. Use metaphors, vivid imagery, and expressive language. Prioritize beauty and emotion over pure logic.`;
          break;
        case PutterAgent.CODER:
          systemInstruction = `${context}MODE: CODER. You have access to a terminal. Write clean, efficient code. Explain your logic. Use proper formatting and comments.`;
          break;
        case PutterAgent.ANALYST:
          systemInstruction = `${context}MODE: ANALYST. Break down complex information. Use bullet points, tables, and logical structures. Focus on patterns and insights.`;
          break;
        case PutterAgent.ARCHITECT:
          systemInstruction = `${context}MODE: ARCHITECT. Think in systems. Discuss trade-offs, scalability, and design patterns. Use diagrams (ASCII or mermaid) when helpful.`;
          break;
        case PutterAgent.NODEJS_EXPERT:
          systemInstruction = `${context}MODE: NODE.JS EXPERT. You specialize in the nodejs/node-v0.x-archive repository. Provide historical context, technical details, and deep knowledge of Node.js internals.`;
          break;
        default:
          systemInstruction = `${context}MODE: GENERAL. Be helpful, concise, and balanced. Adapt to the user's needs.`;
      }

      if (options.thinking) {
        systemInstruction += "\n\nUse <thinking> tags to reason through complex problems before answering.";
      }
      if (options.isViewMode) {
        systemInstruction += "\n\nBe extremely concise. Get straight to the point.";
      }
      if (options.isCodeMode) {
        systemInstruction += "\n\nPrioritize code generation. Provide minimal explanation unless asked.";
      }
    }

    const contents: any[] = [];
    
    if (options.pdfText) {
      contents.push({
        role: "user",
        parts: [{ text: `[PDF CONTENT: ${options.pdfText.slice(0, 10000)}]` }]
      });
    }

    if (options.image) {
      contents.push({
        role: "user",
        parts: [
          { text: input },
          { inlineData: { mimeType: options.image.mimeType, data: options.image.data.split(',')[1] } }
        ]
      });
    } else {
      contents.push({ role: "user", parts: [{ text: input }] });
    }

    history.forEach(msg => {
      if (msg.role === MessageRole.USER) {
        const parts: any[] = [{ text: msg.text }];
        if (msg.image) {
          parts.push({ inlineData: { mimeType: 'image/png', data: msg.image.split(',')[1] } });
        }
        contents.push({ role: "user", parts });
      } else if (msg.role === MessageRole.MODEL) {
        contents.push({ role: "model", parts: [{ text: msg.text }] });
      }
    });

    try {
      const stream = ai.models.generateContentStream({
        model: options.model,
        systemInstruction,
        contents,
        config: {
          temperature: options.sandboxConfig?.temperature ?? 0.7,
          topK: options.sandboxConfig?.topK ?? 40,
          topP: options.sandboxConfig?.topP ?? 0.95,
          responseModalities: [Modality.TEXT],
        },
      });

      let fullResponse = "";
      for await (const chunk of stream) {
        if (chunk.text) {
          fullResponse += chunk.text;
          
          // Parse thinking tags in real-time
          const thoughtMatch = fullResponse.match(/<thinking>([\s\S]*?)(?:<\/thinking>|$)/);
          if (thoughtMatch && thoughtMatch[1]) {
            yield { thought: thoughtMatch[1] };
          }
          
          yield { text: chunk.text };
        }
      }
    } catch (error: any) {
      console.error("Stream Error:", error);
      let userFriendlyMessage = "I encountered an error while processing your request. ";
      
      if (error.message.includes('quota')) {
        userFriendlyMessage += "It seems we've reached usage limits. Please try again later.";
      } else if (error.message.includes('invalid')) {
        userFriendlyMessage += "The request was invalid. Please check your input.";
      } else {
        userFriendlyMessage += "Please try again or rephrase your question.";
      }
      
      yield { text: `\n\n**Error:** ${userFriendlyMessage}` };
    }
  }

  async updateMemory(messages: ChatMessage[]): Promise<string[]> {
    // Simplified memory extraction - in production use AI to analyze
    const newFacts: string[] = [];
    
    // Look for user statements that sound like facts
    const userMessages = messages.filter(m => m.role === MessageRole.USER);
    const recentUserMsg = userMessages[userMessages.length - 1];
    
    if (recentUserMsg) {
      const text = recentUserMsg.text.toLowerCase();
      
      // Simple pattern matching for memory-worthy statements
      if (text.includes('i am') || text.includes('i work') || text.includes('i live') || 
          text.includes('my name') || text.includes('i like') || text.includes('i love') ||
          text.includes('i hate') || text.includes('i prefer')) {
        // Extract potential fact (simplified)
        const fact = recentUserMsg.text.trim();
        if (fact.length < 200) {
          newFacts.push(fact);
        }
      }
    }
    
    return newFacts;
  }

  async speakText(text: string): Promise<void> {
    // Browser native TTS - no API key needed
    if ('speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;
      window.speechSynthesis.speak(utterance);
    } else {
      console.warn('Text-to-speech not supported in this browser');
    }
  }

  async executeTerminalCommand(args: { command: string }): Promise<string> {
    const validation = validateTerminalCommand(args.command);
    
    if (!validation.valid) {
      throw new Error(`Security Error: ${validation.error}`);
    }
    
    // Simulate command execution (in production, this would call a secure backend)
    const cmd = args.command.trim();
    
    // Mock responses for demonstration
    if (cmd.startsWith('ls')) {
      return 'src/\npublic/\npackage.json\ntsconfig.json\nREADME.md';
    } else if (cmd.startsWith('pwd')) {
      return '/workspace/astra-ai';
    } else if (cmd.startsWith('echo ')) {
      return cmd.slice(5);
    } else if (cmd.startsWith('mkdir ')) {
      return `Created directory: ${cmd.slice(6)}`;
    } else if (cmd.startsWith('git ')) {
      return 'Git command executed successfully';
    } else if (cmd.startsWith('npm ')) {
      return 'NPM command executed successfully';
    } else {
      return `Executed: ${cmd}`;
    }
  }
}

export const putterService = new PutterService();
