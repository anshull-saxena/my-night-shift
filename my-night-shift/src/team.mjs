import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { OmegaRuntime, ProviderRegistry, ToolRegistry } from '@future-agi/omega-core';
import { agent, tool } from '@future-agi/omega-sdk';

// A deterministic provider routes each role to its sole tool. No hosted model or echo response
// pretends to implement code: the Builder's tool delegates that work to the real Tirion CLI.
export async function createTeam(root, actions, log) {
  const architect = JSON.parse(await readFile(join(root, 'omega.agent.json'), 'utf8'));
  const peers = JSON.parse(await readFile(join(root, 'factory.team.json'), 'utf8'));
  const tools = new ToolRegistry();
  let failure;
  const members = [architect, ...peers].map((spec) => {
    const action = tool({ name: spec.tools[0], description: spec.instructions, inputSchema: {},
      execute: async () => {
        try { await actions[spec.id](); return { completed: true }; }
        catch (error) { failure = error; throw error; }
      } });
    tools.register(action);
    return agent({ ...spec, tools: [action] });
  });
  const provider = {
    id: 'factory-router', supports: ['text'], billing: 'free',
    async generate(request) {
      if (request.messages.some((message) => message.role === 'tool')) return { content: 'Role finished; evidence is in the durable checkpoint.' };
      return { content: '', toolCalls: [{ id: `role-${request.agent.id}`, name: request.agent.tools[0], arguments: {} }] };
    },
  };
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(provider) });
  return async (id) => {
    failure = undefined;
    const member = members.find((entry) => entry.spec.id === id);
    if (!member) throw new Error(`Unknown role ${id}`);
    await log('agent.started', { agent: id });
    const output = await runtime.run(member.spec, { input: 'Execute the next saved phase of the active spec.',
      sessionId: `factory-${id}`, userId: 'factory', workspaceId: 'spec-to-app', maxTurns: 3 });
    if (failure) throw failure;
    if (output.status && output.status !== 'succeeded' && output.status !== 'completed') throw new Error(`Omega role ended ${output.status}`);
    await log('agent.completed', { agent: id });
  };
}
