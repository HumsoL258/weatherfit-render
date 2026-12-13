const origin = process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL;
if (!origin) throw new Error('Render did not provide a public HTTPS URL.');
process.env.PUBLIC_ORIGIN = origin;
if (process.env.RENDER_EXTERNAL_URL === 'https://weatherfit-nym7.onrender.com') {
  process.env.WEATHERFIT_GUEST_MODE ??= '1';
  process.env.PUBLIC_ORIGIN_ALIASES ||=
    'https://weatherfit.online,https://www.weatherfit.online,https://weatherfit-nym7.onrender.com';
}
process.env.WEATHERFIT_WORKBENCH = '1';
await import('../server/standalone.mjs');
