import dashToCamelCase from '@util/dash-to-camel-case.ts';
import {uppercaseFirstChar} from '@util/uppercase-first-char.ts';
import {
  type ClassDeclaration,
  type ExpressionWithTypeArguments,
  type SourceFile,
  ts,
} from 'ts-morph';
import {generateMetadata, type IMetadataSource} from './metadata-files.ts';

const getImplementedInterface = (
  classDecl: ClassDeclaration
): ExpressionWithTypeArguments | undefined => {
  // First check direct implementation (implements IController<T>)
  const implementsClause = classDecl
    .getHeritageClauses()
    .find(h => h.getToken() === ts.SyntaxKind.ImplementsKeyword);

  if (implementsClause) {
    return implementsClause.getTypeNodes()[0];
  }

  // Check if the class extends a generic base class (extends BaseController<T>)
  const extendsExpression = classDecl.getExtends();
  if (extendsExpression) {
    const typeArgs = extendsExpression.getTypeArguments();
    if (typeArgs.length > 0) {
      return extendsExpression;
    }
  }

  return undefined;
};

const readController = (
  sourceFile: SourceFile
): IMetadataSource | undefined => {
  const classDeclaration = sourceFile
    .getClasses()
    .find(stat => stat.isExported());
  if (!classDeclaration) {
    console.error(
      `Can't find an exported class in ${sourceFile.getBaseName()}`
    );
    return undefined;
  }
  const implementedType = getImplementedInterface(classDeclaration);
  if (!implementedType) {
    console.error(
      `Class ${classDeclaration.getName()} in ${sourceFile.getBaseName()} does not implement an interface or extend a generic base class.`
    );
    return undefined;
  }

  const typeArguments = implementedType.getTypeArguments();
  if (typeArguments.length === 0) {
    console.error(
      `Class ${classDeclaration.getName()} in ${sourceFile.getBaseName()} extends/implements ${implementedType.getText()}, but has no generic arguments`
    );
    return undefined;
  }
  const typeName = typeArguments[0].getText();

  const interfaceOrTypeAlias =
    sourceFile.getTypeAlias(typeName) ?? sourceFile.getInterface(typeName);
  if (
    !interfaceOrTypeAlias &&
    typeName !== 'TOperationData' &&
    typeName !== 'Record'
  ) {
    console.error(
      `The given typeref ${typeName} of ${implementedType.getText()} in ${sourceFile.getBaseName()} is neither a type alias or an interface`
    );
    return undefined;
  }

  return {
    name: classDeclaration.getNameOrThrow(),
    docs: classDeclaration.getJsDocs(),
    dataType: interfaceOrTypeAlias,
  };
};

generateMetadata({
  label: 'controller',
  directory: 'controllers',
  ignoredFiles: ['index.ts', 'types.ts', 'base-controller.ts'],
  keptFiles: ['types.ts'],
  metadataType: 'IControllerMetadata',
  read: readController,
  toExportName: fileName =>
    fileName.startsWith('dom-')
      ? 'DOMEventListenerController'
      : uppercaseFirstChar(dashToCamelCase(fileName)),
});
