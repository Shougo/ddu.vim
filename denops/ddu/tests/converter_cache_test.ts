import { Ddu } from "../ddu.ts";
import { Loader } from "../loader.ts";
import { BaseFilter, type FilterArguments } from "../base/filter.ts";
import { BaseSource } from "../base/source.ts";
import { defaultContext, defaultDduOptions } from "../context.ts";
import type { DduItem, Item } from "../types.ts";

import type { Denops } from "@denops/std";
import { Lock } from "@core/asyncutil/lock";
import { assertEquals } from "@std/assert/equals";

type Params = Record<never, never>;

Deno.test("converterCache keeps expanded results in source order", async () => {
  const denops = {
    call: () => Promise.resolve(""),
    cmd: () => Promise.resolve(),
  } as unknown as Denops;
  const loader = new Loader();
  loader.registerExtension("source", "grep", new GrepSource());
  const converter = new PrefixConverter();
  converter.filter = ({ items }) =>
    Promise.resolve(
      items.flatMap((item) =>
        item.word === "match 2" ? [item, { ...item, word: "extra" }] : [item]
      ),
    );
  loader.registerExtension("filter", "expand", converter);
  const ddu = new Ddu(loader, new Lock(0));
  await ddu.start(denops, defaultContext(), {
    ...defaultDduOptions(),
    converterCache: true,
    sources: [{ name: "grep", options: { converters: ["expand"] } }],
  }, {});
  const words = () => ddu.getItems().map((item) => item.word);
  const expected = ["match 1", "match 2", "extra", "match 3"];
  assertEquals(words(), expected);
  await ddu.redraw(denops);
  assertEquals(words(), expected);
});

class GrepSource extends BaseSource<Params> {
  override kind = "file";
  override gather(): ReadableStream<Item[]> {
    return ReadableStream.from([[1, 2, 3].map((lineNr) => ({
      word: `match ${lineNr}`,
      action: { path: "/tmp/a.ts", lineNr },
    }))]);
  }
  override params(): Params {
    return {};
  }
}

class PrefixConverter extends BaseFilter<Params> {
  calls = 0;
  override filter(args: FilterArguments<Params>): Promise<DduItem[]> {
    this.calls++;
    return Promise.resolve(
      args.items.map((item) => ({ ...item, display: `> ${item.word}` })),
    );
  }
  override params(): Params {
    return {};
  }
}

Deno.test("converterCache keeps items of the same file apart", async () => {
  const denops = {
    call: () => Promise.resolve(""),
    cmd: () => Promise.resolve(),
  } as unknown as Denops;
  const loader = new Loader();
  loader.registerExtension("source", "grep", new GrepSource());
  const converter = new PrefixConverter();
  loader.registerExtension("filter", "prefix", converter);

  const ddu = new Ddu(loader, new Lock(0));
  const options = {
    ...defaultDduOptions(),
    converterCache: true,
    sources: [{ name: "grep", options: { converters: ["prefix"] } }],
  };
  await ddu.start(denops, defaultContext(), options, {});
  const displays = () => ddu.getItems().map((item) => item.display);
  const lines = () =>
    ddu.getItems().map((item) => (item.action as { lineNr: number }).lineNr);

  const expected = ["> match 1", "> match 2", "> match 3"];
  assertEquals(displays(), expected);

  // The second redraw is served from the cache.
  const calls = converter.calls;
  await ddu.redraw(denops);
  assertEquals(converter.calls, calls);
  assertEquals(displays(), expected);
  assertEquals(lines(), [1, 2, 3]);
});
