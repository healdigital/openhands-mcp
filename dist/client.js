// Thin client over the OpenHands V1 REST API. Auth model: optional HTTP Basic
// (for Traefik-fronted deployments using BasicAuth) and/or Cloudflare Access
// service token (for deployments behind CF Access). The OpenHands server
// itself has no native API auth — always bind it to a private network or
// front it with one of the above.
//
// Also forwards the X-Session-API-Key header if provided (OpenHands master
// API key from the `.keys` file in the container volume).
export class OpenHandsError extends Error {
    status;
    path;
    body;
    constructor(status, path, message, body) {
        super(`${path} -> HTTP ${status}: ${message}`);
        this.status = status;
        this.path = path;
        this.body = body;
        this.name = "OpenHandsError";
    }
}
export class OpenHandsClient {
    baseUrl;
    authHeader;
    cfAccess;
    sessionApiKey;
    timeoutMs;
    constructor(cfg) {
        this.baseUrl = cfg.baseUrl.replace(/\/+$/, "");
        this.timeoutMs = cfg.timeoutMs ?? 30_000;
        if (cfg.basicAuth) {
            const encoded = Buffer.from(`${cfg.basicAuth.user}:${cfg.basicAuth.password}`, "utf8").toString("base64");
            this.authHeader = `Basic ${encoded}`;
        }
        this.cfAccess = cfg.cfAccess;
        this.sessionApiKey = cfg.sessionApiKey;
    }
    async request(method, path, init = {}) {
        const url = new URL(this.baseUrl + path);
        if (init.query) {
            for (const [k, v] of Object.entries(init.query)) {
                if (v !== undefined)
                    url.searchParams.set(k, String(v));
            }
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        let res;
        try {
            res = await fetch(url, {
                method,
                signal: controller.signal,
                headers: {
                    "content-type": "application/json",
                    accept: "application/json",
                    ...(this.authHeader ? { authorization: this.authHeader } : {}),
                    ...(this.cfAccess
                        ? {
                            "CF-Access-Client-Id": this.cfAccess.clientId,
                            "CF-Access-Client-Secret": this.cfAccess.clientSecret,
                        }
                        : {}),
                    ...(this.sessionApiKey
                        ? { "X-Session-API-Key": this.sessionApiKey }
                        : {}),
                },
                body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
            });
        }
        finally {
            clearTimeout(timer);
        }
        const text = await res.text();
        let parsed = undefined;
        if (text) {
            try {
                parsed = JSON.parse(text);
            }
            catch {
                parsed = text;
            }
        }
        if (!res.ok) {
            throw new OpenHandsError(res.status, path, res.statusText, parsed);
        }
        return parsed;
    }
    // ---- Health & info -----------------------------------------------------
    health() {
        return this.request("GET", "/health");
    }
    serverInfo() {
        return this.request("GET", "/server_info");
    }
    // ---- Models & providers -----------------------------------------------
    searchModels(query, verifiedOnly = false) {
        return this.request("GET", "/api/v1/config/models/search", {
            query: { q: query, verified_only: verifiedOnly ? "true" : undefined },
        });
    }
    // ---- Conversations -----------------------------------------------------
    startConversation(input) {
        return this.request("POST", "/api/v1/app-conversations", { body: input });
    }
    listConversations(limit = 20) {
        return this.request("GET", "/api/v1/app-conversations/search", {
            query: { limit },
        });
    }
    sendMessage(conversationId, message) {
        return this.request("POST", `/api/v1/app-conversations/${encodeURIComponent(conversationId)}/send-message`, { body: { content: message } });
    }
    getEvents(conversationId, limit = 50) {
        return this.request("GET", `/api/v1/conversation/${encodeURIComponent(conversationId)}/events/search`, { query: { limit } });
    }
    deleteConversation(conversationId) {
        return this.request("DELETE", `/api/v1/app-conversations/${encodeURIComponent(conversationId)}`);
    }
}
