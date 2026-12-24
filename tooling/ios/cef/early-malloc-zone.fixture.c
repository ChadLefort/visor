#include <mach/mach.h>
#include <malloc/malloc.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>

// Replaces the default malloc zone as Chromium does while it loads, beside threads that allocate and free.

static atomic_bool done;

static void* allocate(void* unused) {
  void* held[64] = {0};
  for (unsigned i = 0; !done; i++) {
    free(held[i % 64]);
    held[i % 64] = malloc(16 + i % 2048);
  }
  for (int i = 0; i < 64; i++) free(held[i]);
  return NULL;
}

int main(int argc, char** argv) {
  pthread_t threads[4];
  for (int i = 0; i < 4; i++) pthread_create(&threads[i], NULL, allocate, NULL);

  for (int i = 0; i < 500; i++) {
    vm_address_t* zones = NULL;
    unsigned count = 0;
    malloc_get_all_zones(mach_task_self(), NULL, &zones, &count);

    malloc_zone_t* first = (malloc_zone_t*)zones[0];
    if (!first->zone_name || strcmp(first->zone_name, argv[1])) return 1;

    malloc_zone_t* next = calloc(1, sizeof(malloc_zone_t));
    if (!malloc_zone_from_ptr(next)) return 2;
    *next = *first;
    malloc_zone_register(next);
    malloc_zone_unregister(first);
  }

  done = true;
  for (int i = 0; i < 4; i++) pthread_join(threads[i], NULL);
  return 0;
}
