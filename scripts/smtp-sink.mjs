// 開發用：最小 SMTP 接收器，只把收到的信印出來，不做任何轉送。
// 用途是驗證「預約通知」的寄送流程，不會連到外部網路。
import net from "node:net";

const port = Number(process.env.SMTP_SINK_PORT || 2525);
let count = 0;

net
  .createServer(socket => {
    let buffer = "";
    let inData = false;
    let message = "";
    socket.write("220 smtp-sink ESMTP\r\n");

    socket.on("data", chunk => {
      buffer += chunk.toString("utf8");
      let index = buffer.indexOf("\r\n");
      while (index !== -1) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);

        if (inData) {
          if (line === ".") {
            inData = false;
            count += 1;
            console.log(`--- message ${count} ---\n${message}--- end ---`);
            message = "";
            socket.write("250 OK queued\r\n");
          } else {
            message += `${line.replace(/^\.\./, ".")}\n`;
          }
        } else {
          const upper = line.toUpperCase();
          if (upper.startsWith("EHLO") || upper.startsWith("HELO")) {
            socket.write("250-smtp-sink\r\n250-8BITMIME\r\n250 OK\r\n");
          } else if (upper.startsWith("MAIL FROM") || upper.startsWith("RCPT TO")) {
            socket.write("250 OK\r\n");
          } else if (upper === "DATA") {
            inData = true;
            socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
          } else if (upper === "QUIT") {
            socket.write("221 Bye\r\n");
            socket.end();
          } else if (upper === "RSET" || upper === "NOOP") {
            socket.write("250 OK\r\n");
          } else {
            socket.write("250 OK\r\n");
          }
        }
        index = buffer.indexOf("\r\n");
      }
    });

    socket.on("error", () => socket.destroy());
  })
  .listen(port, "127.0.0.1", () => {
    console.log(`smtp-sink listening on 127.0.0.1:${port}`);
  });
