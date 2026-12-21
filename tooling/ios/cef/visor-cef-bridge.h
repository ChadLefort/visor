#ifndef VISOR_CEF_BRIDGE_H
#define VISOR_CEF_BRIDGE_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
  void (*on_created)(void* user_data, void* browser_handle);
  void (*on_address_change)(void* user_data, const char* url);
  void (*on_title_change)(void* user_data, const char* title);
  void (*on_loading_state_change)(
      void* user_data,
      bool is_loading,
      bool can_go_back,
      bool can_go_forward);
  void (*on_loading_progress_change)(void* user_data, double progress);
  void (*on_load_error)(
      void* user_data,
      int error_code,
      const char* error_text,
      const char* failed_url);
  void (*on_favicon_url_change)(void* user_data, const char* icon_url);
  void (*on_before_popup)(void* user_data, const char* target_url);
  void (*on_before_close)(void* user_data);
} visor_cef_callbacks_t;

int visor_cef_init(
    const char* framework_dir,
    const char* main_bundle_dir,
    const char* cache_dir,
    int debug_port);

void visor_cef_shutdown(void);

// NULL means the shared persistent profile; non-NULL is an isolated off-the-record context.
void* visor_cef_create_private_context(void);
void visor_cef_release_context(void* context);
void visor_cef_clear_storage(void* context);

// Returns an opaque tab handle; the underlying CEF browser handle arrives via on_created.
void* visor_cef_create_browser(
    void* parent_nsview,
    const char* initial_url,
    void* context,
    const visor_cef_callbacks_t* callbacks,
    void* user_data);

void visor_cef_reparent(void* tab_handle, void* parent_nsview);
void visor_cef_navigate(void* tab_handle, const char* url);
void visor_cef_go_back(void* tab_handle);
void visor_cef_go_forward(void* tab_handle);
void visor_cef_reload(void* tab_handle);
void visor_cef_stop_load(void* tab_handle);
void visor_cef_close_browser(void* tab_handle);
void visor_cef_destroy_tab(void* tab_handle);

#ifdef __cplusplus
}
#endif

#endif
