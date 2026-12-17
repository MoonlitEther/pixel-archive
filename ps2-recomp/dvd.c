// Build with Zig 0.14.1 and libchdr 72db197125ab29f1ef3bec4066884ec0e10851c8.
// zig cc -target wasm32-wasi -mexec-model=reactor -O3 -DNDEBUG -Wl,--max-memory=134217728 -Wl,-z,stack-size=1048576 -s -Ilibchdr/include dvd.c libchdr/unity.c -o dvd.wasm
#include <libchdr/chd.h>
#include <stdlib.h>
#include <string.h>

__attribute__((import_module("disc"),import_name("read")))
extern int copy_range(uint64_t offset, void *dst, unsigned length);
static uint64_t pos, length;
static chd_file *image;
static uint32_t hunk, last=UINT32_MAX;
static uint8_t *scratch;
static uint8_t output[262144];

static uint64_t file_size(void *ctx) { return length; }
static int file_close(void *ctx) { return 0; }
static int file_seek(void *ctx, int64_t off, int origin) {
    int64_t base=origin==SEEK_SET ? 0 : origin==SEEK_CUR ? pos : length;
    if (off < -base || off > (int64_t)length-base) return -1;
    pos=base+off;
    return 0;
}
static size_t file_read(void *dst, size_t size, size_t count, void *ctx) {
    uint64_t bytes=(uint64_t)size*count;
    if (!size || !count || bytes>length-pos || bytes>UINT32_MAX || !copy_range(pos,dst,bytes)) return 0;
    pos+=bytes;
    return count;
}
static const core_file_callbacks ops={file_size,file_read,file_close,file_seek};

__attribute__((export_name("openDVD")))
int64_t open_dvd(uint64_t bytes) {
    if (image || bytes<124 || bytes>16ULL*1024*1024*1024) return -1;
    length=bytes;
    int error=chd_open_core_file_callbacks(&ops,&ops,CHD_OPEN_READ,NULL,&image);
    if (error) return -100-error;
    const chd_header *hdr=chd_get_header(image);
    hunk=hdr->hunkbytes;
    char meta[16];
    if (hdr->version!=5 || hdr->unitbytes!=2048 || !hunk || hunk%2048 || hunk>524288 ||
        chd_get_metadata(image,DVD_METADATA_TAG,0,meta,sizeof(meta),NULL,NULL,NULL)!=CHDERR_NONE) return -2;
    scratch=malloc(hunk);
    if (!scratch) return -3;
    chd_set_cache_budget(image,524288);
    return hdr->logicalbytes;
}

__attribute__((export_name("readDVD")))
int read_dvd(uint64_t at, unsigned n) {
    if (!scratch || !n || n>sizeof(output) || at+n<at || at+n>chd_get_header(image)->logicalbytes) return -1;
    uint8_t *out=output;
    while (n) {
        uint32_t index=at/hunk, within=at%hunk, take=hunk-within;
        if (take>n) take=n;
        if (index!=last) {
            last=UINT32_MAX;
            int err=chd_read(image,index,scratch);
            if (err) return -100-err;
            last=index;
        }
        memcpy(out,scratch+within,take);
        at+=take; out+=take; n-=take;
    }
    return (int)(uintptr_t)output;
}
