import camelCaseToDash from '@util/camel-case-to-dash.ts';
import {
  type InterfaceDeclaration,
  type JSDoc,
  Project,
  type PropertySignature,
  type SourceFile,
  type TypeAliasDeclaration,
  ts,
} from 'ts-morph';
import {
  getElementMetadata,
  getNumberMetadata,
  toTags,
} from './number-metadata.ts';
import {getTypeFromProperty} from './property-type.ts';
import {
  escapeTemplateLiteral,
  getDataProperties,
  getPropertiesWithoutTags,
  getPropertiesWithTags,
  getTag,
  getTypeFromTag,
  removeGeneratedFiles,
  saveGeneratedFiles,
  toOperationDataType,
} from './shared.ts';
import {getShapeFromProperty} from './value-shape.ts';

type TDataType = TypeAliasDeclaration | InterfaceDeclaration;

/**
 * What a source file says about the operation or controller in it.
 */
export interface IMetadataSource {
  /** Name of the operation or controller */
  name: string;
  docs: JSDoc[];
  /** `undefined` for one that takes any operation data */
  dataType: TDataType | undefined;
  /** More metadata, as lines of the returned object */
  extraLines?: string[];
}

/**
 * What differs between the metadata of operations and of controllers.
 */
export interface IMetadataKind {
  /** For the messages: `operation` or `controller` */
  label: string;
  /** Name of the directory under `src`, and of its path alias */
  directory: string;
  /** Names of the source files without an operation or controller */
  ignoredFiles: string[];
  /** The hand-written files in the `metadata` directory */
  keptFiles: string[];
  /** Name of the metadata interface */
  metadataType: string;
  /** Finds the operation or controller, or logs why not and returns `undefined` */
  read(sourceFile: SourceFile): IMetadataSource | undefined;
  /** The name that the metadata file with this name (without extension) exports */
  toExportName(fileName: string): string;
}

/**
 * Writes a metadata file for every operation or controller, and an index of
 * them. Exits with code 1 when one of them fails.
 */
export function generateMetadata(kind: IMetadataKind): void {
  const outputDirectory = `./src/${kind.directory}/metadata`;
  const project = new Project({
    tsConfigFilePath: './tsconfig.json',
    compilerOptions: {
      noEmit: true, // Prevent emitting .js/.d.ts files for source files
    },
    skipAddingFilesFromTsConfig: true, // Don't load files from tsconfig (we'll add them manually)
  });
  project.addSourceFilesAtPaths(`./src/${kind.directory}/*.ts`);
  const sourceFiles = project
    .getSourceFiles()
    .filter(src => !kind.ignoredFiles.includes(src.getBaseName()));

  // Remove the output of sources that were renamed or removed
  removeGeneratedFiles(outputDirectory, kind.keptFiles);

  const failedFiles: string[] = [];
  const generatedFiles = sourceFiles.filter(sourceFile => {
    try {
      const source = kind.read(sourceFile);
      if (source) {
        writeMetadataFile(project, outputDirectory, kind, source);
        return true;
      }
    } catch (e) {
      console.error(
        `Failed to generate metadata for ${sourceFile.getBaseName()}: ${(e as Error).message}`
      );
    }
    failedFiles.push(sourceFile.getBaseName());
    return false;
  });

  // Only export the metadata files that were actually written
  writeIndexFile(
    project,
    outputDirectory,
    kind,
    generatedFiles.map(file => file.getBaseName())
  );
  saveGeneratedFiles(project);

  if (failedFiles.length) {
    console.error(
      `Metadata generation failed for ${failedFiles.length} ${kind.label} file(s): ${failedFiles.join(', ')}`
    );
    process.exit(1);
  }

  console.log('Ready.');
}

function writeMetadataFile(
  project: Project,
  outputDirectory: string,
  kind: IMetadataKind,
  {name, docs, dataType, extraLines = []}: IMetadataSource
): void {
  const fileName = camelCaseToDash(name);
  const outputSourceFile = project.createSourceFile(
    `${outputDirectory}/${fileName}.ts`,
    '',
    {overwrite: true}
  );

  // One without a dedicated data type takes any operation data
  const [importName, operationDataName, imports] = dataType
    ? toOperationDataType(dataType)
    : [undefined, 'TOperationData', []];

  // Use declaration-level `import type { … }` (not inline `import { type … }`).
  // Under verbatimModuleSyntax, an inline type specifier still emits a
  // side-effect `import "./mod"`, which drags the implementation (and thus
  // jquery) into the metadata-only bundle (`eligius/metadata`). A top-level
  // type-only import is fully elided.
  const addTypeImport = (moduleSpecifier: string, namedImports: string[]) =>
    outputSourceFile.addImportDeclaration({
      moduleSpecifier,
      isTypeOnly: true,
      namedImports,
    });
  if (importName) {
    addTypeImport(`@${kind.directory}/${fileName}.ts`, [importName]);
  } else {
    addTypeImport('@operation/types.ts', ['TOperationData']);
  }
  addTypeImport(`@${kind.directory}/metadata/types.ts`, [kind.metadataType]);
  for (const {importPath, types} of imports) {
    addTypeImport(importPath, types);
  }

  outputSourceFile.addFunction({
    name,
    isExported: true,
    returnType: `${kind.metadataType}<${operationDataName}>`,
    statements: writer => {
      writer.writeLine('return {');
      const description = docs.map(doc => doc.getCommentText()).join('');
      writer.writeLine(
        `description: \`${escapeTemplateLiteral(description)}\`,`
      );
      for (const line of extraLines) {
        writer.writeLine(line);
      }

      const properties = dataType ? getDataProperties(dataType) : [];
      const dependencies = getPropertiesWithTags(properties)('dependency');
      if (dependencies.length) {
        const names = dependencies.map(x => `'${x.getName()}'`).join(', ');
        writer.writeLine(`dependentProperties: [${names}],`);
      }
      const element = dependencies
        .filter(property => property.getName() === 'selectedElement')
        .map(property => getElementMetadata(tagsOf(property)))[0];
      if (element) {
        writer.writeLine(`element: ${JSON.stringify(element)},`);
      }
      const inputs = getPropertiesWithoutTags(properties)(
        'dependency',
        'output'
      );
      if (inputs.length) {
        writer.writeLine(`properties: {\n${toProperties(inputs)}\n},`);
      }
      const outputs = getPropertiesWithTags(properties)('output');
      if (outputs.length) {
        writer.writeLine(`outputProperties: {\n${toProperties(outputs)}\n}`);
      }
      writer.writeLine(`};`);
    },
  });

  outputSourceFile.organizeImports().formatText({
    indentSize: 2,
    insertSpaceAfterCommaDelimiter: true,
    convertTabsToSpaces: true,
    insertSpaceAfterTypeAssertion: true,
    ensureNewLineAtEndOfFile: true,
    indentStyle: ts.IndentStyle.Smart,
  });
}

const toProperties = (properties: PropertySignature[]): string =>
  properties.map(toProperty).join(',\n');

const tagsOf = (property: PropertySignature) =>
  toTags(
    property
      .getJsDocs()
      .flatMap(doc => doc.getTags())
      .map(tag => [tag.getTagName(), tag.getCommentText()])
  );

/** The numbers in fields have tags of their own, see `getShapeFromProperty` */
const hasNumbers = (description: string): boolean =>
  description.includes('ParameterType:number') ||
  (description.includes('"number"') && !description.includes('"fields"'));

const toProperty = (property: PropertySignature): string => {
  const tag = getTag(property.getJsDocs());
  const typeTag = tag('type');
  const shape = getShapeFromProperty(property);
  const type = typeTag
    ? getTypeFromTag(typeTag)
    : getTypeFromProperty(property);
  const number = [type, JSON.stringify(shape) ?? ''].some(hasNumbers)
    ? getNumberMetadata(tagsOf(property), property.getName())
    : undefined;

  return `${property.getName()}: {
        ${type}${shape ? `,\nshape: ${JSON.stringify(shape)}` : ''}${number ? `,\nnumber: ${JSON.stringify(number)}` : ''}${tag('required') ? ',\nrequired: true' : ''}${tag('erased') ? ',\nerased: true' : ''}
    }`;
};

function writeIndexFile(
  project: Project,
  outputDirectory: string,
  kind: IMetadataKind,
  fileNames: string[]
): void {
  const outputSourceFile = project.createSourceFile(
    `${outputDirectory}/index.ts`,
    '',
    {overwrite: true}
  );
  outputSourceFile.addExportDeclarations(
    fileNames.map(name => ({
      moduleSpecifier: `@${kind.directory}/metadata/${name}`,
      namedExports: [kind.toExportName(name.slice(0, -3))],
    }))
  );
  outputSourceFile.addExportDeclaration({
    moduleSpecifier: `@${kind.directory}/metadata/types.ts`,
  });
}
