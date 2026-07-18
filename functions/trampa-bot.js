// Honeypot anti-scraper: retorna 403 para bots que siguen links invisibles
export function onRequest() {
  return new Response('Not Found', { status: 403 });
}
