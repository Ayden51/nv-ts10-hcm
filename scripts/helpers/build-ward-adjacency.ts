/**
 * scripts/helpers/build-ward-adjacency.ts
 *
 * Interactive CLI to build ward_adjacency_source.json.
 * Reads wards.json for autocomplete, saves progress after every ward.
 *
 * Run with: bun scripts/helpers/build-ward-adjacency.ts
 */

import { file, write } from "bun";
import type { Choice as PromptChoice } from "prompts";
import prompts from "prompts";

const WARDS_PATH = "data/processed/wards.json";
const OUTPUT_PATH = "data/processed/ward_adjacency_source.json";

const DONE = "__DONE__";
const UNDO = "__UNDO__";

const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
} as const;

const bold = (value: string): string => `${c.bold}${value}${c.reset}`;
const dim = (value: string): string => `${c.dim}${value}${c.reset}`;
const green = (value: string): string => `${c.green}${value}${c.reset}`;
const yellow = (value: string): string => `${c.yellow}${value}${c.reset}`;
const cyan = (value: string): string => `${c.cyan}${value}${c.reset}`;
const gray = (value: string): string => `${c.gray}${value}${c.reset}`;

type Choice = PromptChoice & {
  value: string;
};

type AdjacencyMap = Record<string, string[]>;

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

const isAdjacencyMap = (value: unknown): value is AdjacencyMap => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.values(value).every(isStringArray);
};

const loadWards = async (): Promise<string[]> => {
  const wards = await file(WARDS_PATH).json();

  if (!isStringArray(wards)) {
    throw new Error(`${WARDS_PATH} must contain a JSON array of ward names.`);
  }

  return wards;
};

const loadAdjacency = async (): Promise<AdjacencyMap> => {
  const outputFile = file(OUTPUT_PATH);

  if (!(await outputFile.exists())) {
    return {};
  }

  const adjacency = await outputFile.json();

  if (!isAdjacencyMap(adjacency)) {
    throw new Error(
      `${OUTPUT_PATH} must contain a JSON object whose values are arrays of ward names.`
    );
  }

  return adjacency;
};

const save = async (adjacency: AdjacencyMap): Promise<void> => {
  await write(OUTPUT_PATH, `${JSON.stringify(adjacency, null, 2)}\n`);
};

const buildChoices = (
  wards: string[],
  currentWard: string,
  alreadyAdded: Set<string>,
  hasNeighbors: boolean
): Choice[] => {
  const choices: Choice[] = [
    {
      title: green("✓  Done - move to next ward"),
      value: DONE,
    },
  ];

  if (hasNeighbors) {
    choices.push({
      title: yellow("<- Undo last added"),
      value: UNDO,
    });
  }

  for (const [index, ward] of wards.entries()) {
    if (ward === currentWard || alreadyAdded.has(ward)) {
      continue;
    }

    choices.push({
      title: ward,
      value: ward,
      description: `[${index}]`,
    });
  }

  return choices;
};

const suggest = (
  input: string,
  choices: PromptChoice[]
): Promise<PromptChoice[]> => {
  if (!input.trim()) {
    return Promise.resolve(choices);
  }

  const query = input.toLowerCase();

  return Promise.resolve(
    choices.filter(
      (choice) =>
        choice.value === DONE ||
        choice.value === UNDO ||
        choice.title.toLowerCase().includes(query)
    )
  );
};

const printHeader = (
  ward: string,
  index: number,
  total: number,
  neighbors: string[],
  wardIndex: Map<string, number>
): void => {
  const progress = `${index + 1}/${total}`;

  console.log();
  console.log(`  ${bold(ward)}  ${gray(`[${index}]  •  ${progress}`)} `);

  if (neighbors.length === 0) {
    console.log(`  ${dim("No neighbors added yet.")}`);
  } else {
    const list = neighbors
      .map(
        (neighbor) =>
          `${cyan(neighbor)} ${gray(`[${wardIndex.get(neighbor)}]`)}`
      )
      .join("  ");
    console.log(`  ${green("✓")} ${list}`);
  }

  console.log();
};

const main = async (): Promise<void> => {
  const wards = await loadWards();
  const wardIndex = new Map(wards.map((ward, index) => [ward, index]));
  const adjacency = await loadAdjacency();
  const completed = Object.keys(adjacency).length;

  console.log();
  console.log(bold("  Ward Adjacency Builder"));
  console.log(dim(`  ${wards.length} wards loaded from ${WARDS_PATH}`));
  console.log();
  console.log(
    dim("  Type 2-3 characters to filter.  ↑↓ navigate.  Enter to select.")
  );
  console.log(
    dim("  Ctrl+C at any time - progress is saved after each completed ward.")
  );

  if (completed > 0) {
    console.log();
    console.log(
      `  ${green("↺")} Resuming - ${bold(String(completed))}/${wards.length} wards already defined.`
    );
  }

  process.on("SIGINT", () => {
    console.log(
      `\n  ${yellow("Interrupted.")} Progress saved to ${OUTPUT_PATH}`
    );
    process.exit(0);
  });

  for (const [index, ward] of wards.entries()) {
    if (adjacency[ward] !== undefined) {
      continue;
    }

    const neighbors: string[] = [];

    while (true) {
      printHeader(ward, index, wards.length, neighbors, wardIndex);

      const choices = buildChoices(
        wards,
        ward,
        new Set(neighbors),
        neighbors.length > 0
      );
      const result = (await prompts({
        type: "autocomplete",
        name: "pick",
        message: "Add adjacent ward",
        choices,
        suggest,
        limit: 10,
      })) as { pick?: string };

      if (result.pick === undefined) {
        await save(adjacency);
        process.exit(0);
      }

      if (result.pick === DONE) {
        break;
      }

      if (result.pick === UNDO) {
        neighbors.pop();
        continue;
      }

      neighbors.push(result.pick);
    }

    adjacency[ward] = neighbors;
    await save(adjacency);

    const currentIndex = gray(`[${index}]`);
    const count = dim(
      `${neighbors.length} neighbor${neighbors.length === 1 ? "" : "s"}`
    );
    console.log(
      `  ${green("✓")} Saved ${bold(ward)} ${currentIndex}  ${count}`
    );
  }

  console.log();
  console.log(green(bold("  ✓ All wards complete!")));
  console.log(dim(`  Output written to ${OUTPUT_PATH}`));
  console.log();
};

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
