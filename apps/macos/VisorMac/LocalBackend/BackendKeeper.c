#include "BackendKeeper.h"

#include "../../../app/desktop/backend-keeper.h"

int visor_keep_backend(int argc, char **argv) {
    return keep_backend_when_asked(argc, argv);
}
