#ifndef VISOR_CEF_BRIDGE_H
#define VISOR_CEF_BRIDGE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
  VISOR_CEF_DOWNLOAD_RUNNING,
  VISOR_CEF_DOWNLOAD_COMPLETE,
  VISOR_CEF_DOWNLOAD_CANCELED,
  // interrupt_reason is then a cef_download_interrupt_reason_t.
  VISOR_CEF_DOWNLOAD_INTERRUPTED,
} visor_cef_download_state_t;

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
  // Answers visor_cef_download_icon, unless the icon couldn't be read.
  void (*on_favicon)(void* user_data, const char* icon_url, const void* png_bytes, size_t png_length);
  void (*on_before_popup)(void* user_data, const char* target_url);
  void (*on_before_close)(void* user_data);
  void (*on_inspect)(void* user_data, int x, int y);
  // status is a cef_termination_status_t.
  void (*on_page_ended)(void* user_data, int status);
  void (*on_page_hung)(void* user_data);
  void (*on_page_recovered)(void* user_data);
  void (*on_auto_resize)(void* user_data, int width, int height);
  // With this, a page that closes itself stays until its owner closes it.
  void (*on_close_asked)(void* user_data);
  // Nothing is saved until visor_cef_save_download. Without this, a page can't download at all.
  void (*on_download)(void* user_data, uint32_t download, const char* suggested_name);
  // total is 0 while the size is unknown. After any state but running, the download is over.
  void (*on_download_changed)(
      void* user_data,
      uint32_t download,
      visor_cef_download_state_t state,
      int64_t received,
      int64_t total,
      int interrupt_reason);
  // The tab shows a new document, or the same one again.
  void (*on_page_started)(void* user_data);
  // A frame of origin inside the page at page_url asks for permissions, cef_media_access_permission_types_t bits.
  // It waits for visor_cef_answer_media. Without this, every page is refused.
  void (*on_media_asked)(
      void* user_data, uint32_t request, const char* origin, const char* page_url, uint32_t permissions);
  // The frame that asked is gone or shows something else, so nobody waits for the answer.
  void (*on_media_over)(void* user_data, uint32_t request);
  void (*on_media_use)(void* user_data, bool microphone, bool camera);
} visor_cef_callbacks_t;

typedef void (*visor_cef_devtools_message_fn)(
    void* user_data,
    const void* json_bytes,
    size_t json_length);

typedef void (*visor_cef_devtools_detached_fn)(void* user_data);

// extension_pipe is true when descriptors 3 and 4 are ready for Chromium's DevTools pipe. fake_media gives pages
// Chromium's made-up microphone and camera instead of this Mac's, for tests.
int visor_cef_init(
    const char* framework_dir,
    const char* main_bundle_dir,
    const char* cache_dir,
    const char* keychain_service_name,
    const char* keychain_account_name,
    bool extension_pipe,
    bool fake_media);

void visor_cef_shutdown(void);

// Called while a page's sideways scroll is being handled, once Chromium knows that neither the page nor its
// history has a use for it. Returns 0 when this Chromium has no such moment to watch.
typedef void (*visor_cef_swipe_spent_fn)(bool back);
int visor_cef_watch_swipes(visor_cef_swipe_spent_fn on_spent);

// NULL means the shared persistent profile; non-NULL is an isolated off-the-record context.
void* visor_cef_create_private_context(void);
void visor_cef_release_context(void* context);
void visor_cef_clear_storage(void* context);
void visor_cef_flush_cookies(void);

// Returns an opaque tab handle; the underlying CEF browser handle arrives via on_created.
void* visor_cef_create_browser(
    void* parent_nsview,
    const char* initial_url,
    void* context,
    const visor_cef_callbacks_t* callbacks,
    void* user_data);

void visor_cef_navigate(void* tab_handle, const char* url);
void visor_cef_go_back(void* tab_handle);
void visor_cef_go_forward(void* tab_handle);
void visor_cef_reload(void* tab_handle);
void visor_cef_stop_load(void* tab_handle);
// Chromium fetches and reads the icon, so a page can't pick an address for the app itself to ask.
void visor_cef_download_icon(void* tab_handle, const char* icon_url);
// Both answer on_download, and canceling also stops one that is running. Closing the tab cancels all of them.
// A held download pauses at its first news, the earliest CEF can pause one, until it is released. A small one can be
// complete by then.
void visor_cef_save_download(void* tab_handle, uint32_t download, const char* path, bool held);
void visor_cef_release_download(void* tab_handle, uint32_t download);
void visor_cef_cancel_download(void* tab_handle, uint32_t download);
// Answers on_media_asked. Does nothing once the request is over.
void visor_cef_answer_media(void* tab_handle, uint32_t request, bool allowed);
// While held, what a page asks with alert, confirm or before it is left waits for visor_cef_answer_dialog. Chromium's
// own alert would stay on screen after DevTools answered it, and crash the app when clicked. Letting go answers no to
// one still waiting.
void visor_cef_hold_dialogs(void* tab_handle, bool held);
// Returns false when no held dialog is waiting.
bool visor_cef_answer_dialog(void* tab_handle, bool accepted);
// Both answer on_page_hung. Ending the page is followed by on_page_ended.
void visor_cef_wait_for_page(void* tab_handle);
void visor_cef_end_page(void* tab_handle);
// Follows the size the page's content wants, through on_auto_resize, and gives the page the keyboard.
void visor_cef_fit_content(void* tab_handle, int min_width, int min_height, int max_width, int max_height);
void visor_cef_close_browser(void* tab_handle);
void visor_cef_destroy_tab(void* tab_handle);

size_t visor_cef_get_url(void* tab_handle, char* out_buf, size_t out_size);

void* visor_cef_devtools_attach(
    void* tab_handle,
    visor_cef_devtools_message_fn on_message,
    visor_cef_devtools_detached_fn on_detached,
    void* user_data);

int visor_cef_devtools_send(
    void* tab_handle,
    const void* json_bytes,
    size_t json_length);

void visor_cef_devtools_detach(void* observer_handle);

#ifdef __cplusplus
}
#endif

#endif
