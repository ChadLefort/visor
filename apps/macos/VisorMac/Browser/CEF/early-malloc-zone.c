#include <malloc/malloc.h>
#include <mach/mach.h>
#include <stdio.h>
#include <stdlib.h>

// Chromium's framework puts its own malloc zone ahead of the system's as it loads. For that it takes the system's zone
// out and puts it back, and a free() on another thread in between finds no zone for its memory and crashes the app.
// Chrome's main avoids it by first calling EarlyMallocZoneRegistration() (base/allocator/early_zone_registration_apple.cc
// in Chromium): while there is one thread, a stand-in goes ahead of the system's zone, and the framework, which knows it
// by name, later replaces only that. CEF doesn't offer the call (chromiumembedded/cef#3061), so this does the same.

static malloc_zone_t* gSystem;

static void* zone_malloc(malloc_zone_t* zone, size_t size) { return gSystem->malloc(gSystem, size); }
static void* zone_calloc(malloc_zone_t* zone, size_t count, size_t size) {
  return gSystem->calloc(gSystem, count, size);
}
static void* zone_valloc(malloc_zone_t* zone, size_t size) { return gSystem->valloc(gSystem, size); }
static void* zone_realloc(malloc_zone_t* zone, void* ptr, size_t size) { return gSystem->realloc(gSystem, ptr, size); }
static void* zone_memalign(malloc_zone_t* zone, size_t alignment, size_t size) {
  return gSystem->memalign(gSystem, alignment, size);
}
static unsigned zone_batch_malloc(malloc_zone_t* zone, size_t size, void** results, unsigned count) {
  return gSystem->batch_malloc(gSystem, size, results, count);
}

// free() asks each zone in turn, so owning nothing leads it on to the system's. CoreFoundation frees through the
// default zone without asking, which is why these still pass it on.
static size_t zone_size(malloc_zone_t* zone, const void* ptr) { return 0; }
static void zone_free(malloc_zone_t* zone, void* ptr) { gSystem->free(gSystem, ptr); }
static void zone_free_definite_size(malloc_zone_t* zone, void* ptr, size_t size) {
  gSystem->free_definite_size(gSystem, ptr, size);
}
static void zone_batch_free(malloc_zone_t* zone, void** pointers, unsigned count) {
  gSystem->batch_free(gSystem, pointers, count);
}
static void zone_try_free_default(malloc_zone_t* zone, void* ptr) { gSystem->try_free_default(gSystem, ptr); }

// The system's zone reports, checks and locks its own memory, so the stand-in has nothing to add.
static size_t zone_pressure_relief(malloc_zone_t* zone, size_t goal) { return 0; }
static kern_return_t inspect_enumerator(
    task_t task, void* context, unsigned type_mask, vm_address_t zone, memory_reader_t reader,
    vm_range_recorder_t recorder) {
  return KERN_SUCCESS;
}
static size_t inspect_good_size(malloc_zone_t* zone, size_t size) {
  return gSystem->introspect->good_size(gSystem, size);
}
static boolean_t inspect_check(malloc_zone_t* zone) { return 1; }
static void inspect_print(malloc_zone_t* zone, boolean_t verbose) {}
static void inspect_log(malloc_zone_t* zone, void* address) {}
static void inspect_lock(malloc_zone_t* zone) {}
static void inspect_statistics(malloc_zone_t* zone, malloc_statistics_t* stats) {}
static boolean_t inspect_no(malloc_zone_t* zone) { return 0; }
static void inspect_discharge(malloc_zone_t* zone, void* memory) {}

static malloc_introspection_t gIntrospection = {
  .enumerator = inspect_enumerator,
  .good_size = inspect_good_size,
  .check = inspect_check,
  .print = inspect_print,
  .log = inspect_log,
  .force_lock = inspect_lock,
  .force_unlock = inspect_lock,
  .reinit_lock = inspect_lock,
  .statistics = inspect_statistics,
  .zone_locked = inspect_no,
  .enable_discharge_checking = inspect_no,
  .disable_discharge_checking = inspect_lock,
  .discharge = inspect_discharge,
};

static malloc_zone_t gStandIn = {
  .version = 13,
  .zone_name = "DelegatingDefaultZoneForPartitionAlloc",
  .introspect = &gIntrospection,
  .malloc = zone_malloc,
  .calloc = zone_calloc,
  .valloc = zone_valloc,
  .realloc = zone_realloc,
  .memalign = zone_memalign,
  .batch_malloc = zone_batch_malloc,
  .size = zone_size,
  .free = zone_free,
  .free_definite_size = zone_free_definite_size,
  .batch_free = zone_batch_free,
  .pressure_relief = zone_pressure_relief,
};

static malloc_zone_t* default_zone(void) {
  vm_address_t* zones = NULL;
  unsigned count = 0;
  // malloc_default_zone() answers with the system's first zone, whichever is the default now.
  if (malloc_get_all_zones(mach_task_self(), NULL, &zones, &count) != KERN_SUCCESS || !count) return NULL;
  return (malloc_zone_t*)zones[0];
}

// A constructor, since the process already has more than one thread when SwiftUI's main makes the app.
__attribute__((constructor)) static void register_stand_in(void) {
  // Asking for it makes the system create it, which must come before the zones are put in order.
  malloc_zone_t* purgeable = malloc_default_purgeable_zone();

  gSystem = default_zone();
  if (!gSystem) return;
  if (gSystem->version >= 13 && gSystem->try_free_default) gStandIn.try_free_default = zone_try_free_default;

  // Registering adds a zone at the end, and removing one moves the last into its place.
  malloc_zone_register(&gStandIn);
  malloc_zone_unregister(gSystem);
  malloc_zone_register(gSystem);
  malloc_zone_unregister(purgeable);
  malloc_zone_register(purgeable);
}
