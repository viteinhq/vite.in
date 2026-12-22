// Loaded into the app with NODE_OPTIONS. Logs every host and address the app tries to connect to.
import { Socket } from 'node:net';

const original = Object.getOwnPropertyDescriptor(Socket.prototype, 'connect');
const connect = original?.value as (...args: unknown[]) => Socket;

Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
  this.on('lookup', (_error, _address, _family, host) => console.log(`[lookup ${host}]`));
  this.on('connectionAttempt', (ip) => console.log(`[connect ${ip}]`));
  return connect.apply(this, args);
};
