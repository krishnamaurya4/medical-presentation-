import { handleMcp } from "@/lib/mcp";

/** For apps that can't send headers (like a claude.ai custom connector), the key goes in the address. */
export const dynamic = "force-dynamic";
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  return handleMcp(req, (await params).key);
}
export const GET = () => new Response("LuminaMed MCP server. Send JSON-RPC with POST.", { status: 405, headers: { Allow: "POST" } });
