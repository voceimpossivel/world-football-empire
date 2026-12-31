// Aviso fora do jogo. O servidor manda o aviso sem conteúdo; o texto é este, no idioma em que a pessoa ligou.
const TEXT = {
  'pt-BR': 'Tem algo esperando você no jogo.',
  en: 'Something is waiting for you in the game.',
  es: 'Hay algo esperándote en el juego.',
};
const lang = new URL(self.location.href).searchParams.get('lang');
self.addEventListener('push', (e) => e.waitUntil(self.registration.showNotification('World Football Empire', { body: TEXT[lang] ?? TEXT['pt-BR'], icon: '/flag.svg', tag: 'wfe' })));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((open) => (open.length ? open[0].focus() : self.clients.openWindow('/'))));
});
