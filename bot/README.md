# LogHorizon Verification Bot

The verification panel runs in Cloudflare Pages. This separate Node.js service runs the Discord.js v14 bot and exposes a private HTTP bridge to the Pages Functions.

## Requirements

- Node.js 20 or newer
- A Discord bot installed in guild `1575522895755743386`
- D1 binding `DB` active for the Pages project
- The bot role must be above the verified and optional unverified roles, with **Manage Roles** permission
- Enable the **Server Members Intent** in the Discord Developer Portal
- Grant the bot **View Channels**, **Send Messages**, **Embed Links**, and **Add Reactions** in the verification channel
- Allow the bot host to receive HTTPS requests from the Pages deployment

## Run the bot

1. Copy `.env.example` to `.env`.
2. Set `DISCORD_BOT_TOKEN` and create a long random `VERIFICATION_BOT_SECRET`.
3. Use the exact same secret as the Cloudflare Pages secret `VERIFICATION_BOT_SECRET`.
4. Set `VERIFICATION_BOT_URL` in Cloudflare Pages to the HTTPS base URL for this service (for example `https://verify-bot.example.com`).
5. Install and start the service:

   ```sh
   npm install
   npm start
   ```

Keep the bot process running with the hosting provider's process manager. The bridge health endpoint is `GET /health`; all configuration and metadata routes require the shared bearer secret.

Button clicks receive ephemeral replies. Discord reaction events are not interactions and cannot receive ephemeral replies, so the bot sends the verification result to the member by DM.

## Cloudflare Pages settings

Configure these values under Pages **Settings → Environment variables and secrets**:

- `VERIFICATION_BOT_URL`: HTTPS base URL of the bot bridge, without a route suffix.
- `VERIFICATION_BOT_SECRET`: the same high-entropy secret configured on the bot.

No Discord token is sent to Pages. The guild ID is fixed in the Pages endpoints and bot code. Verification settings and the last message ID are stored in the D1 table `verification_settings`, which is created automatically by the Pages Functions; `schema.sql` also contains the table definition.
