import readline from 'node:readline';
import { UserRole } from '@clientsphere/shared';
import { handleMcpJsonRpc } from './mcpServer.js';

/**
 * Stdio JSON-RPC 2.0 transport for ClientSphere Controlled MCP Server.
 * Uses environment-scoped service identity (read-only by default unless approved).
 */
const rl = readline.createInterface({ input: process.stdin, terminal: false });

const serviceAuth = {
  userId: process.env.MCP_USER_ID || 'mcp-service-actor',
  organizationId: process.env.MCP_ORG_ID || '',
  role: (process.env.MCP_ROLE as UserRole) || UserRole.SALES_REP,
  sessionId: 'mcp-stdio-session',
  teamIds: [],
  email: 'mcp@clientsphere.local',
  firstName: 'MCP',
  lastName: 'Runner',
};

rl.on('line', async (line) => {
  if (!line.trim()) return;
  try {
    const req = JSON.parse(line);
    const resp = await handleMcpJsonRpc(serviceAuth, req);
    process.stdout.write(JSON.stringify(resp) + '\n');
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: (err as Error).message },
      }) + '\n'
    );
  }
});
