# @healdigital/openhands-mcp

An MCP (Model Context Protocol) server wrapping the
[OpenHands](https://github.com/OpenHands/OpenHands) V1 REST API.

Built for the Heal Digital ecosystem (Paperclip + Claude Desktop), but generic
enough to drop into any MCP-aware host that can spawn a stdio server.

## What it does

Lets an MCP-aware agent delegate software-engineering tasks to a self-hosted
OpenHands instance: create sandboxed sessions, send messages, poll events,
list/delete conversations.

## Tools

| Tool | Purpose |
|------|---------|
| `openhands_health` | Server status, uptime, resource use. Call first. |
| `openhands_list_models` | Search available LLM models. |
| `openhands_list_conversations` | List existing tasks/sessions. |
| `openhands_start_conversation` | Start a new task in a fresh sandbox. |
| `openhands_send_message` | Send a follow-up to a running task. |
| `openhands_get_events` | Poll progress (thoughts, tool calls, outputs). |
| `openhands_delete_conversation` | Delete a task + its sandbox (irreversible). |

## Install

```bash
npm install -g @healdigital/openhands-mcp
# or
npx -y @healdigital/openhands-mcp
```

## Configure

The wrapper needs to reach an OpenHands server. OpenHands has **no native
auth** — always front it with HTTP BasicAuth (or an SSO proxy like Cloudflare
Access), or restrict to a private network. The Heal deployment exposes
`https://openhands.heal-digital.com` with BasicAuth, plus a direct tailnet
endpoint at `http://100.87.211.76:3000`.

### Env vars

| Var | Required | Example |
|-----|----------|---------|
| `OPENHANDS_BASE_URL` | yes | `http://100.87.211.76:3000` |
| `OPENHANDS_BASIC_USER` | optional | `admin` |
| `OPENHANDS_BASIC_PASSWORD` | optional | `<28-char-rand>` |

### Claude Desktop

```jsonc
{
  "mcpServers": {
    "openhands": {
      "command": "npx",
      "args": ["-y", "@healdigital/openhands-mcp"],
      "env": {
        "OPENHANDS_BASE_URL": "https://openhands.heal-digital.com",
        "OPENHANDS_BASIC_USER": "admin",
        "OPENHANDS_BASIC_PASSWORD": "${OPENHANDS_PW}"
      }
    }
  }
}
```

At Heal, secrets are resolved at launch via `mcp-keychain-launch` from macOS
Keychain — see `companies/heal-sarl/MCP-WRAPPERS-STATUS.md`.

### Paperclip

Create a MCP profile per company referencing this package + the company's
OpenHands BasicAuth credentials, then assign the profile to dev/eng agents.
See `companies/heal-sarl/integrations/openhands/scripts/propagate.sh`.

## Build from source

```bash
git clone https://github.com/healdigital/openhands-mcp
cd openhands-mcp
npm install
npm run build
OPENHANDS_BASE_URL=http://localhost:3000 node dist/index.js
```

Smoke test (verifies stdio handshake + tool count):

```bash
OPENHANDS_BASE_URL=http://localhost:3000 npm run smoke
```

## OpenHands compatibility

Targets OpenHands V1 REST API as documented at
<https://docs.openhands.dev/openhands/usage/api/v1>. Pinned against
`docker.openhands.dev/openhands/openhands:1.7`.

## Security notes

- The OSS OpenHands server mounts the host Docker socket → arbitrary code
  execution as root on the host. Treat its admin credentials as production
  secrets.
- This wrapper never logs request bodies. Errors include only status code +
  truncated body (max 500 bytes).
- For multi-tenant deployments, run a separate OpenHands instance per tenant
  rather than reusing one with shared sandboxes.

## License

MIT — see `LICENSE`.
