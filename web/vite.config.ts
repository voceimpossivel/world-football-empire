import { defineConfig } from 'vite';

// O provedor de login fica em outro domínio, definido em config.json; por isso connect-src aceita https:.
const CSP = `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' https:; manifest-src 'self'; base-uri 'none'; form-action 'none'`;

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  build: { target: 'es2023', assetsInlineLimit: 0 },
  server: { proxy: { '/v1': process.env['WFE_API_URL'] ?? 'http://127.0.0.1:8080', ...(process.env['WFE_LOGIN_URL'] && { '/login/auth': process.env['WFE_LOGIN_URL'] }) } },
  plugins: [{
    name: 'csp',
    apply: 'build', // o servidor de desenvolvimento injeta scripts embutidos
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  }],
});
