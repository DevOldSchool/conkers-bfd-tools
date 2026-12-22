// Optional producer for a developer-built US Recomp. See README.md here.
// Called before the VM fetch at 0x150ADBC4. Does not modify RDRAM or registers.
// Only publish direct conditional transitions, never raw bytecode or addresses.
#include "recomp.h"
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    uint32_t program, scene, from, to, op;
} studio_edge;

void conker_studio_vm_fetch(uint8_t *rdram, recomp_context *ctx) {
    static _Thread_local int enabled = -1;
    static _Thread_local struct {
        gpr program, stack;
        unsigned id, offset, op, scene;
    } previous;
    static _Thread_local studio_edge seen[1024];
    static _Thread_local unsigned count;
    if (enabled < 0) {
        const char *flag = getenv("CONKER_STUDIO_VM");
        enabled = flag && !strcmp(flag, "1");
    }
    if (!enabled || count >= 512) return;

    const gpr base = ctx->r16, pc = ctx->r17;
    const gpr start = UINT64_C(0xffffffff80000000);
    const gpr limit = start + 0x800000;
    if (base < start || base > limit - 32 || pc < base + 32 ||
        pc > limit - 2 || ((base | pc) & 1)) {
        previous.op = 0;
        return;
    }
    // func_1509B704 identifies an in-memory event by the low 10 bits of
    // its key. The allocation length includes runtime state after the code.
    const unsigned id = MEM_HU(0, base) & 0x3ffu;
    const unsigned size = MEM_HU(4, base);
    const unsigned offset = (unsigned)(pc - base);
    const unsigned scene = (unsigned)MEM_W(0, start + 0xbe9f0);
    if (id >= 204 || offset + 2 > size || size > limit - base || scene >= 69) {
        previous.op = 0;
        return;
    }
    if (previous.op && previous.program == base && previous.stack == ctx->r29 &&
        previous.scene == scene && previous.id == id) {
        unsigned slot = id ^ (previous.offset * 31u) ^ offset ^ scene;
        for (unsigned probe = 0; probe < 1024; probe++, slot++) {
            studio_edge *entry = &seen[slot % 1024];
            if (!entry->op) {
                *entry = (studio_edge){id, scene, previous.offset, offset, previous.op};
                count++;
                printf("[studio-vm1] %u %u %u %u %u\n",
                       scene, id, previous.offset, offset, previous.op);
                fflush(stdout);
                break;
            }
            if (entry->program == id && entry->scene == scene &&
                entry->from == previous.offset && entry->to == offset &&
                entry->op == previous.op) break;
        }
    }
    unsigned op = MEM_HU(0, pc) & 63u;
    previous.op = op == 16 || op == 17 ? op : 0;
    previous.program = base;
    previous.id = id;
    previous.stack = ctx->r29;
    previous.offset = offset;
    previous.scene = scene;
}
