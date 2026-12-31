import type {IMessageTransport} from '@/types.ts';

/**
 * Channels in memory: every transport on the same channel gets what the others
 * send, synchronously and as JSON, like a server would pass it on.
 */
export function createMemoryChannels() {
  const channels = new Map<string, Set<(json: string) => void>>();
  const log: Array<Record<string, unknown>> = [];

  const transport = (channel: string): IMessageTransport => {
    const members = channels.get(channel) ?? new Set();
    channels.set(channel, members);
    let receive: (json: string) => void = () => {};
    const member = (json: string) => receive(json);
    members.add(member);
    return {
      send: data => {
        const json = JSON.stringify(data);
        log.push(JSON.parse(json));
        for (const other of [...members]) {
          if (other !== member) {
            other(json);
          }
        }
      },
      onReceive: handler => {
        receive = json => handler(JSON.parse(json));
      },
      close: () => {
        members.delete(member);
      },
    };
  };

  return {
    transport,
    /** Everything that was sent on any channel */
    log,
    /** How many transports are open on a channel */
    size: (channel: string) => channels.get(channel)?.size ?? 0,
  };
}
