# Optional event VM observations

Studio can show the two decoded outcomes of a US event VM conditional. A compatible developer build can also report which transition occurred during an isolated playtest. Ordinary builds do not need this hook. They can still use the separate RT64 and picker features they support.

## Building the adapter

The adapter targets the US interpreter emitted inside `func_150A3A70` by Conker Recomp. Use a separate developer build of that project. Add [studio_trace.c](studio_trace.c) as a C11 source to the recompiled-functions target with the same `recomp.h` include path. Add this entry to its US recompiler configuration, regenerate the functions and rebuild.

```toml
[[patches.hook]]
func = "func_150A3A70"
before_vram = 0x150ADBC4
text = "{ extern void conker_studio_vm_fetch(uint8_t*, recomp_context*); conker_studio_vm_fetch(rdram, ctx); }"
```

Check that the call occurs immediately before the instruction fetch at `0x150ADBC4`, after the interpreter has selected an entry point. Check this again when changing recompiler or game version. This project does not patch an installed application. The adapter was tested by compiling a separate copy of the generated block with the call at that label, linking the adapter and existing objects, and running against a disposable launcher data directory. The regeneration route above requires a matching source checkout.

## Using it

1. Build or verify an RTZ for the open revision. In **Mod Builder → Recomp playtest**, choose the trusted executable you built. Check that profile isolation, RT64 and the conditional branch hook are detected.
2. Enable **Observe event branches for this test**, choose the menu or normal startup, then launch. Studio sets `CONKER_STUDIO_VM=1` only for an opted-in test.
3. Open a reported program and choose a transition to view both possible outcomes. **Observed** appears only on the matching edge. On exit or a later project revision the report is stale. A new run replaces the previous observations.

At dispatch, `s0` holds the program, `s1` points to the current instruction and the low ten bits of the loaded key select the event, as in `func_1509B704`. The in-memory allocation length includes mutable state. It cannot be used as a source program length. For opcodes 16 and 17 the hook records the next fetch only if the program, event key, stack and scene still match. It writes a bounded diagnostic line to stdout, with all fields in decimal.

```text
[studio-vm1] <scene> <event> <from-byte-offset> <to-byte-offset> <opcode>
```

The editor checks both command boundaries, the source opcode and a unique matching destination before tagging a decoded edge. In the menu test, event 200 in scene 29 transitioned from 60 to 118 at opcode 16. Its fallthrough to 66 remained untagged. Two outcomes can both be observed over a longer playtest.

This is a set of up to 512 distinct transitions per interpreter thread, capped again at 512 in Studio. It provides no counts, chronological call stack or actor attribution. Unobserved edges may still execute. It does not emit raw program bytes or addresses. The stock event flag and script random-roll logs lack the necessary control-flow context.

# Script loader

[script-loader](script-loader) is the small mod that Studio puts in every NRM it builds. It replaces `func_1509B8FC`, which loads an event program, and `func_1501D1D4`, which loads a cutscene from bank 06. It applies the changes stored in its table to the script from the player's ROM. It checks the size and a checksum first, and leaves the script alone when either differs or when there is no memory for the edited copy. A cutscene is changed before `func_1502B4A8` turns its offsets into addresses, because those differ from run to run. The table names an event program by its number and a cutscene by `0x8000 | scene << 8 | number`. Sizes are 16-bit, so an edited script has to be smaller than 64 KB.

**Try it in the game** uses a second build of the same source, with `PLAYTEST` defined. It also names an event or a cutscene. Once the title menu has loaded, it opens an event with `func_151E30C4`, which the game's Chapters page uses and which marks the events before it as done. An event script has the same number as its event. For a cutscene it makes the scene change that the Chapters page ends with, which puts one player in the scene, and starts the cutscene as that scene loads (`func_15008248`). It marks no events as done, and the event that starts the cutscene in the game does not run. Packages you build never contain this part.

Studio only fills in the table, so building a mod needs no compiler. To change the loader, build RecompModTool in a Conker Recomp checkout, then regenerate `src/studio/pack/scriptLoader.json`. `--check` compares without writing. Different compiler versions can give different code.

```bash
python3 integrations/recomp/script-loader/build.py /path/to/conkers-bfd-recomp --clang /path/to/llvm/bin/clang
```
