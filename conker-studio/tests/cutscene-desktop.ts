// Release-webview test of what comes and goes in a cutscene: subtitles, pages,
// sounds, recordings, captions and the places of bubbles. Each edit is undone,
// redone, saved, opened again and compared with the original.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Library } from "../mcp/library.ts";
import { closeStudio, createStudioPage, origin } from "./studioPage.ts";

declare const studio: import("../src/studio/controller/StudioController.ts").StudioController;
const library = new Library({ rom: process.env.TEST_ROM });
const browser = await chromium.launch({
  executablePath: process.env.TEST_CHROMIUM,
  headless: true,
});
try {
  const { page, errors } = await createStudioPage(browser, library);
  const button = (name: string | RegExp) =>
      page.getByRole("button", { name, exact: typeof name === "string" }),
    click = (name: string | RegExp) => button(name).first().click(),
    field = (name: string) => page.getByLabel(name, { exact: true });
  const openCutscene = async (script: string) => {
    await page.evaluate((id) => studio.go(id), script);
    await click("Open in Cutscenes");
    await page.waitForFunction((id) => studio.stagedCutscene === id, script);
  };
  const editOf = (script: string) =>
      page.evaluate((id) => studio.edited[id], script),
    lastChange = () =>
      page.evaluate(() => studio.session?.undo.at(-1)?.label ?? null),
    revision = () => page.evaluate(() => studio.revision ?? -1),
    choose = (timelineRow: string | null, time: number) =>
      page.evaluate(
        ([timelineRow, time]) => {
          studio.set({ timelineRow });
          studio.seekCutscene!(time);
        },
        [timelineRow, time] as const,
      );
  /** The picture at a time, once it stands still and without a frame. */
  const picture = async (time: number) => {
    const row = await page.evaluate((time) => {
      const { timelineRow } = studio.tab;
      studio.set({ timelineRow: null });
      studio.seekCutscene!(time);
      return timelineRow;
    }, time);
    const draw = () =>
      page
        .locator("canvas.scene-viewport")
        .evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
    let last = "",
      now = await draw();
    for (let i = 0; i < 20 && now !== last; i++) {
      await page.waitForTimeout(100);
      [last, now] = [now, await draw()];
    }
    assert(now === last, `The picture at ${time} does not stand still`);
    await page.evaluate((timelineRow) => studio.set({ timelineRow }), row);
    return now;
  };
  /** Makes one change, and checks that undo and redo give back both states. */
  const change = async (
    script: string,
    label: RegExp,
    steps: () => Promise<unknown>,
    /** When the picture shows it. */
    time?: number,
  ) => {
    const look = async () => [
        await editOf(script),
        time === undefined ? null : await picture(time),
      ],
      before = await look(),
      first = await revision();
    await steps();
    await page.waitForFunction(
      (first) => !studio.busy && (studio.revision ?? -1) > first,
      first,
    );
    assert.match((await lastChange()) ?? "", label);
    const after = await look();
    assert.notDeepEqual(after[0], before[0]);
    if (time !== undefined) assert.notEqual(after[1], before[1], `${label}`);
    for (const [direction, expected] of [
      ["undo", before],
      ["redo", after],
    ] as const) {
      await page.evaluate((direction) => studio.edit(direction), direction);
      const now = await look();
      assert.deepEqual(now[0], expected[0], `${label} ${direction}`);
      assert(now[1] === expected[1], `${label} ${direction}: picture`);
    }
  };
  const write = async (name: string, words: string) => {
    await field(name).fill(words);
    await field(name).blur();
  };

  await page.goto(origin);
  await page.locator(".workspace-rail").waitFor();
  const script = "script:2:3";
  await openCutscene(script);
  const original = { early: await picture(340), late: await picture(1100) };
  // The first edit asks for a project.
  await choose(null, 300);
  await click(/^Subtitle at/);
  await click("Create project");
  await click("Create");
  await page.waitForFunction((id) => !!studio.edited[id], script);
  assert.match((await lastChange())!, /New subtitle at 0:05\.0/);
  await page.evaluate(() => studio.edit("undo"));
  assert.equal(await editOf(script), undefined);

  await change(
    script,
    /New subtitle/,
    async () => {
      await choose(null, 300);
      await click(/^Subtitle at/);
    },
    340,
  );
  // It is chosen, and its words can be typed at once.
  await field("Text of page 1").waitFor();
  const chosen = await page.evaluate(() => studio.tab.timelineRow);
  assert.match(chosen!, /^subtitle:subtitle:1$/);
  // Only what the project changes has a pencil.
  const pencils = page.locator(
    '.cutscene-timeline [data-row^="subtitle:"] [title*="Edited"]',
  );
  assert((await pencils.count()) <= 1);
  await change(
    script,
    /Subtitle text/,
    () => write("Text of page 1", "new words\nhere"),
    340,
  );
  await choose(chosen!, 340);
  await change(script, /New page/, () => click(/^New page at/));
  await change(script, /Subtitle text/, () => write("Text of page 2", "more"));
  await choose(chosen!, 330);
  await change(
    script,
    /Place of the subtitle/,
    async () => {
      const across = field("Across in percent");
      await across.fill("20");
      await across.press("Enter");
    },
    330,
  );
  await choose(null, 380);
  await field("Sound effect").selectOption({ index: 3 });
  await change(script, /New sound effect/, () => click(/^Sound effect at/));
  await choose(null, 380);
  await change(script, /New speech/, () => click(/^Recording at/));

  // What the original has can go, and has a way back beside it.
  const first = "subtitle:11:0";
  await choose(first, 1100);
  const pageCount = await page.getByLabel(/^Text of page \d+$/).count();
  assert(pageCount > 1);
  await change(script, /Page 1 of a subtitle removed/, () =>
    click("Remove page 1"),
  );
  await field(`Text of page ${pageCount}`).waitFor({ state: "detached" });
  await change(script, /put back/, () => click("Put back the original page 1"));
  await choose(first, 1100);
  await change(
    script,
    /Subtitle at .* removed/,
    () => click("Remove subtitle"),
    1100,
  );
  await choose("speech:253", 1100);
  await change(script, /Speech 253 at .* removed/, () =>
    click(/^Remove play.* at 0:16/),
  );

  // Changes lists all of it with the original beside it.
  await click("Changes");
  const changes = page.locator(".script-edits");
  for (const text of [/new words/, /Sound effect/, /Removed/])
    await changes.getByText(text).first().waitFor();
  await click("Properties");

  // Captions have no bubble, and keep their pages.
  const sung = "script:53:0";
  await openCutscene(sung);
  assert.equal(await editOf(sung), undefined);
  const words = await field("Text of caption page 2").inputValue();
  const sings = 2100;
  await change(
    sung,
    /Caption text/,
    () => write("Text of caption page 2", "la la la"),
    sings,
  );
  await change(
    sung,
    /Caption text/,
    () => click("Text of caption page 2: back to the original"),
    sings,
  );
  assert.equal(await editOf(sung), undefined);
  assert.equal(await field("Text of caption page 2").inputValue(), words);
  await write("Text of caption page 2", "la la la");
  await page.waitForFunction((id) => !!studio.edited[id], sung);
  // From outside, its words are below the picture.
  await click("Outside");
  assert.equal(await field("Subtitle").innerText(), "la la la");
  await click("Camera");

  // Prune juice pours from the barrel soon after the start.
  const pours = "script:0:2";
  await openCutscene(pours);
  /** How much of the picture is juice, and what shows through a row of it. */
  const juiceAt = async (time: number) =>
    page.evaluate(
      async (url) => {
        const image = await createImageBitmap(await (await fetch(url)).blob()),
          { width, height } = image,
          context = new OffscreenCanvas(width, height).getContext("2d")!;
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, width, height),
          isJuice = (at: number) =>
            data[at] > 60 && data[at + 1] < 40 && data[at + 2] > 60;
        let count = 0;
        for (let at = 0; at < data.length; at += 4) if (isJuice(at)) count++;
        const row = Array.from(
            { length: width },
            (_, x) => 4 * (Math.round(height * 0.4) * width + x),
          ),
          stream = row.slice(
            row.findIndex(isJuice),
            row.findLastIndex(isJuice),
          );
        return {
          share: count / (width * height),
          gaps: stream.filter(
            (at) => data[at + 1] >= Math.min(data[at], data[at + 2]),
          ).length,
        };
      },
      await picture(time),
    );
  assert((await juiceAt(0)).share < 0.001);
  const juice = await juiceAt(120);
  assert(juice.share > 0.02, `Juice: ${juice.share}`);
  assert.equal(juice.gaps, 0, "It is a single stream");
  assert((await juiceAt(0)).share < 0.001);

  // It is all there when the project opens again.
  const saved = [await editOf(script), await editOf(sung)];
  await page.evaluate(() => studio.save());
  await page.evaluate(() => studio.switchProject("loadRecent", 0));
  await page.waitForFunction(
    () => !studio.busy && !studio.session?.undo.length,
  );
  assert.deepEqual([await editOf(script), await editOf(sung)], saved);
  await openCutscene(sung);
  assert.equal(await field("Text of caption page 2").inputValue(), "la la la");
  await click("Text of caption page 2: back to the original");
  await page.waitForFunction((id) => !studio.edited[id], sung);

  // Taking it back by hand leaves the original.
  await openCutscene(script);
  const settle = async (steps: () => Promise<unknown>) => {
    const first = await revision();
    await steps();
    await page.waitForFunction(
      (first) => !studio.busy && (studio.revision ?? -1) > first,
      first,
    );
  };
  await choose(chosen!, 340);
  await settle(() => click("Remove subtitle"));
  await choose(null, 340);
  await settle(() => click(/^Put back Subtitle/));
  await settle(() => click(/^Put back /));
  const added = await page.evaluate(
    (id) => JSON.stringify(studio.edited[id]),
    script,
  );
  assert(added, "The new sounds are still there");
  for (const pattern of [/^sound:/, /^speech:/]) {
    const rows = await page
      .locator(".cutscene-timeline [data-row]")
      .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-row")!));
    for (const row of rows.filter((row) => pattern.test(row))) {
      await choose(row, 380);
      const remove = button(/^Remove play.* at 0:06\.3/);
      if (!(await remove.count())) continue;
      await settle(() => remove.first().click());
      break;
    }
  }
  assert.equal(await editOf(script), undefined);
  await choose(null, 340);
  assert((await picture(340)) === original.early);
  assert((await picture(1100)) === original.late);
  assert.deepEqual(errors, []);
  console.log("Cutscene additions in the app passed");
} finally {
  await closeStudio(browser, library);
}
