import { env } from "cloudflare:workers";
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";
import { GitHubHandler } from "./github-handler";

type Props = { login: string; name: string; email: string; accessToken: string };
const BACKEND = "https://run-to-50k-api.jtcromer.workers.dev";

async function garmin(path: string) {
	const response = await fetch(`${BACKEND}${path}`, {
		headers: {
			Authorization: `Bearer ${(env as any).BACKEND_ACCESS_TOKEN}`,
			Accept: "application/json",
		},
	});
	const text = await response.text();
	if (!response.ok) throw new Error(`Garmin backend failed (${response.status}): ${text}`);
	return JSON.parse(text);
}

function result(data: unknown) {
	return {
		content: [{ text: JSON.stringify(data), type: "text" as const }],
		structuredContent: data as Record<string, unknown>,
	};
}

function createServer() {
	const server = new McpServer({ name: "Josh Garmin Training", version: "1.0.0" });
	const props = getMcpAuthContext()?.props as Props | undefined;
	if (!props || props.login.toLowerCase() !== "firemarshal403") return server;

	server.registerTool(
		"garmin_recent_activities",
		{
			description: "Read Josh's recent Garmin activities with every summary metric Garmin provides.",
			inputSchema: z.object({ limit: z.number().int().min(1).max(100).default(10) }),
		},
		async ({ limit }) => result(await garmin(`/garmin/activities?limit=${limit}`)),
	);

	server.registerTool(
		"garmin_activity_details",
		{
			description: "Read the complete unfiltered Garmin record for one activity, including all available laps, splits, heart rate, cadence, elevation, power, temperature, running dynamics, training effect, device and sensor metrics.",
			inputSchema: z.object({ activity_id: z.number().int().positive() }),
		},
		async ({ activity_id }) => result(await garmin(`/garmin/activity?id=${activity_id}`)),
	);

	server.registerTool(
		"garmin_daily_summary",
		{
			description: "Read Josh's Garmin daily wellness and recovery summary for a YYYY-MM-DD date.",
			inputSchema: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
		},
		async ({ date }) => result(await garmin(`/garmin/daily?date=${encodeURIComponent(date)}`)),
	);

	return server;
}

const mcpHandler = createMcpHandler(createServer);
const apiHandler = {
	fetch(request: Request, bindings: Env, ctx: ExecutionContext) {
		return mcpHandler(request, bindings, ctx);
	},
} satisfies ExportedHandler<Env>;

export default new OAuthProvider<Env>({
	apiHandler,
	apiRoute: "/mcp",
	authorizeEndpoint: "/authorize",
	clientRegistrationEndpoint: "/register",
	defaultHandler: GitHubHandler as any,
	tokenEndpoint: "/token",
	resourceMetadata: { resource: (env as any).MCP_RESOURCE },
});
