import type {IMessageTransport} from '@/types.ts';

/** Keeps the channels of Eligius apart from those of the page */
const CHANNEL_PREFIX = 'eligius:';

type TWindowWithChannels = Window & {
  BroadcastChannel?: typeof BroadcastChannel;
};

/**
 * The default transport: a `BroadcastChannel`, which reaches the other
 * windows, tabs and frames of the same browser on the same origin.
 *
 * @param windowRef - The window the engine runs in
 * @param channel - The channel of the configuration
 * @returns The transport
 * @throws Error when the window has no `BroadcastChannel`
 */
export function createBroadcastChannelTransport(
  windowRef: Window,
  channel: string
): IMessageTransport {
  const Channel = (windowRef as TWindowWithChannels).BroadcastChannel;
  if (Channel === undefined) {
    throw new Error('this window has no BroadcastChannel');
  }
  const broadcastChannel = new Channel(CHANNEL_PREFIX + channel);
  return {
    send: data => broadcastChannel.postMessage(data),
    onReceive: handler => {
      broadcastChannel.onmessage = event => handler(event.data);
    },
    close: () => broadcastChannel.close(),
  };
}
