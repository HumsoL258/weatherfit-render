const origin = process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL;
if (!origin) throw new Error('Render did not provide a public HTTPS URL.');
process.env.PUBLIC_ORIGIN = origin;
await import('../server/standalone.mjs');
