#!/usr/bin/env node
// OpenHands MCP server — stdio transport. Wraps the OpenHands V1 REST API so
// MCP-aware agents (Paperclip, Claude Desktop, Codex, etc.) can delegate
// software-engineering tasks to a self-hosted OpenHands instance.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { OpenHandsClient, OpenHandsError } from "./client.js";
function readConfig() {
    const baseUrl = process.env.OPENHANDS_BASE_URL;
    if (!baseUrl) {
        throw new Error("OPENHANDS_BASE_URL is required (e.g. http://100.87.211.76:3000 over tailnet, " +
            "or https://openhands.heal-digital.com via Cloudflare).");
    }
    // Optional HTTP BasicAuth (Traefik-fronted deployments without CF Access)
    const user = process.env.OPENHANDS_BASIC_USER;
    const password = process.env.OPENHANDS_BASIC_PASSWORD;
    const basicAuth = user && password ? { user, password } : undefined;
    // Optional Cloudflare Access Service Token (deployments behind CF Access)
    const cfClientId = process.env.CF_ACCESS_CLIENT_ID;
    const cfClientSecret = process.env.CF_ACCESS_CLIENT_SECRET;
    const cfAccess = cfClientId && cfClientSecret
        ? { clientId: cfClientId, clientSecret: cfClientSecret }
        : undefined;
    // Optional OpenHands master session API key (for /api/v1/* endpoints)
    const sessionApiKey = process.env.OPENHANDS_SESSION_API_KEY;
    return { baseUrl, basicAuth, cfAccess, sessionApiKey };
}
function toError(err) {
    const text = err instanceof OpenHandsError
        ? `OpenHands API error: ${err.message}\n` +
            (err.body ? `body: ${JSON.stringify(err.body).slice(0, 500)}` : "")
        : err instanceof Error
            ? err.message
            : String(err);
    return { isError: true, content: [{ type: "text", text }] };
}
function toJson(value) {
    return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}
async function main() {
    const cfg = readConfig();
    const client = new OpenHandsClient(cfg);
    const server = new McpServer({
        name: "openhands-mcp",
        version: "0.1.0",
    });
    server.tool("openhands_health", "Returns the OpenHands server health status and uptime/resource stats. " +
        "Use this first to confirm the backend is reachable before scheduling work.", {}, async () => {
        try {
            const [health, info] = await Promise.all([
                client.health(),
                client.serverInfo(),
            ]);
            return toJson({
                health,
                uptime_seconds: info.uptime,
                idle_seconds: info.idle_time,
                resources: info.resources,
            });
        }
        catch (err) {
            return toError(err);
        }
    });
    // Tool: openhands_list_models
    //   query           – substring to filter models by (provider + name)
    //   verified_only   – limit to providers marked verified by OpenHands
    server.tool("openhands_list_models", "Search available LLM models in OpenHands. Filter by query string " +
        "(matches provider+name). Use to confirm which model to set in the UI " +
        "before launching a conversation (e.g. 'anthropic', 'openrouter').", {
        query: z.string().optional(),
        verified_only: z.boolean().optional(),
    }, async ({ query, verified_only }) => {
        try {
            const out = await client.searchModels(query, verified_only ?? false);
            return toJson({
                total: out.items.length,
                items: out.items.slice(0, 50),
            });
        }
        catch (err) {
            return toError(err);
        }
    });
    // Tool: openhands_list_conversations
    //   limit – max conversations to return (1..100, default 20)
    server.tool("openhands_list_conversations", "List existing OpenHands conversations (tasks/sessions). Use to check " +
        "for an in-flight task before starting a new one, or to surface IDs " +
        "for follow-up messages.", {
        limit: z.number().int().min(1).max(100).optional(),
    }, async ({ limit }) => {
        try {
            const out = await client.listConversations(limit ?? 20);
            return toJson(out);
        }
        catch (err) {
            return toError(err);
        }
    });
    server.tool("openhands_start_conversation", "Kick off a new OpenHands task in a fresh sandbox. The 'initial_user_msg' " +
        "becomes the first instruction to the agent (be specific — file paths, " +
        "expected outcome, constraints). Optional repository will be cloned in " +
        "the sandbox. Returns the conversation_id for follow-up calls.", 
    // initial_user_msg       – first instruction sent to the OpenHands agent
    // selected_repository    – repo slug (e.g. 'healdigital/Paperclip') to clone
    // selected_branch        – branch to check out in the cloned repo
    // conversation_trigger   – free-form label for the source (e.g. 'paperclip-agent')
    {
        initial_user_msg: z.string().min(1),
        selected_repository: z.string().optional(),
        selected_branch: z.string().optional(),
        conversation_trigger: z.string().optional(),
    }, async ({ initial_user_msg, selected_repository, selected_branch, conversation_trigger, }) => {
        try {
            const out = await client.startConversation({
                initial_user_msg,
                selected_repository,
                selected_branch,
                conversation_trigger,
            });
            return toJson(out);
        }
        catch (err) {
            return toError(err);
        }
    });
    server.tool("openhands_send_message", "Send a follow-up message to an existing OpenHands conversation. Use " +
        "this to course-correct or unblock a running agent (it can receive " +
        "instructions while executing).", {
        conversation_id: z.string().min(1),
        message: z.string().min(1),
    }, async ({ conversation_id, message }) => {
        try {
            const out = await client.sendMessage(conversation_id, message);
            return toJson(out);
        }
        catch (err) {
            return toError(err);
        }
    });
    server.tool("openhands_get_events", "Fetch recent events from a conversation (agent thoughts, tool calls, " +
        "outputs, errors). Use to poll progress on a running task.", 
    // conversation_id – target conversation id
    // limit           – max events to return (1..500, default 50)
    {
        conversation_id: z.string().min(1),
        limit: z.number().int().min(1).max(500).optional(),
    }, async ({ conversation_id, limit }) => {
        try {
            const out = await client.getEvents(conversation_id, limit ?? 50);
            return toJson(out);
        }
        catch (err) {
            return toError(err);
        }
    });
    server.tool("openhands_delete_conversation", "Delete an OpenHands conversation and its sandbox. Irreversible — use " +
        "only when the task is fully done and you have already exported any " +
        "artifacts you need.", {
        conversation_id: z.string().min(1),
    }, async ({ conversation_id }) => {
        try {
            const out = await client.deleteConversation(conversation_id);
            return toJson(out ?? { deleted: conversation_id });
        }
        catch (err) {
            return toError(err);
        }
    });
    const transport = new StdioServerTransport();
    await server.connect(transport);
    // Log to stderr — stdout is reserved for MCP protocol frames.
    const authModes = [
        cfg.basicAuth && "basicAuth",
        cfg.cfAccess && "cfAccess",
        cfg.sessionApiKey && "sessionApiKey",
    ]
        .filter(Boolean)
        .join("+") || "none";
    process.stderr.write(`[openhands-mcp] connected, base=${cfg.baseUrl} auth=${authModes}\n`);
}
main().catch((err) => {
    process.stderr.write(`[openhands-mcp] fatal: ${err instanceof Error ? err.stack : err}\n`);
    process.exit(1);
});
