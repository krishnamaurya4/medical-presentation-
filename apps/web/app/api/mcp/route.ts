import { handleMcp } from "@/lib/mcp";

export const dynamic = "force-dynamic";
export const POST = (req: Request) => handleMcp(req);
export const GET = () => new Response("LuminaMed MCP server. Send JSON-RPC with POST.", { status: 405, headers: { Allow: "POST" } });
export const DELETE = () => new Response(null, { status: 405 });
