# 🦀 InfoClaw

An opt-in Discord presence REST + WebSocket API with crab-themed API docs. **Everything runs together in one Bun process on one bot-hosting.net instance and one domain.** GitHub stores the source, not the website.

## Install on bot-hosting.net

1. Create a Discord bot; enable **Presence Intent** and **Server Members Intent** in the Discord Developer Portal, and invite it to your Discord server.
2. Import this repository into your Bun-compatible bot-hosting.net instance.
3. Set environment variables **DISCORD_TOKEN** (never publish it), **GUILD_ID**, and the assigned **SERVER_PORT** if your host does not supply it automatically.
4. Install: `bun install`. Startup: `bun run start`.
5. Attach **infoclaw.relight.bond** in your hosting panel. Add the **CNAME target given by the hosting panel** in DNS; configure HTTPS and WebSocket support according to your plan.
6. Visit `https://infoclaw.relight.bond/` for documentation or `https://infoclaw.relight.bond/health` for a readiness check.

The server uses `SERVER_PORT` before `PORT`, and binds to `0.0.0.0`. Your host must provide a public HTTP ingress to that port. Set up persistent file storage for `infoclaw.sqlite`.

## Routes

- `GET /`: interactive API reference
- `GET /health`: Discord readiness
- `GET /v1/users/:id`: opted-in Discord member presence, activities and Spotify data
- `WS /socket?user_id=ID`: real-time `INIT_STATE` and `PRESENCE_UPDATE`; plain text `ping`/`pong`

## Discord commands

- `/claw join`: publish own presence
- `/claw leave`: delete stored opt-in and metadata
- `/claw set key value`: set public metadata (up to 32 keys)

API reads are public and opt-in only. This is **Lanyard-inspired, not fully Lanyard-compatible**. Discord does not supply private messages or IP addresses, and the bot does not store presence history. Clients may cache previously published data. The bot must be in the guild. API docs live in `public/index.html` and are served from the same Bun process as the Discord bot, REST API and WebSocket.

## Local run

```bash
cp .env.example .env
# edit .env to configure DISCORD_TOKEN and GUILD_ID
bun install
bun run start
```

`.env` and database files are ignored by Git.
