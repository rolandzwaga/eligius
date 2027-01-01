import type {IEngineConfiguration} from '@configuration/types.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import type {ILintOptions} from './types.ts';

type TPathSegment = string | number;

const segmentPattern = /([A-Za-z_$][\w$]*)|\[(\d+)\]|\['((?:\\'|[^'])*)'\]/g;

function parsePath(path: string): TPathSegment[] {
  return [...path.matchAll(segmentPattern)].map(([, key, index, quoted]) =>
    index === undefined ? (key ?? quoted.replaceAll("\\'", "'")) : Number(index)
  );
}

function childOf(value: unknown, segment: TPathSegment): unknown {
  return isPlainObject(value) || Array.isArray(value)
    ? (value as Record<TPathSegment, unknown>)[segment]
    : undefined;
}

/**
 * The `json:` placeholders whose value the lint does not know: every one
 * without the `json` option, the listed ones when the option is a list. The
 * resolver gets a stand-in for them. Where the stand-in has the wrong kind,
 * the resolver throws, although the real value may be fine; this class then
 * gives it another stand-in.
 */
export class UnknownJson {
  private readonly _guesses = new Map<
    string,
    {segments: TPathSegment[]; attempt: number; value: unknown}
  >();
  private _count = 0;

  constructor(
    private readonly _configuration: IEngineConfiguration,
    private readonly _json: ILintOptions['json']
  ) {}

  /** Puts the stand-ins that were chosen so far in a copy of the configuration */
  fill(copy: IEngineConfiguration): void {
    for (const {segments, value} of this._guesses.values()) {
      const parent = segments
        .slice(0, -1)
        .reduce<unknown>(childOf, copy) as Record<TPathSegment, unknown>;
      parent[segments[segments.length - 1]] = value;
    }
  }

  /**
   * What to do with a resolver error at `path`.
   *
   * @returns `report` when it does not come from a stand-in, `retry` when
   * another stand-in was chosen, `ignore` when none of them fits
   */
  handleError(path: string): 'report' | 'retry' | 'ignore' {
    const segments = this._find(parsePath(path));
    if (segments === undefined) {
      return path.startsWith('routes') && this._hasUnknownTimeline()
        ? 'ignore'
        : 'report';
    }
    if (
      segments[0] === 'routes' &&
      (segments.length < 3 || segments[2] === 'name')
    ) {
      return 'report'; // The engine takes no placeholder there
    }
    const key = JSON.stringify(segments);
    const attempt = (this._guesses.get(key)?.attempt ?? -1) + 1;
    this._count++;
    // Unique values: names and route positions must differ from each other
    const values = [
      [],
      segments[segments.length - 1] === 'start' ? 0 : 1e9 + this._count,
      `unknown-${this._count}`,
      {start: 0},
    ];
    if (attempt >= values.length) {
      return 'ignore';
    }
    this._guesses.set(key, {segments, attempt, value: values[attempt]});
    return 'retry';
  }

  /** Whether a value is a `json:` placeholder of which only the name is known */
  isUnknown(value: unknown): boolean {
    return (
      typeof value === 'string' &&
      value.startsWith('json:') &&
      (this._json === undefined ||
        (Array.isArray(this._json) && this._json.includes(value.substring(5))))
    );
  }

  /** The place, on the way to `segments`, of a value the lint does not know */
  private _find(
    segments: readonly TPathSegment[],
    followed = false
  ): TPathSegment[] | undefined {
    let value: unknown = this._configuration;
    for (let i = 0; i <= segments.length; i++) {
      if (this.isUnknown(value)) {
        return segments.slice(0, i);
      }
      if (typeof value === 'string' && value.startsWith('config:')) {
        return followed
          ? undefined
          : this._find(parsePath(value.substring(7)), true);
      }
      value = childOf(value, segments[i]);
    }
    return undefined;
  }

  /** Whether a route may name a timeline or an action the lint cannot see */
  private _hasUnknownTimeline(): boolean {
    const timelines: unknown = this._configuration.timelines;
    const some = (value: unknown, test: (item: unknown) => boolean) =>
      this.isUnknown(value) || (Array.isArray(value) && value.some(test));
    const anyUnknown = (value: unknown, keys: readonly string[]) =>
      this.isUnknown(value) ||
      keys.some(key => this.isUnknown(childOf(value, key)));
    return some(
      timelines,
      timeline =>
        anyUnknown(timeline, ['uri']) ||
        some(
          childOf(timeline, 'timelineActions'),
          action =>
            anyUnknown(action, ['name', 'duration']) ||
            anyUnknown(childOf(action, 'duration'), ['start', 'end'])
        )
    );
  }
}
