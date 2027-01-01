// Replaces func_1509B8FC and func_1501D1D4, which load an event program and a
// cutscene, so that they apply the edits Studio wrote into this mod. An edit
// holds only what changed. The rest is copied from the script the player's own
// ROM supplies.
//
// With PLAYTEST it can also name one of them. The game then goes from the title
// menu straight to it. Mods made to share leave this out.
typedef unsigned char u8;
typedef short s16;
typedef unsigned short u16;
typedef int s32;
typedef unsigned int u32;

#define EDIT_BYTES 0x40000
#define CUTSCENE_BANK 6
#define PROGRAM_BANK 0x14

// The ID of a cutscene, whose number counts within its scene. The ID of an event
// program is its number, which is far smaller.
#define CUTSCENE 0x8000
#define CUTSCENE_ID(scene, number) (CUTSCENE | (scene) << 8 | (number))
#define CUTSCENE_SCENE(id) (((id) >> 8) & 0x7F)

// The fixed part of a loaded program, as func_1509B950 and the interpreter read it.
typedef struct {
    u16 key;  // the program's number, with flags above it
    u16 scene;
    u16 size;
} Program;

// Followed by `run_count` runs. All fields are big-endian, as in the game.
typedef struct {
    u16 id;
    u16 old_size;
    u32 old_sum;
    u16 new_size;
    u16 run_count;
    u32 byte_count;  // of the runs, which leads to the next edit
} Edit;

// Copies part of the original script, then adds `add_size` bytes that follow
// the run. Runs are padded to a multiple of four bytes.
typedef struct {
    u16 keep_from;
    u16 keep_size;
    u16 add_size;
    u16 padding;
} Run;

// Studio finds this table by its first word and fills in the rest.
typedef struct {
    u32 magic;
    u32 edit_count;
    u8 edits[EDIT_BYTES];
#ifdef PLAYTEST
    u32 start;  // the ID of a script plus one, or 0 for none
#endif
} Table;
Table studio_edits = {.magic = 0x43535431};

extern s32 D_800BE9F0;    // the scene being loaded
extern s32 D_800C3668[];  // the loaded cutscenes
// The recompiler names these after another use. They are the game's heap and
// asset functions: 10003C40, 10004074 and 1502B5C8.
void* __conker_mp3_alloc(s32 size, s32 tag, s32 pool, s32 flags);
void __conker_mp3_free(void* block);
void* __conker_mp3_load_asset(u32* size, s32 depth, ...);
void* func_1509B950(void* program);
s32 func_1502B4A8(void* script, s32 count);  // turns its offsets into addresses

static u32 sum(const u8* bytes, u32 size) {
    u32 total = 0;
    for (u32 i = 0; i < size; i++) total = total * 31 + bytes[i];
    return total;
}

static const Edit* find_edit(u16 id) {
    const u8* at = studio_edits.edits;
    for (u32 i = 0; i < studio_edits.edit_count; i++) {
        const Edit* edit = (const Edit*)at;
        if (edit->id == id) return edit;
        at += sizeof(Edit) + edit->byte_count;
    }
    return 0;
}

// Gives the edited script, or the original one if the edit does not fit it.
static u8* apply(u8* original, u32 size, u16 id) {
    const Edit* edit = find_edit(id);
    if (!edit) return original;
    // Another game version, or a script some other mod already changed.
    if (size != edit->old_size) return original;
    if (sum(original, size) != edit->old_sum) return original;
    u8* script = __conker_mp3_alloc(edit->new_size, 1, 2, 2);
    if (!script) return original;

    u8* out = script;
    const u8* at = (const u8*)(edit + 1);
    for (u32 i = 0; i < edit->run_count; i++) {
        const Run* run = (const Run*)at;
        const u8* kept = original + run->keep_from;
        const u8* added = (const u8*)(run + 1);
        for (u32 n = 0; n < run->keep_size; n++) *out++ = kept[n];
        for (u32 n = 0; n < run->add_size; n++) *out++ = added[n];
        at = added + ((run->add_size + 3) & ~3);
    }
    __conker_mp3_free(original);
    return script;
}

__attribute__((section(".recomp_patch"))) void* func_1509B8FC(s16 id) {
    u32 size;
    Program* program = __conker_mp3_load_asset(&size, 2, PROGRAM_BANK, id);
    program = (Program*)apply((u8*)program, program->size, id);
    program->key |= id;
    program->scene = D_800BE9F0;
    return func_1509B950(program);
}

__attribute__((section(".recomp_patch"))) s32 func_1501D1D4(s32 scene, s32 number, s32 owner) {
    u32 size;
    u8* script = __conker_mp3_load_asset(&size, 3, CUTSCENE_BANK, scene, number);
    // A slot can be empty.
    if (!script || !size) return D_800C3668[owner] = 0;
    script = apply(script, size, CUTSCENE_ID(scene, number));
    func_1502B4A8(script, 0);
    return D_800C3668[owner] = (s32)script;
}

#ifdef PLAYTEST
#define LEVEL_FRONTEND 0x1D
#define SCREEN_NONE 0
#define SCREEN_TITLE 3
#define SCREEN_FADE_OUT 7
#define TITLE_LOADED 5

extern u8 D_800E0B94;  // the menu screen that is open
extern u8 D_8008FDA4;  // how much of the saved games the title menu has read
extern void (*D_800E0A88)(void);  // what the fade out leads to
extern u8 D_8008FD74;              // its speed
extern s16 D_8008FDAC;            // the event that func_151E30C4 starts while this is set
extern u8 D_8008FDB4;

// The Chapters page ends in this function. It marks the events before the chosen
// one as done and opens its scene.
void func_151E30C4(void);
// Changes the scene. The Chapters page makes the same request, for one player.
void func_1501C730(s32 request, s32 scene, s32 entrance, s32 view, s32 players);
#define REQUEST_PLAY 6

extern u8 D_800C35C4;  // the cutscene that a scene starts with, plus one
extern u8 D_800C35C5;  // set unless it goes on from another one
extern s32 D_800C3C90;  // how the caller of a cutscene adjusts it, or 0

// The ID of a cutscene while its scene loads.
static u32 opening;

// Runs with each update of the title menu, and leaves it as the Chapters page does.
__attribute__((section(".recomp_hook_return.func_151E530C"))) void start_script(void) {
    u32 id = studio_edits.start - 1;
    if (!studio_edits.start || D_800BE9F0 != LEVEL_FRONTEND ||
        D_800E0B94 != SCREEN_TITLE || D_8008FDA4 < TITLE_LOADED)
        return;
    // Only once, so that quitting to the title still leads to the menu.
    studio_edits.start = 0;
    if (id & CUTSCENE) {
        opening = id;
        // Or the menu goes on in the scene once the cutscene ends.
        D_800E0B94 = SCREEN_NONE;
        func_1501C730(REQUEST_PLAY, CUTSCENE_SCENE(id), 0, 0, 1);
        return;
    }
    D_8008FDAC = id;
    D_8008FDB4 = 1;
    D_800E0A88 = func_151E30C4;
    D_8008FD74 = 8;
    D_800E0B94 = SCREEN_FADE_OUT;
}

// A scene that loads forgets the cutscenes of the last one here, and then starts
// the one it was opened for.
__attribute__((section(".recomp_hook_return.func_15008248"))) void start_cutscene(void) {
    if (!opening || D_800BE9F0 != CUTSCENE_SCENE(opening)) return;
    D_800C35C4 = (opening & 0xFF) + 1;
    D_800C35C5 = 1;
    D_800C3C90 = 0;
    opening = 0;
}

// The Chapters page chooses its own event again.
__attribute__((section(".recomp_hook_return.func_151E30C4"))) void event_started(void) {
    D_8008FDB4 = 0;
}
#endif
