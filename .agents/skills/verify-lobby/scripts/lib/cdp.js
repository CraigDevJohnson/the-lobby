"use strict";

// A small Chrome DevTools Protocol client over Node's built-in WebSocket.
// It needs no package: the browser's debugging port speaks JSON over one socket.

// How long one call may take. A tab that is stuck answers nothing, ever.
const CALL_MS = 60000;
// A browser or a tab that stopped answering, as opposed to one that said no.
class Stuck extends Error {}

class CDP {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = new Set();
    socket.addEventListener("message", (event) => this.receive(event.data));
    socket.addEventListener("close", () => this.drop(new Error("the browser closed its debugging connection")));
  }

  static connect(url, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error(`the browser did not answer at ${url}`));
      }, timeoutMs);
      socket.addEventListener("open", () => {
        clearTimeout(timer);
        resolve(new CDP(socket));
      });
      socket.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error(`cannot reach the browser at ${url}`));
      });
    });
  }

  receive(data) {
    const message = JSON.parse(data);
    if (message.id === undefined) {
      for (const listener of [...this.listeners]) listener(message);
      return;
    }
    const waiter = this.pending.get(message.id);
    if (!waiter) return;
    this.pending.delete(message.id);
    if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message}`));
    else waiter.resolve(message.result);
  }

  drop(error) {
    for (const waiter of this.pending.values()) waiter.reject(error);
    this.pending.clear();
  }

  // sessionId names the page a command is for. Without one it goes to the browser.
  send(method, params = {}, sessionId) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Stuck(`${method} got no answer from the browser within ${CALL_MS / 1000} s`));
      }, CALL_MS);
      const settle = (done) => (value) => {
        clearTimeout(timer);
        done(value);
      };
      this.pending.set(id, { resolve: settle(resolve), reject: settle(reject), method });
      this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  // Calls listener with every event. Returns the function that stops it.
  on(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // The first event named method that passes the test, or an error after timeoutMs.
  waitFor(method, test = () => true, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const stop = this.on((message) => {
        if (message.method !== method || !test(message.params, message)) return;
        clearTimeout(timer);
        stop();
        resolve(message.params);
      });
      const timer = setTimeout(() => {
        stop();
        reject(new Error(`no ${method} within ${timeoutMs} ms`));
      }, timeoutMs);
    });
  }

  close() {
    this.socket.close();
  }
}

module.exports = { CDP, Stuck };
