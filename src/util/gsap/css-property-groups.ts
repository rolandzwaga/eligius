// The linter uses this module too: keep it free of imports.

const SIDES = ['Top', 'Right', 'Bottom', 'Left'];
/** The sides that depend on the writing mode */
const LOGICAL_SIDES = [
  'Block',
  'BlockStart',
  'BlockEnd',
  'Inline',
  'InlineStart',
  'InlineEnd',
];
const BORDER_PARTS = ['Width', 'Style', 'Color'];

const withPrefix = (prefix: string, names: readonly string[]) =>
  names.map(name => `${prefix}${name}`);

const FONT_VARIANTS = withPrefix('fontVariant', [
  'Ligatures',
  'Caps',
  'Alternates',
  'Numeric',
  'EastAsian',
  'Position',
  'Emoji',
]);
const BACKGROUND_POSITION = ['backgroundPositionX', 'backgroundPositionY'];
const GRID_TEMPLATE = withPrefix('gridTemplate', ['Rows', 'Columns', 'Areas']);
const MASK_BORDER = withPrefix('maskBorder', [
  'Source',
  'Slice',
  'Width',
  'Outset',
  'Repeat',
  'Mode',
]);

/**
 * The longhands that a CSS property sets, for the properties that are more than
 * themselves: shorthands, aliases and logical properties. Which side a logical
 * property is depends on the writing mode, so it counts as every side.
 */
const LONGHANDS: ReadonlyMap<string, readonly string[]> = new Map<
  string,
  readonly string[]
>([
  ...createBoxEntries(),
  ...createBorderEntries(),
  ...Object.entries({
    background: [
      ...BACKGROUND_POSITION,
      ...withPrefix('background', [
        'Attachment',
        'Clip',
        'Color',
        'Image',
        'Origin',
        'Repeat',
        'Size',
      ]),
    ],
    backgroundPosition: BACKGROUND_POSITION,
    font: [
      ...FONT_VARIANTS,
      ...withPrefix('font', [
        'FeatureSettings',
        'Family',
        'Kerning',
        'LanguageOverride',
        'OpticalSizing',
        'Size',
        'SizeAdjust',
        'Stretch',
        'Style',
        'VariationSettings',
        'Weight',
      ]),
      'lineHeight',
    ],
    fontVariant: FONT_VARIANTS,
    fontWidth: ['fontStretch'],
    outline: withPrefix('outline', ['Color', 'Style', 'Width']),
    flex: ['flexGrow', 'flexShrink', 'flexBasis'],
    flexFlow: ['flexDirection', 'flexWrap'],
    gap: ['rowGap', 'columnGap'],
    gridGap: ['rowGap', 'columnGap'],
    gridRowGap: ['rowGap'],
    gridColumnGap: ['columnGap'],
    grid: [...GRID_TEMPLATE, 'gridAutoRows', 'gridAutoColumns', 'gridAutoFlow'],
    gridTemplate: GRID_TEMPLATE,
    gridArea: [
      'gridRowStart',
      'gridColumnStart',
      'gridRowEnd',
      'gridColumnEnd',
    ],
    gridRow: ['gridRowStart', 'gridRowEnd'],
    gridColumn: ['gridColumnStart', 'gridColumnEnd'],
    overflow: ['overflowX', 'overflowY'],
    overflowBlock: ['overflowX', 'overflowY'],
    overflowInline: ['overflowX', 'overflowY'],
    overscrollBehavior: ['overscrollBehaviorX', 'overscrollBehaviorY'],
    columns: ['columnWidth', 'columnCount'],
    columnRule: withPrefix('columnRule', BORDER_PARTS),
    listStyle: withPrefix('listStyle', ['Image', 'Position', 'Type']),
    textDecoration: withPrefix('textDecoration', [
      'Color',
      'Line',
      'Style',
      'Thickness',
    ]),
    textEmphasis: ['textEmphasisColor', 'textEmphasisStyle'],
    textStroke: ['textStrokeWidth', 'textStrokeColor'],
    placeContent: ['alignContent', 'justifyContent'],
    placeItems: ['alignItems', 'justifyItems'],
    placeSelf: ['alignSelf', 'justifySelf'],
    offset: withPrefix('offset', [
      'Anchor',
      'Distance',
      'Path',
      'Position',
      'Rotate',
    ]),
    mask: [
      ...MASK_BORDER,
      ...withPrefix('mask', [
        'Clip',
        'Composite',
        'Image',
        'Mode',
        'Origin',
        'Position',
        'Repeat',
        'Size',
      ]),
    ],
    maskBorder: MASK_BORDER,
    marker: ['markerStart', 'markerMid', 'markerEnd'],
    inlineSize: ['width', 'height'],
    blockSize: ['width', 'height'],
    minInlineSize: ['minWidth', 'minHeight'],
    minBlockSize: ['minWidth', 'minHeight'],
    maxInlineSize: ['maxWidth', 'maxHeight'],
    maxBlockSize: ['maxWidth', 'maxHeight'],
    wordWrap: ['overflowWrap'],
  }),
]);

/**
 * Returns the names under which a CSS property is compared with others: two
 * properties that set the same thing share a name, such as `margin` and
 * `marginLeft`.
 *
 * @param property - A camel-cased CSS property without a vendor prefix
 * @returns Its longhands, or the property itself when it is none of a
 * shorthand, an alias or a logical property
 */
export function getCssPropertyGroups(property: string): readonly string[] {
  return LONGHANDS.get(property) ?? [property];
}

function createBoxEntries(): [string, string[]][] {
  const entries: [string, string[]][] = [];
  for (const name of ['margin', 'padding', 'scrollMargin', 'scrollPadding']) {
    const longhands = withPrefix(name, SIDES);
    entries.push([name, longhands]);
    for (const side of LOGICAL_SIDES) {
      entries.push([`${name}${side}`, longhands]);
    }
  }
  const sides = SIDES.map(side => side.toLowerCase());
  for (const side of ['', ...LOGICAL_SIDES]) {
    entries.push([`inset${side}`, sides]);
  }
  return entries;
}

function createBorderEntries(): [string, string[]][] {
  const entries: [string, string[]][] = [];
  const sideLonghands = (side: string) =>
    withPrefix(`border${side}`, BORDER_PARTS);
  const allSides = SIDES.flatMap(sideLonghands);
  for (const side of SIDES) {
    entries.push([`border${side}`, sideLonghands(side)]);
  }
  for (const side of LOGICAL_SIDES) {
    entries.push([`border${side}`, allSides]);
  }
  for (const part of BORDER_PARTS) {
    const longhands = SIDES.map(side => `border${side}${part}`);
    for (const side of ['', ...LOGICAL_SIDES]) {
      entries.push([`border${side}${part}`, longhands]);
    }
  }

  const image = withPrefix('borderImage', [
    'Source',
    'Slice',
    'Width',
    'Outset',
    'Repeat',
  ]);
  entries.push(['borderImage', image], ['border', [...allSides, ...image]]);

  const radii = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(
    corner => `border${corner}Radius`
  );
  for (const corner of ['', 'StartStart', 'StartEnd', 'EndStart', 'EndEnd']) {
    entries.push([`border${corner}Radius`, radii]);
  }
  return entries;
}
