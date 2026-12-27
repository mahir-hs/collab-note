import { apply, diff, OTClient, transformIndex, transformOps, type Op } from "@ot";

export interface Commit {
  author: string;
  sent: Op[];
  ops: Op[];
  version: number;
}

export class DemoServer {
  private log: Op[] = [];

  constructor(public text: string) {}

  get version(): number {
    return this.log.length;
  }

  commit(author: string, baseVersion: number, sent: Op[]): Commit {
    const ops = transformOps(sent, this.log.slice(baseVersion), false);
    this.text = apply(this.text, ops);
    this.log.push(...ops);
    return { author, sent, ops, version: this.version };
  }
}

export class Link {
  latency = 400;
  private held = false;
  private due = 0;
  private queue: (() => void)[] = [];

  get waiting(): number {
    return this.queue.length;
  }

  send(deliver: () => void): void {
    this.queue.push(deliver);
    setTimeout(() => {
      this.due++;
      this.flush();
    }, this.latency);
  }

  hold(held: boolean): void {
    this.held = held;
    this.flush();
  }

  private flush(): void {
    while (!this.held && this.due > 0) {
      this.due--;
      this.queue.shift()!();
    }
  }
}

export class Peer {
  readonly up = new Link();
  readonly down = new Link();
  private prev: string;
  private client: OTClient;

  constructor(
    readonly id: string,
    readonly el: HTMLTextAreaElement,
    server: DemoServer,
    publish: (commit: Commit) => void,
    private readonly changed: () => void,
  ) {
    this.prev = el.value = server.text;
    this.client = new OTClient(server.version, ({ baseVersion, ops }) =>
      this.up.send(() => publish(server.commit(id, baseVersion, ops))),
    );
    el.addEventListener("input", () => {
      const ops = diff(this.prev, el.value);
      this.prev = el.value;
      this.client.local(ops);
      changed();
    });
  }

  type(text: string): void {
    this.el.setRangeText(text, this.el.selectionStart, this.el.selectionEnd, "end");
    this.el.dispatchEvent(new Event("input"));
  }

  deliver(commit: Commit): void {
    this.down.send(() => {
      this.show(
        commit.author === this.id
          ? this.client.ack(commit.version, commit.ops.length)
          : this.client.receive(commit),
      );
      this.changed();
    });
  }

  private show(ops: Op[]): void {
    if (ops.length === 0) return;
    const { selectionStart, selectionEnd } = this.el;
    this.prev = this.el.value = apply(this.el.value, ops);
    this.el.setSelectionRange(transformIndex(selectionStart, ops), transformIndex(selectionEnd, ops));
  }
}
