// Thin client over the OpenHands V1 REST API. Auth model: optional HTTP Basic
// (for Traefik-fronted deployments using BasicAuth) and/or Cloudflare Access
// service token (for deployments behind CF Access). The OpenHands server
// itself has no native API auth — always bind it to a private network or
// front it with one of the above.
//
// Also forwards the X-Session-API-Key header if provided (OpenHands master
// API key from the `.keys` file in the container volume).

export interface CfAccessServiceToken {
  clientId: string;
  clientSecret: string;
}

export interface OpenHandsClientConfig {
  baseUrl: string;
  basicAuth?: { user: string; password: string };
  cfAccess?: CfAccessServiceToken;
  sessionApiKey?: string;
  timeoutMs?: number;
}

export class OpenHandsError extends Error {
  constructor(
    public readonly status: number,
    public readonly path: string,
    message: string,
    public readonly body?: unknown,
  ) {
    super(`${path} -> HTTP ${status}: ${message}`);
    this.name = "OpenHandsError";
  }
}

export class OpenHandsClient {
  private readonly baseUrl: string;
  private readonly authHeader?: string;
  private readonly cfAccess?: CfAccessServiceToken;
  private readonly sessionApiKey?: string;
  private readonly timeoutMs: number;

  constructor(cfg: OpenHandsClientConfig) {
    this.baseUrl = cfg.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = cfg.timeoutMs ?? 30_000;
    if (cfg.basicAuth) {
      const encoded = Buffer.from(
        `${cfg.basicAuth.user}:${cfg.basicAuth.password}`,
        "utf8",
      ).toString("base64");
      this.authHeader = `Basic ${encoded}`;
    }
    this.cfAccess = cfg.cfAccess;
    this.sessionApiKey = cfg.sessionApiKey;
  }

  private async request<T = unknown>(
    method: "GET" | "POST" | "DELETE" | "PATCH" | "PUT",
    path: string,
    init: { query?: Record<string, string | number | undefined>; body?: unknown } = {},
  ): Promise<T> {
    const url = new URL(this.baseUrl + path);
    if (init.query) {
      for (const [k, v] of Object.entries(init.query)) {
        if (v !== undefined) url.searchParams.set(k, String(v));
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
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
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text();
    let parsed: unknown = undefined;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      throw new OpenHandsError(res.status, path, res.statusText, parsed);
    }
    return parsed as T;
  }

  // ---- Health & info -----------------------------------------------------
  health(): Promise<string> {
    return this.request<string>("GET", "/health");
  }

  serverInfo(): Promise<{
    uptime: number;
    idle_time: number;
    resources: Record<string, unknown>;
  }> {
    return this.request("GET", "/server_info");
  }

  // ---- Models & providers -----------------------------------------------
  searchModels(query?: string, verifiedOnly = false): Promise<{
    items: Array<{ provider: string; name: string; verified: boolean }>;
  }> {
    return this.request("GET", "/api/v1/config/models/search", {
      query: { q: query, verified_only: verifiedOnly ? "true" : undefined },
    });
  }

  // ---- Conversations -----------------------------------------------------
  startConversation(input: {
    initial_user_msg: string;
    selected_repository?: string;
    selected_branch?: string;
    conversation_trigger?: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ conversation_id: string; status?: string }> {
    return this.request("POST", "/api/v1/app-conversations", { body: input });
  }

  listConversations(limit = 20): Promise<{ items: unknown[]; total?: number }> {
    return this.request("GET", "/api/v1/app-conversations/search", {
      query: { limit },
    });
  }

  sendMessage(
    conversationId: string,
    message: string,
  ): Promise<{ accepted: boolean }> {
    return this.request(
      "POST",
      `/api/v1/app-conversations/${encodeURIComponent(conversationId)}/send-message`,
      { body: { content: message } },
    );
  }

  getEvents(conversationId: string, limit = 50): Promise<{ items: unknown[] }> {
    return this.request(
      "GET",
      `/api/v1/conversation/${encodeURIComponent(conversationId)}/events/search`,
      { query: { limit } },
    );
  }

  deleteConversation(conversationId: string): Promise<unknown> {
    return this.request(
      "DELETE",
      `/api/v1/app-conversations/${encodeURIComponent(conversationId)}`,
    );
  }
}
