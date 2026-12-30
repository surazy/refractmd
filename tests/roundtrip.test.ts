import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { refractMdPlugin } from '../src/fastify/index';

describe('agent action roundtrip', () => {
  it('allows an agent to discover POST /api/checkout from Markdown and submit it', async () => {
    const app = Fastify();
    await app.register(refractMdPlugin, {
      siteUrl: 'http://localhost',
      transform: { includeFrontmatter: true },
    });

    app.get('/pricing', async (_req, reply) => {
      return reply.type('text/html; charset=utf-8').send(`
        <!doctype html>
        <html>
          <head><title>Pricing</title></head>
          <body>
            <main>
              <h1>Pricing</h1>
              <form id="checkout-form" action="/api/checkout" method="POST" enctype="application/json" aria-label="Checkout Plan">
                <select name="plan" required>
                  <option value="free">Free</option>
                  <option value="pro" selected>Pro</option>
                </select>
                <input type="email" name="email" required />
                <button type="submit">Start Checkout</button>
              </form>
            </main>
          </body>
        </html>
      `);
    });

    app.post<{ Body: { plan: string; email: string } }>('/api/checkout', async (req) => {
      return {
        status: 'confirmed',
        plan: req.body.plan,
        email: req.body.email,
      };
    });

    // 1. Agent requests /pricing as Markdown
    const mdRes = await app.inject({
      method: 'GET',
      url: '/pricing',
      headers: { accept: 'text/markdown' },
    });
    expect(mdRes.statusCode).toBe(200);
    const markdown = mdRes.body;

    // 2. Parse Endpoint, Content-Type, and default plan from Markdown Action Block
    const endpointMatch = markdown.match(/\*\*Endpoint:\*\*\s+`([A-Z]+)\s+([^`]+)`/);
    const contentTypeMatch = markdown.match(/\*\*Content-Type:\*\*\s+`([^`]+)`/);
    const planDefaultMatch = markdown.match(/`plan`\s+\(select,\s+required\):\s+"([^"]+)"/);

    expect(endpointMatch).toBeTruthy();
    expect(contentTypeMatch).toBeTruthy();
    expect(planDefaultMatch).toBeTruthy();

    const method = endpointMatch![1]! as 'POST';
    const url = endpointMatch![2]!;
    const contentType = contentTypeMatch![1]!;
    const defaultPlan = planDefaultMatch![1]!;

    // 3. Agent executes the discovered action
    const checkoutRes = await app.inject({
      method,
      url,
      headers: { 'content-type': contentType },
      payload: { plan: defaultPlan, email: 'agent@acme.dev' },
    });

    expect(checkoutRes.statusCode).toBe(200);
    expect(checkoutRes.json()).toEqual({
      status: 'confirmed',
      plan: 'pro',
      email: 'agent@acme.dev',
    });

    await app.close();
  });
});
