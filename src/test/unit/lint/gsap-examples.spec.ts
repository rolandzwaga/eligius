import fs from 'node:fs';
import path from 'node:path';
import {lintConfiguration} from '@lint/lint-configuration.ts';
import {
  createChoreographyConfiguration,
  createTweenEntranceConfiguration,
  createTweenKeyframesConfiguration,
} from '@test/fixtures/gsap-example-configurations.ts';
import {Ajv} from 'ajv';
import {describe, expect, test} from 'vitest';

const examples = [
  ['tween entrance', createTweenEntranceConfiguration],
  ['tween keyframes', createTweenKeyframesConfiguration],
  ['choreography', createChoreographyConfiguration],
] as const;

// Gitignored output of `npm run generate-schema`, which `npm run build` runs
const schemaDirectory = path.resolve(process.cwd(), 'jsonschema');
const operationsDirectory = path.join(schemaDirectory, 'operations');
const configurationSchemaPath = path.join(
  schemaDirectory,
  'eligius-configuration.json'
);

function readJson(filePath: string) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/** The configuration schema refers to the schema of every operation */
function createValidator() {
  const ajv = new Ajv({
    strict: false,
    allErrors: true,
    validateFormats: false,
  });
  for (const file of fs.readdirSync(operationsDirectory)) {
    ajv.addSchema(readJson(path.join(operationsDirectory, file)));
  }
  return ajv.compile(readJson(configurationSchemaPath));
}

describe('GSAP example configurations', () => {
  test.each(examples)(
    'given the %s example, when linted, then there are no diagnostics',
    (_name, createExample) => {
      expect(
        lintConfiguration(createExample(), {
          customChoreographies: ['ChartIntro'],
        })
      ).toEqual([]);
    }
  );

  test.skipIf(!fs.existsSync(configurationSchemaPath))(
    'given the examples, when validated against the generated schema, then there are no schema errors',
    () => {
      const validate = createValidator();

      for (const [name, createExample] of examples) {
        validate(createExample());
        expect(validate.errors ?? [], name).toEqual([]);
      }
    }
  );
});
