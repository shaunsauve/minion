// One shell per runtime directory. A second process hands its argv to the
// first over a unix socket and exits. Electron's single-instance lock is keyed
// by the generic Electron bundle id on this machine, so it is not the lock.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

function sendArgv(sock, argv) {
  return new Promise((resolve, reject) => {
    const client = net.connect(sock);
    let settled = false;
    let wrote = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      // A primary that quits can drop the socket after the bytes were written.
      // That delivery still counts; becoming a new primary would start a second shell.
      if (wrote) resolve();
      else reject(err || new Error('iahp shell: command socket closed'));
    };
    client.on('error', finish);
    client.on('connect', () => {
      wrote = true;
      client.end(JSON.stringify(argv));
    });
    client.on('close', () => finish());
  });
}

export async function claimShell(dir, argv, onCommand) {
  fs.mkdirSync(dir, { recursive: true });
  const sock = path.join(dir, 'commands.sock');

  const listen = () => new Promise((resolve, reject) => {
    const server = net.createServer((conn) => {
      let buf = '';
      conn.on('data', (chunk) => { buf += chunk; });
      conn.on('end', () => {
        let argv;
        try {
          argv = JSON.parse(buf);
        } catch (err) {
          console.error(err);
          return;
        }
        // Let the sender exit before the command runs. Quit stops the server
        // and would otherwise hold this handler across the socket close.
        setImmediate(() => {
          try { onCommand(argv); } catch (err) { console.error(err); }
        });
      });
    });
    server.once('error', reject);
    server.listen(sock, () => {
      resolve({
        role: 'primary',
        async close() {
          await new Promise((done) => server.close(() => done()));
          try { fs.unlinkSync(sock); } catch { /* already gone */ }
        },
      });
    });
  });

  try {
    return await listen();
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
  }

  try {
    await sendArgv(sock, argv);
    return { role: 'second', async close() {} };
  } catch {
    try { fs.unlinkSync(sock); } catch { /* stale socket already gone */ }
  }

  try {
    return await listen();
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    await sendArgv(sock, argv);
    return { role: 'second', async close() {} };
  }
}
