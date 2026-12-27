self.addEventListener("push", event => {
  let payload = {
    title: "車燈廠 · 有新預約待審核",
    body: "請進入後台查看預約內容。",
    tag: "lampbook-booking",
    url: "/admin",
  };

  try {
    payload = { ...payload, ...(event.data ? event.data.json() : {}) };
  } catch {
    // 無效資料時仍顯示安全的預設通知。
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/favicon.png",
      badge: "/favicon.png",
      tag: payload.tag,
      renotify: true,
      data: { url: payload.url },
    })
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const path = event.notification.data?.url || "/admin";
  const target = new URL(path, self.registration.scope).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        if (client.url.startsWith(self.registration.scope) && "focus" in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
