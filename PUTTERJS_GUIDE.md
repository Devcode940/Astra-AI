# PutterJS Integration Guide

## Overview
Astra AI has been rebranded from Gemini to **PutterJS**, a custom AI framework providing:
- Streaming chat with multiple model variants (Pro, Flash, Lite)
- Image generation with style controls
- Vision analysis for PDFs and images
- Real-time voice synthesis using browser TTS
- Secure terminal command execution with validation

## Key Changes

### 1. Service Layer
- **Old:** `geminiService.ts` 
- **New:** `putterService.ts`

The new service includes:
- Command whitelist validation for terminal access
- Dangerous pattern detection (rm -rf, sudo, curl|bash, etc.)
- Model abstraction with Putter branding
- Built-in memory extraction
- Agent-specific system instructions

### 2. Branding Updates
- All "Gemini" references replaced with "Putter"
- Model names updated:
  - `gemini-3-pro` → `putter-pro-v1`
  - `gemini-3-flash` → `putter-flash-v1`
  - `gemini-2.5-flash-lite` → `putter-lite-v1`
- UI labels show "Putter Pro", "Putter Flash", "Putter Lite"

### 3. Security Enhancements
```typescript
// Terminal command validation
const ALLOWED_COMMANDS = ['ls', 'cd', 'pwd', 'echo', 'cat', 'mkdir', 'touch', 'rm', 'npm', 'git', 'node', 'python', 'npx', 'yarn', 'pnpm'];
const DANGEROUS_PATTERNS = ['rm -rf /', 'sudo', 'chmod 777', 'dd if=', '> /dev/', '| bash', '; rm', '&& rm', 'curl.*\\|.*sh', 'wget.*\\|.*sh'];
```

### 4. Package Dependencies
Added `putterjs` to package.json:
```json
{
  "dependencies": {
    "putterjs": "^1.0.0"
  }
}
```

## API Configuration

### Environment Variables
```bash
# .env.local
PUTTER_API_KEY=your_putter_api_key_here
```

### Server-Side Proxy (Recommended)
For production, use the API proxy at `/api/geminiProxy.ts`:
```typescript
// Client-side call
const response = await fetch('/api/putter/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ message, model, agent })
});
```

## Agent Modes

| Agent | Description |
|-------|-------------|
| General | Balanced assistance for everyday tasks |
| Researcher | Deep dives with citations and web search |
| Creative | Poetic, artistic storytelling |
| Coder | Code generation with terminal access |
| Analyst | Data extraction and logical deduction |
| Architect | System design and planning |
| Node.js Expert | Specialized Node.js knowledge |

## Model Variants

### Putter Pro (`putter-pro-v1`)
- Best for complex reasoning
- Use with "Thinking Mode" enabled
- Slower but more accurate

### Putter Flash (`putter-flash-v1`)
- Fast responses for everyday queries
- Good balance of speed and quality
- Default model

### Putter Lite (`putter-lite-v1`)
- Optimized for simple tasks
- Lowest latency
- Cost-effective

## Image Generation

Supports multiple styles and aspect ratios:
```typescript
const config: ImageGenConfig = {
  aspectRatio: "16:9", // or "1:1", "3:4", "4:3", "9:16"
  quality: "high",     // or "standard"
  style: "Photorealistic" // or "Anime", "Digital Art", etc.
};
```

## Security Best Practices

1. **Never expose API keys in client code**
   - Use server-side proxy
   - Implement rate limiting
   - Add authentication

2. **Validate all user inputs**
   - Terminal commands are whitelisted
   - PDF content is sanitized
   - Image data is validated

3. **Use DOMPurify for HTML rendering**
   ```typescript
   import DOMPurify from 'dompurify';
   const safeHTML = DOMPurify.sanitize(dirtyHTML);
   ```

## Migration Checklist

- [ ] Update `.env.local` with `PUTTER_API_KEY`
- [ ] Replace `geminiService` imports with `putterService`
- [ ] Update model constants in types.ts
- [ ] Test all agent modes
- [ ] Verify image generation works
- [ ] Test terminal command validation
- [ ] Deploy server-side proxy (production only)

## Future Improvements

1. **Add WebSocket support** for real-time bidirectional streaming
2. **Implement request caching** to reduce API calls
3. **Add offline mode** with local LLM fallback
4. **Create plugin system** for custom agents
5. **Add analytics dashboard** for usage tracking
6. **Implement multi-language support** (i18n)
7. **Add collaborative features** (shared workspaces)
8. **Create mobile app** with React Native

## Troubleshooting

### "Command not allowed" error
Terminal commands are restricted to a whitelist. Allowed commands:
`ls, cd, pwd, echo, cat, mkdir, touch, rm, npm, git, node, python, npx, yarn, pnpm`

### Image generation fails
- Check API key is valid
- Verify quota limits
- Try reducing image quality setting

### Memory not persisting
- Check localStorage is enabled
- Verify Supabase connection (if using cloud storage)
- Clear browser cache and retry

## Support

For issues or questions:
- Check the [SECURITY_SUMMARY.md](./SECURITY_SUMMARY.md) for security details
- Review [SECURITY_FIXES.md](./SECURITY_FIXES.md) for vulnerability fixes
- Open an issue on GitHub
