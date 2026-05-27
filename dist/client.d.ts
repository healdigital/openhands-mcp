export interface CfAccessServiceToken {
    clientId: string;
    clientSecret: string;
}
export interface OpenHandsClientConfig {
    baseUrl: string;
    basicAuth?: {
        user: string;
        password: string;
    };
    cfAccess?: CfAccessServiceToken;
    sessionApiKey?: string;
    timeoutMs?: number;
}
export declare class OpenHandsError extends Error {
    readonly status: number;
    readonly path: string;
    readonly body?: unknown | undefined;
    constructor(status: number, path: string, message: string, body?: unknown | undefined);
}
export declare class OpenHandsClient {
    private readonly baseUrl;
    private readonly authHeader?;
    private readonly cfAccess?;
    private readonly sessionApiKey?;
    private readonly timeoutMs;
    constructor(cfg: OpenHandsClientConfig);
    private request;
    health(): Promise<string>;
    serverInfo(): Promise<{
        uptime: number;
        idle_time: number;
        resources: Record<string, unknown>;
    }>;
    searchModels(query?: string, verifiedOnly?: boolean): Promise<{
        items: Array<{
            provider: string;
            name: string;
            verified: boolean;
        }>;
    }>;
    startConversation(input: {
        initial_user_msg: string;
        selected_repository?: string;
        selected_branch?: string;
        conversation_trigger?: string;
        metadata?: Record<string, unknown>;
    }): Promise<{
        conversation_id: string;
        status?: string;
    }>;
    listConversations(limit?: number): Promise<{
        items: unknown[];
        total?: number;
    }>;
    sendMessage(conversationId: string, message: string): Promise<{
        accepted: boolean;
    }>;
    getEvents(conversationId: string, limit?: number): Promise<{
        items: unknown[];
    }>;
    deleteConversation(conversationId: string): Promise<unknown>;
}
