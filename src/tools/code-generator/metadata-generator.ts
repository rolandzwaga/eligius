import dashToCamelCase from '@util/dash-to-camel-case.ts';
import {type SourceFile, SyntaxKind} from 'ts-morph';
import {generateMetadata, type IMetadataSource} from './metadata-files.ts';
import {escapeTemplateLiteral, getTag} from './shared.ts';

const readOperation = (sourceFile: SourceFile): IMetadataSource | undefined => {
  const statement = sourceFile
    .getVariableStatements()
    .find(
      stat => stat.isExported() && stat.isKind(SyntaxKind.VariableStatement)
    );
  if (!statement) {
    console.error(
      `Can't find an exported statement in ${sourceFile.getBaseName()}`
    );
    return undefined;
  }

  const declaration = statement.getDeclarations()[0];
  if (!declaration) {
    console.error(
      `Exported variable statement in ${sourceFile.getBaseName()} doesn't have any declarations`
    );
    return undefined;
  }

  const typeRef = declaration.getDescendantsOfKind(SyntaxKind.TypeReference)[0];
  if (!typeRef) {
    console.error(
      `declaration ${declaration.getName()} in ${sourceFile.getBaseName()} does not have any type refences`
    );
    return undefined;
  }

  const typeArgs = typeRef.getTypeArguments();
  if (!typeArgs.length) {
    console.error(
      `The type reference for ${declaration.getName()} in ${sourceFile.getBaseName()} doesn't have any generics`
    );
    return undefined;
  }

  // Use the type node's text (AST) rather than the resolved type (type checker)
  // This preserves the original written type name (e.g., "IAddControllerToElementOperationData")
  // instead of the resolved type which may be "any" for complex generic types
  const typeName =
    typeArgs[0]
      .getText()
      .replace(/<[^>]+>/g, '')
      .split('.')
      .pop() || '';
  if (!typeName) {
    console.error(
      `Can't figure out the type name of the typeref of ${declaration.getName()} in ${sourceFile.getBaseName()}`
    );
    return undefined;
  }

  const interfaceOrTypeAlias =
    sourceFile.getTypeAlias(typeName) ?? sourceFile.getInterface(typeName);
  if (
    !interfaceOrTypeAlias &&
    typeName !== 'TOperationData' &&
    typeName !== 'Record'
  ) {
    console.error(
      `The given typeref ${typeName} of ${declaration.getName()} in ${sourceFile.getBaseName()} is neither a type alias or an interface`
    );
    return undefined;
  }

  const docs = statement.getJsDocs();
  const category = getTag(docs)('category')?.getComment();
  return {
    name: declaration.getName(),
    docs,
    dataType: interfaceOrTypeAlias,
    extraLines: [
      `category: \`${escapeTemplateLiteral(typeof category === 'string' ? category : 'unknown')}\`,`,
    ],
  };
};

generateMetadata({
  label: 'operation',
  directory: 'operation',
  ignoredFiles: ['index.ts', 'types.ts'],
  keptFiles: ['types.ts', 'parameter-types.ts'],
  metadataType: 'IOperationMetadata',
  read: readOperation,
  toExportName: dashToCamelCase,
});
