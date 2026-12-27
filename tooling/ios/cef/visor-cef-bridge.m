#import <Cocoa/Cocoa.h>
#import <dlfcn.h>
#import <objc/runtime.h>
#import <stdatomic.h>
#import <stdlib.h>
#import <string.h>

#include "include/capi/cef_app_capi.h"
#include "include/capi/cef_browser_capi.h"
#include "include/capi/cef_browser_process_handler_capi.h"
#include "include/capi/cef_callback_capi.h"
#include "include/capi/cef_client_capi.h"
#include "include/capi/cef_command_line_capi.h"
#include "include/capi/cef_cookie_capi.h"
#include "include/capi/cef_devtools_message_observer_capi.h"
#include "include/capi/cef_display_handler_capi.h"
#include "include/capi/cef_download_handler_capi.h"
#include "include/capi/cef_image_capi.h"
#include "include/capi/cef_jsdialog_handler_capi.h"
#include "include/capi/cef_life_span_handler_capi.h"
#include "include/capi/cef_load_handler_capi.h"
#include "include/capi/cef_permission_handler_capi.h"
#include "include/capi/cef_registration_capi.h"
#include "include/capi/cef_request_context_capi.h"
#include "include/capi/cef_request_handler_capi.h"
#include "include/capi/cef_values_capi.h"
#include "include/cef_api_hash.h"
#include "visor-cef-bridge.h"

// CEF requires NSApplication to conform to CrAppControlProtocol on macOS.
@interface NSApplication (VisorCEFBridge)
- (BOOL)isHandlingSendEvent;
- (void)setHandlingSendEvent:(BOOL)handlingSendEvent;
@end

static BOOL gHandlingSendEvent = NO;
// Chromium activates the app on its own (window setup, focus changes), which would pull Visor in
// front of whatever the owner is using. Calls made from inside CEF are dropped; Visor's own stay.
static int gInsideCef = 0;

@implementation NSApplication (VisorCEFBridge)
- (BOOL)isHandlingSendEvent {
  return gHandlingSendEvent;
}
- (void)setHandlingSendEvent:(BOOL)handlingSendEvent {
  gHandlingSendEvent = handlingSendEvent;
}
+ (void)load {
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    Method orig = class_getInstanceMethod(self, @selector(sendEvent:));
    Method swiz = class_getInstanceMethod(self, @selector(visor_cef_sendEvent:));
    if (orig && swiz) method_exchangeImplementations(orig, swiz);
    Method activateOld = class_getInstanceMethod(self, @selector(activateIgnoringOtherApps:));
    Method activateOldSwiz = class_getInstanceMethod(self, @selector(visor_cef_activateIgnoringOtherApps:));
    if (activateOld && activateOldSwiz) method_exchangeImplementations(activateOld, activateOldSwiz);
    Method activate = class_getInstanceMethod(self, @selector(activate));
    Method activateSwiz = class_getInstanceMethod(self, @selector(visor_cef_activate));
    if (activate && activateSwiz) method_exchangeImplementations(activate, activateSwiz);
  });
}
- (void)visor_cef_activateIgnoringOtherApps:(BOOL)flag {
  if (gInsideCef) return;
  [self visor_cef_activateIgnoringOtherApps:flag];
}
- (void)visor_cef_activate {
  if (gInsideCef) return;
  [self visor_cef_activate];
}
- (void)visor_cef_sendEvent:(NSEvent*)event {
  BOOL was = gHandlingSendEvent;
  gHandlingSendEvent = YES;
  [self visor_cef_sendEvent:event];
  gHandlingSendEvent = was;
}
@end

// Dynamically resolved CEF C API functions.
typedef const char* (*cef_api_hash_fn)(int, int);
typedef int (*cef_initialize_fn)(
    const cef_main_args_t*, const cef_settings_t*, cef_app_t*, void*);
typedef void (*cef_do_message_loop_work_fn)(void);
typedef void (*cef_shutdown_fn)(void);
typedef int (*cef_browser_host_create_browser_fn)(
    const cef_window_info_t*, cef_client_t*, const cef_string_t*,
    const cef_browser_settings_t*, cef_dictionary_value_t*, cef_request_context_t*);
typedef cef_request_context_t* (*cef_request_context_create_context_fn)(
    const cef_request_context_settings_t*, cef_request_context_handler_t*);
typedef cef_request_context_t* (*cef_request_context_get_global_context_fn)(void);
typedef cef_value_t* (*cef_value_create_fn)(void);
typedef int (*cef_string_utf8_to_utf16_fn)(const char*, size_t, cef_string_utf16_t*);
typedef int (*cef_string_utf16_to_utf8_fn)(const char16_t*, size_t, cef_string_utf8_t*);
typedef void (*cef_string_utf16_clear_fn)(cef_string_utf16_t*);
typedef void (*cef_string_utf8_clear_fn)(cef_string_utf8_t*);
typedef void (*cef_string_userfree_utf16_free_fn)(cef_string_userfree_utf16_t);
typedef size_t (*cef_string_list_size_fn)(cef_string_list_t);
typedef int (*cef_string_list_value_fn)(cef_string_list_t, size_t, cef_string_t*);

static cef_api_hash_fn p_cef_api_hash;
static cef_initialize_fn p_cef_initialize;
static cef_do_message_loop_work_fn p_cef_do_message_loop_work;
static cef_shutdown_fn p_cef_shutdown;
static cef_browser_host_create_browser_fn p_cef_browser_host_create_browser;
static cef_request_context_create_context_fn p_cef_request_context_create_context;
static cef_request_context_get_global_context_fn p_cef_request_context_get_global_context;
static cef_value_create_fn p_cef_value_create;
static cef_string_utf8_to_utf16_fn p_cef_string_utf8_to_utf16;
static cef_string_utf16_to_utf8_fn p_cef_string_utf16_to_utf8;
static cef_string_utf16_clear_fn p_cef_string_utf16_clear;
static cef_string_utf8_clear_fn p_cef_string_utf8_clear;
static cef_string_userfree_utf16_free_fn p_cef_string_userfree_utf16_free;
static cef_string_list_size_fn p_cef_string_list_size;
static cef_string_list_value_fn p_cef_string_list_value;

static BOOL gInitialized = NO;
static BOOL gPumpScheduled = NO;
static uint64_t gPumpAsked = 0;
static NSTimer* gFallbackPumpTimer = nil;
static int gBrowsers = 0;
static BOOL gExtensionPipe = NO;
static BOOL gFakeMedia = NO;

static cef_string_t make_cef_string(const char* s) {
  cef_string_t out = {0};
  if (s && s[0] && p_cef_string_utf8_to_utf16) {
    p_cef_string_utf8_to_utf16(s, strlen(s), &out);
  }
  return out;
}

static NSString* nsstring_from_cef(const cef_string_t* s) {
  if (!s || !s->str || s->length == 0 || !p_cef_string_utf16_to_utf8) return @"";
  cef_string_utf8_t utf8 = {0};
  p_cef_string_utf16_to_utf8(s->str, s->length, &utf8);
  NSString* result = utf8.str ? [[NSString alloc] initWithBytes:utf8.str
                                                         length:utf8.length
                                                       encoding:NSUTF8StringEncoding]
                              : @"";
  p_cef_string_utf8_clear(&utf8);
  return result ?: @"";
}

static void on_main(dispatch_block_t block) {
  if ([NSThread isMainThread]) {
    block();
  } else {
    dispatch_async(dispatch_get_main_queue(), block);
  }
}

static void pump(void) {
  if (!gInitialized || !p_cef_do_message_loop_work) return;
  gInsideCef++;
  p_cef_do_message_loop_work();
  gInsideCef--;
}

static void schedule_pump(int64_t delay_ms) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!gInitialized) return;
    if (delay_ms <= 0) {
      if (gPumpScheduled) return;
      gPumpScheduled = YES;
      dispatch_async(dispatch_get_main_queue(), ^{
        gPumpScheduled = NO;
        pump();
      });
      return;
    }
    // CEF means each request to replace the one before it.
    uint64_t asked = ++gPumpAsked;
    dispatch_after(
        dispatch_time(DISPATCH_TIME_NOW, delay_ms * NSEC_PER_MSEC),
        dispatch_get_main_queue(), ^{
          if (asked == gPumpAsked) pump();
        });
  });
}

// A page can need the pump without asking for it, so it runs 20 times a second while one is open.
static void set_fallback_pump(BOOL on) {
  if (on == (gFallbackPumpTimer != nil)) return;
  if (on) {
    gFallbackPumpTimer = [NSTimer scheduledTimerWithTimeInterval:0.05
                                                         repeats:YES
                                                           block:^(NSTimer* t) {
                                                             (void)t;
                                                             pump();
                                                           }];
  } else {
    [gFallbackPumpTimer invalidate];
    gFallbackPumpTimer = nil;
  }
}

// Static immortal ref-count callbacks for app-lifetime singletons.
static void CEF_CALLBACK noop_add_ref(cef_base_ref_counted_t* self) { (void)self; }
static int CEF_CALLBACK noop_release(cef_base_ref_counted_t* self) {
  (void)self;
  return 0;
}
static int CEF_CALLBACK noop_has_one_ref(cef_base_ref_counted_t* self) {
  (void)self;
  return 1;
}
static int CEF_CALLBACK noop_has_at_least_one_ref(cef_base_ref_counted_t* self) {
  (void)self;
  return 1;
}

static void init_static_base(cef_base_ref_counted_t* base, size_t size) {
  base->size = size;
  base->add_ref = noop_add_ref;
  base->release = noop_release;
  base->has_one_ref = noop_has_one_ref;
  base->has_at_least_one_ref = noop_has_at_least_one_ref;
}

static cef_browser_process_handler_t gBrowserProcessHandler;
static cef_app_t gApp;

static void CEF_CALLBACK on_schedule_work(
    cef_browser_process_handler_t* self, int64_t delay_ms) {
  (void)self;
  schedule_pump(delay_ms);
}

// With this feature on, Chromium starts its Alerts helper with the browser, and macOS asks to allow notifications in
// that helper's name. Setting the switch again replaces its value, so CEF's own list is kept.
static void disable_native_notifications(cef_command_line_t* cmd) {
  cef_string_t name = make_cef_string("disable-features");
  cef_string_userfree_t current = cmd->get_switch_value(cmd, &name);
  NSString* features = @"NativeNotifications";
  if (current && current->length > 0) {
    NSString* existing = [NSString stringWithCharacters:(const unichar*)current->str
                                                 length:current->length];
    features = [NSString stringWithFormat:@"%@,%@", existing, features];
  }
  if (current) p_cef_string_userfree_utf16_free(current);
  cef_string_t value = make_cef_string(features.UTF8String);
  cmd->append_switch_with_value(cmd, &name, &value);
  p_cef_string_utf16_clear(&name);
  p_cef_string_utf16_clear(&value);
}

static void add_switch(cef_command_line_t* cmd, const char* name, const char* value) {
  cef_string_t key = make_cef_string(name);
  if (value) {
    cef_string_t text = make_cef_string(value);
    cmd->append_switch_with_value(cmd, &key, &text);
    p_cef_string_utf16_clear(&text);
  } else {
    cmd->append_switch(cmd, &key);
  }
  p_cef_string_utf16_clear(&key);
}

static void CEF_CALLBACK on_before_cmd_line(
    cef_app_t* self, const cef_string_t* process_type, cef_command_line_t* cmd) {
  (void)self;
  (void)process_type;
  disable_native_notifications(cmd);

  // An extension that can't load would otherwise stop the app with an alert of Chromium's own.
  add_switch(cmd, "noerrdialogs", NULL);

  if (gFakeMedia) add_switch(cmd, "use-fake-device-for-media-stream", NULL);

  if (gExtensionPipe) {
    add_switch(cmd, "remote-debugging-pipe", NULL);
    // The pipe alone makes every page see navigator.webdriver, as if a robot were browsing.
    add_switch(cmd, "disable-blink-features", "AutomationControlled");
  }
}

static cef_browser_process_handler_t* CEF_CALLBACK get_bph(cef_app_t* self) {
  (void)self;
  return &gBrowserProcessHandler;
}

typedef struct VisorDownload {
  uint32_t id;
  // Set until it is said where the download goes. Released unused, it cancels the download.
  cef_before_download_callback_t* undecided;
  cef_download_item_callback_t* control;
  BOOL held;
  BOOL paused;
  struct VisorDownload* next;
} VisorDownload;

typedef struct VisorMediaRequest {
  uint32_t id;
  uint32_t permissions;
  cef_frame_t* frame;
  cef_media_access_callback_t* answer;
  struct VisorMediaRequest* next;
} VisorMediaRequest;

// Per-tab ref-counted state shared between Swift and CEF handlers.
typedef struct VisorCefTab {
  _Atomic int ref_count;
  visor_cef_callbacks_t callbacks;
  void* user_data;
  cef_browser_t* browser;
  __weak NSView* parent_view;
  NSString* pending_url;
  cef_unresponsive_process_callback_t* hang;
  VisorDownload* downloads;
  VisorMediaRequest* media;
  uint32_t last_media;
  cef_jsdialog_callback_t* dialog;
  BOOL holds_dialogs;
  BOOL closed;
} VisorCefTab;

static void tab_retain(VisorCefTab* tab) {
  if (tab) atomic_fetch_add_explicit(&tab->ref_count, 1, memory_order_relaxed);
}

static void tab_release(VisorCefTab* tab) {
  if (!tab) return;
  if (atomic_fetch_sub_explicit(&tab->ref_count, 1, memory_order_acq_rel) == 1) {
    tab->parent_view = nil;
    tab->pending_url = nil;
    free(tab);
  }
}

static void tab_forget_hang(VisorCefTab* tab) {
  if (!tab->hang) return;
  tab->hang->base.release(&tab->hang->base);
  tab->hang = NULL;
}

static void tab_forget_dialog(VisorCefTab* tab) {
  if (!tab->dialog) return;
  tab->dialog->base.release(&tab->dialog->base);
  tab->dialog = NULL;
}

static BOOL tab_answer_dialog(VisorCefTab* tab, BOOL accepted) {
  cef_jsdialog_callback_t* dialog = tab->dialog;
  if (!dialog) return NO;
  tab->dialog = NULL;
  cef_string_t input = {0};
  dialog->cont(dialog, accepted, &input);
  dialog->base.release(&dialog->base);
  return YES;
}

static VisorDownload* tab_find_download(VisorCefTab* tab, uint32_t id) {
  VisorDownload* download = tab->downloads;
  while (download && download->id != id) download = download->next;
  return download;
}

static void tab_end_download(VisorCefTab* tab, uint32_t id, BOOL cancel) {
  VisorDownload** link = &tab->downloads;
  while (*link && (*link)->id != id) link = &(*link)->next;
  VisorDownload* download = *link;
  if (!download) return;
  *link = download->next;
  if (download->control) {
    if (cancel) download->control->cancel(download->control);
    download->control->base.release(&download->control->base);
  }
  if (download->undecided) download->undecided->base.release(&download->undecided->base);
  free(download);
}

static void tab_cancel_downloads(VisorCefTab* tab) {
  while (tab->downloads) tab_end_download(tab, tab->downloads->id, YES);
}

static void tab_answer_media(VisorCefTab* tab, uint32_t id, BOOL allowed) {
  VisorMediaRequest** link = &tab->media;
  while (*link && (*link)->id != id) link = &(*link)->next;
  VisorMediaRequest* request = *link;
  if (!request) return;
  *link = request->next;
  if (allowed) {
    request->answer->cont(request->answer, request->permissions);
  } else {
    request->answer->cancel(request->answer);
  }
  request->answer->base.release(&request->answer->base);
  request->frame->base.release(&request->frame->base);
  free(request);
}

static NSString* frame_identifier(cef_frame_t* frame) {
  cef_string_userfree_t identifier = frame->get_identifier(frame);
  NSString* text = nsstring_from_cef(identifier);
  if (identifier) p_cef_string_userfree_utf16_free(identifier);
  return text;
}

// Ends the requests of a frame that loads something else and of frames that are gone. Without a frame, all of them.
static void tab_end_media(VisorCefTab* tab, cef_frame_t* loading) {
  BOOL all = !loading || loading->is_main(loading);
  NSString* identifier = all ? nil : frame_identifier(loading);
  VisorMediaRequest* request = tab->media;
  while (request) {
    VisorMediaRequest* next = request->next;
    uint32_t id = request->id;
    cef_frame_t* frame = request->frame;
    if (all || !frame->is_valid(frame) || [frame_identifier(frame) isEqualToString:identifier]) {
      tab_answer_media(tab, id, NO);
      if (!tab->closed && tab->callbacks.on_media_over) tab->callbacks.on_media_over(tab->user_data, id);
    }
    request = next;
  }
}

typedef struct {
  cef_display_handler_t handler;
  _Atomic int ref_count;
  VisorCefTab* tab;
} VisorDisplayHandler;

typedef struct {
  cef_load_handler_t handler;
  _Atomic int ref_count;
  VisorCefTab* tab;
} VisorLoadHandler;

typedef struct {
  cef_life_span_handler_t handler;
  _Atomic int ref_count;
  VisorCefTab* tab;
} VisorLifeSpanHandler;

typedef struct {
  cef_context_menu_handler_t handler;
  _Atomic int ref_count;
  VisorCefTab* tab;
} VisorMenuHandler;

typedef struct {
  cef_request_handler_t handler;
  _Atomic int ref_count;
  VisorCefTab* tab;
} VisorRequestHandler;

typedef struct {
  cef_download_handler_t handler;
  _Atomic int ref_count;
  VisorCefTab* tab;
} VisorDownloadHandler;

typedef struct {
  cef_permission_handler_t handler;
  _Atomic int ref_count;
  VisorCefTab* tab;
} VisorPermissionHandler;

typedef struct {
  cef_jsdialog_handler_t handler;
  _Atomic int ref_count;
  VisorCefTab* tab;
} VisorDialogHandler;

typedef struct {
  cef_download_image_callback_t handler;
  _Atomic int ref_count;
  VisorCefTab* tab;
} VisorIconDownload;

typedef struct {
  cef_client_t client;
  _Atomic int ref_count;
  VisorCefTab* tab;
  VisorDisplayHandler* display;
  VisorLoadHandler* load;
  VisorLifeSpanHandler* life;
  VisorMenuHandler* menu;
  VisorRequestHandler* request;
  VisorDownloadHandler* download;
  VisorPermissionHandler* permission;
  VisorDialogHandler* dialog;
} VisorClient;

#define DEFINE_REFCOUNT(Type, field)                                                    \
  static void CEF_CALLBACK Type##_add_ref(cef_base_ref_counted_t* base) {               \
    Type* self = (Type*)base;                                                           \
    atomic_fetch_add_explicit(&self->ref_count, 1, memory_order_relaxed);               \
  }                                                                                     \
  static int CEF_CALLBACK Type##_release(cef_base_ref_counted_t* base) {                \
    Type* self = (Type*)base;                                                           \
    if (atomic_fetch_sub_explicit(&self->ref_count, 1, memory_order_acq_rel) == 1) {    \
      tab_release(self->tab);                                                           \
      free(self);                                                                       \
      return 1;                                                                         \
    }                                                                                   \
    return 0;                                                                           \
  }                                                                                     \
  static int CEF_CALLBACK Type##_has_one_ref(cef_base_ref_counted_t* base) {            \
    Type* self = (Type*)base;                                                           \
    return atomic_load_explicit(&self->ref_count, memory_order_acquire) == 1;           \
  }                                                                                     \
  static int CEF_CALLBACK Type##_has_at_least_one_ref(cef_base_ref_counted_t* base) {   \
    Type* self = (Type*)base;                                                           \
    return atomic_load_explicit(&self->ref_count, memory_order_acquire) >= 1;           \
  }

DEFINE_REFCOUNT(VisorDisplayHandler, handler)
DEFINE_REFCOUNT(VisorLoadHandler, handler)
DEFINE_REFCOUNT(VisorLifeSpanHandler, handler)
DEFINE_REFCOUNT(VisorMenuHandler, handler)
DEFINE_REFCOUNT(VisorRequestHandler, handler)
DEFINE_REFCOUNT(VisorDownloadHandler, handler)
DEFINE_REFCOUNT(VisorPermissionHandler, handler)
DEFINE_REFCOUNT(VisorDialogHandler, handler)
DEFINE_REFCOUNT(VisorIconDownload, handler)

static void CEF_CALLBACK VisorClient_add_ref(cef_base_ref_counted_t* base) {
  VisorClient* self = (VisorClient*)base;
  atomic_fetch_add_explicit(&self->ref_count, 1, memory_order_relaxed);
}
static int CEF_CALLBACK VisorClient_release(cef_base_ref_counted_t* base) {
  VisorClient* self = (VisorClient*)base;
  if (atomic_fetch_sub_explicit(&self->ref_count, 1, memory_order_acq_rel) == 1) {
    self->display->handler.base.release(&self->display->handler.base);
    self->load->handler.base.release(&self->load->handler.base);
    self->life->handler.base.release(&self->life->handler.base);
    self->menu->handler.base.release(&self->menu->handler.base);
    self->request->handler.base.release(&self->request->handler.base);
    self->download->handler.base.release(&self->download->handler.base);
    self->permission->handler.base.release(&self->permission->handler.base);
    self->dialog->handler.base.release(&self->dialog->handler.base);
    tab_release(self->tab);
    free(self);
    return 1;
  }
  return 0;
}
static int CEF_CALLBACK VisorClient_has_one_ref(cef_base_ref_counted_t* base) {
  VisorClient* self = (VisorClient*)base;
  return atomic_load_explicit(&self->ref_count, memory_order_acquire) == 1;
}
static int CEF_CALLBACK VisorClient_has_at_least_one_ref(cef_base_ref_counted_t* base) {
  VisorClient* self = (VisorClient*)base;
  return atomic_load_explicit(&self->ref_count, memory_order_acquire) >= 1;
}

// Display handler callbacks
static void CEF_CALLBACK dh_on_address_change(
    cef_display_handler_t* base, cef_browser_t* browser, cef_frame_t* frame, const cef_string_t* url) {
  if (!frame || !frame->is_main(frame)) {
    if (frame) frame->base.release(&frame->base);
    if (browser) browser->base.release(&browser->base);
    return;
  }
  NSString* str = nsstring_from_cef(url);
  VisorCefTab* tab = ((VisorDisplayHandler*)base)->tab;
  tab_retain(tab);
  frame->base.release(&frame->base);
  browser->base.release(&browser->base);
  on_main(^{
    if (!tab->closed && tab->callbacks.on_address_change) {
      tab->callbacks.on_address_change(tab->user_data, str.UTF8String);
    }
    tab_release(tab);
  });
}

static int CEF_CALLBACK dh_on_auto_resize(
    cef_display_handler_t* base, cef_browser_t* browser, const cef_size_t* new_size) {
  VisorCefTab* tab = ((VisorDisplayHandler*)base)->tab;
  int width = new_size->width;
  int height = new_size->height;
  if (browser) browser->base.release(&browser->base);
  if (tab->closed || !tab->callbacks.on_auto_resize) return 0;
  tab_retain(tab);
  on_main(^{
    if (!tab->closed) tab->callbacks.on_auto_resize(tab->user_data, width, height);
    tab_release(tab);
  });
  return 1;
}

static void CEF_CALLBACK dh_on_title_change(
    cef_display_handler_t* base, cef_browser_t* browser, const cef_string_t* title) {
  NSString* str = nsstring_from_cef(title);
  VisorCefTab* tab = ((VisorDisplayHandler*)base)->tab;
  tab_retain(tab);
  if (browser) browser->base.release(&browser->base);
  on_main(^{
    if (!tab->closed && tab->callbacks.on_title_change) {
      tab->callbacks.on_title_change(tab->user_data, str.UTF8String);
    }
    tab_release(tab);
  });
}

static void CEF_CALLBACK dh_on_favicon_urlchange(
    cef_display_handler_t* base, cef_browser_t* browser, cef_string_list_t icon_urls) {
  NSString* icon = @"";
  if (icon_urls && p_cef_string_list_size && p_cef_string_list_value) {
    size_t count = p_cef_string_list_size(icon_urls);
    if (count > 0) {
      cef_string_t val = {0};
      if (p_cef_string_list_value(icon_urls, 0, &val)) {
        icon = nsstring_from_cef(&val);
        p_cef_string_utf16_clear(&val);
      }
    }
  }
  VisorCefTab* tab = ((VisorDisplayHandler*)base)->tab;
  tab_retain(tab);
  if (browser) browser->base.release(&browser->base);
  on_main(^{
    if (!tab->closed && tab->callbacks.on_favicon_url_change && icon.length > 0) {
      tab->callbacks.on_favicon_url_change(tab->user_data, icon.UTF8String);
    }
    tab_release(tab);
  });
}

static void CEF_CALLBACK icon_on_download_finished(
    cef_download_image_callback_t* base, const cef_string_t* image_url, int http_status_code, cef_image_t* image) {
  (void)http_status_code;
  if (!image) return;
  VisorCefTab* tab = ((VisorIconDownload*)base)->tab;
  int width = 0;
  int height = 0;
  cef_binary_value_t* png = image->get_as_png(image, 2, 1, &width, &height);
  image->base.release(&image->base);
  if (!png) return;
  NSMutableData* data = [NSMutableData dataWithLength:png->get_size(png)];
  png->get_data(png, data.mutableBytes, data.length, 0);
  png->base.release(&png->base);
  NSString* url = nsstring_from_cef(image_url);
  tab_retain(tab);
  on_main(^{
    if (!tab->closed && tab->callbacks.on_favicon) {
      tab->callbacks.on_favicon(tab->user_data, url.UTF8String, data.bytes, data.length);
    }
    tab_release(tab);
  });
}

static void CEF_CALLBACK dh_on_loading_progress_change(
    cef_display_handler_t* base, cef_browser_t* browser, double progress) {
  VisorCefTab* tab = ((VisorDisplayHandler*)base)->tab;
  tab_retain(tab);
  if (browser) browser->base.release(&browser->base);
  on_main(^{
    if (!tab->closed && tab->callbacks.on_loading_progress_change) {
      tab->callbacks.on_loading_progress_change(tab->user_data, progress);
    }
    tab_release(tab);
  });
}

static void CEF_CALLBACK dh_on_media_access_change(
    cef_display_handler_t* base, cef_browser_t* browser, int has_video, int has_audio) {
  VisorCefTab* tab = ((VisorDisplayHandler*)base)->tab;
  tab_retain(tab);
  if (browser) browser->base.release(&browser->base);
  on_main(^{
    if (!tab->closed && tab->callbacks.on_media_use) {
      tab->callbacks.on_media_use(tab->user_data, has_audio != 0, has_video != 0);
    }
    tab_release(tab);
  });
}

// Load handler callbacks
// Unlike an address change, this doesn't come when a page only changes its own address.
static void CEF_CALLBACK lh_on_load_start(
    cef_load_handler_t* base, cef_browser_t* browser, cef_frame_t* frame, cef_transition_type_t transition) {
  (void)transition;
  VisorCefTab* tab = ((VisorLoadHandler*)base)->tab;
  if (browser) browser->base.release(&browser->base);
  if (!frame) return;
  tab_retain(tab);
  on_main(^{
    tab_end_media(tab, frame);
    if (!tab->closed && tab->callbacks.on_page_started && frame->is_main(frame)) {
      tab->callbacks.on_page_started(tab->user_data);
    }
    frame->base.release(&frame->base);
    tab_release(tab);
  });
}

static void CEF_CALLBACK lh_on_loading_state_change(
    cef_load_handler_t* base, cef_browser_t* browser, int isLoading, int canGoBack, int canGoForward) {
  VisorCefTab* tab = ((VisorLoadHandler*)base)->tab;
  tab_retain(tab);
  if (browser) browser->base.release(&browser->base);
  on_main(^{
    if (!tab->closed && tab->callbacks.on_loading_state_change) {
      tab->callbacks.on_loading_state_change(
          tab->user_data, isLoading != 0, canGoBack != 0, canGoForward != 0);
    }
    tab_release(tab);
  });
}

static void CEF_CALLBACK lh_on_load_error(
    cef_load_handler_t* base,
    cef_browser_t* browser,
    cef_frame_t* frame,
    cef_errorcode_t errorCode,
    const cef_string_t* errorText,
    const cef_string_t* failedUrl) {
  if (errorCode == ERR_ABORTED || !frame || !frame->is_main(frame)) {
    if (frame) frame->base.release(&frame->base);
    if (browser) browser->base.release(&browser->base);
    return;
  }
  NSString* err = nsstring_from_cef(errorText);
  NSString* url = nsstring_from_cef(failedUrl);
  VisorCefTab* tab = ((VisorLoadHandler*)base)->tab;
  tab_retain(tab);
  frame->base.release(&frame->base);
  browser->base.release(&browser->base);
  on_main(^{
    if (!tab->closed && tab->callbacks.on_load_error) {
      tab->callbacks.on_load_error(tab->user_data, (int)errorCode, err.UTF8String, url.UTF8String);
    }
    tab_release(tab);
  });
}

// Life span handler callbacks
static int CEF_CALLBACK lsh_on_before_popup(
    cef_life_span_handler_t* base,
    cef_browser_t* browser,
    cef_frame_t* frame,
    int popup_id,
    const cef_string_t* target_url,
    const cef_string_t* target_frame_name,
    cef_window_open_disposition_t target_disposition,
    int user_gesture,
    const cef_popup_features_t* popupFeatures,
    cef_window_info_t* windowInfo,
    cef_client_t** client,
    cef_browser_settings_t* settings,
    cef_dictionary_value_t** extra_info,
    int* no_javascript_access) {
  (void)popup_id;
  (void)target_frame_name;
  (void)target_disposition;
  (void)popupFeatures;
  (void)windowInfo;
  (void)client;
  (void)settings;
  (void)extra_info;
  (void)no_javascript_access;

  NSString* url = nsstring_from_cef(target_url);
  VisorCefTab* tab = ((VisorLifeSpanHandler*)base)->tab;
  tab_retain(tab);
  if (frame) frame->base.release(&frame->base);
  if (browser) browser->base.release(&browser->base);
  if (user_gesture && url.length > 0) {
    on_main(^{
      if (!tab->closed && tab->callbacks.on_before_popup) {
        tab->callbacks.on_before_popup(tab->user_data, url.UTF8String);
      }
      tab_release(tab);
    });
  } else {
    tab_release(tab);
  }
  return 1;
}

static void attach_browser_view(cef_browser_t* browser, NSView* parent) {
  if (!browser || !parent) return;
  cef_browser_host_t* host = browser->get_host(browser);
  if (!host) return;
  NSView* view = (__bridge NSView*)host->get_window_handle(host);
  host->base.release(&host->base);
  if (!view) return;
  if (view.superview != parent) {
    [view removeFromSuperview];
    view.frame = parent.bounds;
    view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    [parent addSubview:view];
  } else {
    view.frame = parent.bounds;
  }
}

static void CEF_CALLBACK lsh_on_after_created(
    cef_life_span_handler_t* base, cef_browser_t* browser) {
  VisorCefTab* tab = ((VisorLifeSpanHandler*)base)->tab;
  tab_retain(tab);
  // Keep our own reference to browser until on_before_close.
  browser->base.add_ref(&browser->base);
  on_main(^{
    if (tab->closed) {
      cef_browser_host_t* host = browser->get_host(browser);
      if (host) {
        host->close_browser(host, 1);
        host->base.release(&host->base);
      }
      browser->base.release(&browser->base);
      tab_release(tab);
      return;
    }
    tab->browser = browser;
    attach_browser_view(browser, tab->parent_view);
    if (tab->pending_url.length > 0) {
      cef_frame_t* mainFrame = browser->get_main_frame(browser);
      if (mainFrame) {
        cef_string_t s = make_cef_string(tab->pending_url.UTF8String);
        mainFrame->load_url(mainFrame, &s);
        p_cef_string_utf16_clear(&s);
        mainFrame->base.release(&mainFrame->base);
      }
      tab->pending_url = nil;
    }
    if (tab->callbacks.on_created) {
      tab->callbacks.on_created(tab->user_data, browser);
    }
    tab_release(tab);
  });
  browser->base.release(&browser->base);
}

static int CEF_CALLBACK lsh_do_close(cef_life_span_handler_t* base, cef_browser_t* browser) {
  VisorCefTab* tab = ((VisorLifeSpanHandler*)base)->tab;
  if (browser) browser->base.release(&browser->base);
  if (tab->closed || !tab->callbacks.on_close_asked) return 0;
  tab_retain(tab);
  on_main(^{
    if (!tab->closed) tab->callbacks.on_close_asked(tab->user_data);
    tab_release(tab);
  });
  return 1;
}

static void CEF_CALLBACK lsh_on_before_close(
    cef_life_span_handler_t* base, cef_browser_t* browser) {
  VisorCefTab* tab = ((VisorLifeSpanHandler*)base)->tab;
  tab_retain(tab);
  if (browser) browser->base.release(&browser->base);
  on_main(^{
    tab_cancel_downloads(tab);
    tab_end_media(tab, NULL);
    if (tab->browser) {
      tab->browser->base.release(&tab->browser->base);
      tab->browser = NULL;
    }
    if (!tab->closed && tab->callbacks.on_before_close) {
      tab->callbacks.on_before_close(tab->user_data);
    }
    tab_release(tab);
    if (--gBrowsers == 0) set_fallback_pump(NO);
  });
}

// Context menu handler callbacks
static const int kInspectCommand = MENU_ID_USER_FIRST;

static void CEF_CALLBACK mh_on_before_context_menu(
    cef_context_menu_handler_t* base,
    cef_browser_t* browser,
    cef_frame_t* frame,
    cef_context_menu_params_t* params,
    cef_menu_model_t* model) {
  if (((VisorMenuHandler*)base)->tab->callbacks.on_inspect) {
    if (model->get_count(model) > 0) model->add_separator(model);
    cef_string_t label = make_cef_string("Inspect");
    model->add_item(model, kInspectCommand, &label);
    p_cef_string_utf16_clear(&label);
  }
  model->base.release(&model->base);
  params->base.release(&params->base);
  if (frame) frame->base.release(&frame->base);
  if (browser) browser->base.release(&browser->base);
}

static int CEF_CALLBACK mh_on_context_menu_command(
    cef_context_menu_handler_t* base,
    cef_browser_t* browser,
    cef_frame_t* frame,
    cef_context_menu_params_t* params,
    int command_id,
    cef_event_flags_t event_flags) {
  (void)event_flags;
  int x = params->get_xcoord(params);
  int y = params->get_ycoord(params);
  params->base.release(&params->base);
  if (frame) frame->base.release(&frame->base);
  if (browser) browser->base.release(&browser->base);
  if (command_id != kInspectCommand) return 0;
  VisorCefTab* tab = ((VisorMenuHandler*)base)->tab;
  tab_retain(tab);
  on_main(^{
    if (!tab->closed && tab->callbacks.on_inspect) tab->callbacks.on_inspect(tab->user_data, x, y);
    tab_release(tab);
  });
  return 1;
}

// Request handler callbacks
static void CEF_CALLBACK rh_on_render_process_terminated(
    cef_request_handler_t* base,
    cef_browser_t* browser,
    cef_termination_status_t status,
    int error_code,
    const cef_string_t* error_string) {
  (void)error_code;
  (void)error_string;
  VisorCefTab* tab = ((VisorRequestHandler*)base)->tab;
  tab_retain(tab);
  if (browser) browser->base.release(&browser->base);
  on_main(^{
    tab_forget_hang(tab);
    tab_end_media(tab, NULL);
    if (!tab->closed && tab->callbacks.on_page_ended) tab->callbacks.on_page_ended(tab->user_data, (int)status);
    tab_release(tab);
  });
}

static int CEF_CALLBACK rh_on_render_process_unresponsive(
    cef_request_handler_t* base, cef_browser_t* browser, cef_unresponsive_process_callback_t* callback) {
  VisorCefTab* tab = ((VisorRequestHandler*)base)->tab;
  if (browser) browser->base.release(&browser->base);
  if (!tab->callbacks.on_page_hung) {
    callback->base.release(&callback->base);
    return 0;
  }
  tab_retain(tab);
  on_main(^{
    tab_forget_hang(tab);
    if (tab->closed) {
      callback->base.release(&callback->base);
    } else {
      tab->hang = callback;
      tab->callbacks.on_page_hung(tab->user_data);
    }
    tab_release(tab);
  });
  return 1;
}

static void CEF_CALLBACK rh_on_render_process_responsive(cef_request_handler_t* base, cef_browser_t* browser) {
  VisorCefTab* tab = ((VisorRequestHandler*)base)->tab;
  tab_retain(tab);
  if (browser) browser->base.release(&browser->base);
  on_main(^{
    tab_forget_hang(tab);
    if (!tab->closed && tab->callbacks.on_page_recovered) tab->callbacks.on_page_recovered(tab->user_data);
    tab_release(tab);
  });
}

// Download handler callbacks
// CEF takes a missing callback for a no and drops the download without a word.
static int CEF_CALLBACK dlh_can_download(
    cef_download_handler_t* base, cef_browser_t* browser, const cef_string_t* url, const cef_string_t* method) {
  (void)url;
  (void)method;
  if (browser) browser->base.release(&browser->base);
  return ((VisorDownloadHandler*)base)->tab->callbacks.on_download != NULL;
}

static int CEF_CALLBACK dlh_on_before_download(
    cef_download_handler_t* base,
    cef_browser_t* browser,
    cef_download_item_t* item,
    const cef_string_t* suggested_name,
    cef_before_download_callback_t* callback) {
  NSString* name = nsstring_from_cef(suggested_name);
  uint32_t id = item->get_id(item);
  VisorCefTab* tab = ((VisorDownloadHandler*)base)->tab;
  item->base.release(&item->base);
  if (browser) browser->base.release(&browser->base);
  tab_retain(tab);
  on_main(^{
    if (tab->closed || !tab->callbacks.on_download) {
      callback->base.release(&callback->base);
    } else {
      VisorDownload* download = (VisorDownload*)calloc(1, sizeof(VisorDownload));
      download->id = id;
      download->undecided = callback;
      download->next = tab->downloads;
      tab->downloads = download;
      tab->callbacks.on_download(tab->user_data, id, name.UTF8String);
    }
    tab_release(tab);
  });
  return 1;
}

static void CEF_CALLBACK dlh_on_download_updated(
    cef_download_handler_t* base,
    cef_browser_t* browser,
    cef_download_item_t* item,
    cef_download_item_callback_t* callback) {
  uint32_t id = item->get_id(item);
  int64_t received = item->get_received_bytes(item);
  int64_t total = item->get_total_bytes(item);
  int reason = (int)item->get_interrupt_reason(item);
  visor_cef_download_state_t state = item->is_complete(item)      ? VISOR_CEF_DOWNLOAD_COMPLETE
                                     : item->is_canceled(item)    ? VISOR_CEF_DOWNLOAD_CANCELED
                                     : item->is_interrupted(item) ? VISOR_CEF_DOWNLOAD_INTERRUPTED
                                                                  : VISOR_CEF_DOWNLOAD_RUNNING;
  VisorCefTab* tab = ((VisorDownloadHandler*)base)->tab;
  item->base.release(&item->base);
  if (browser) browser->base.release(&browser->base);
  tab_retain(tab);
  on_main(^{
    VisorDownload* download = tab_find_download(tab, id);
    if (download && !download->control) {
      download->control = callback;
    } else {
      callback->base.release(&callback->base);
    }
    if (download && !tab->closed) {
      if (state != VISOR_CEF_DOWNLOAD_RUNNING) {
        // Chromium keeps the part of an interrupted download it has until that is canceled.
        tab_end_download(tab, id, state == VISOR_CEF_DOWNLOAD_INTERRUPTED);
      } else if (download->held && !download->paused) {
        download->paused = YES;
        download->control->pause(download->control);
      }
      if (tab->callbacks.on_download_changed) {
        tab->callbacks.on_download_changed(tab->user_data, id, state, received, total, reason);
      }
    }
    tab_release(tab);
  });
}

// Permission handler callbacks
static int CEF_CALLBACK ph_on_request_media_access_permission(
    cef_permission_handler_t* base,
    cef_browser_t* browser,
    cef_frame_t* frame,
    const cef_string_t* requesting_origin,
    uint32_t requested_permissions,
    cef_media_access_callback_t* callback) {
  VisorCefTab* tab = ((VisorPermissionHandler*)base)->tab;
  cef_frame_t* main = browser ? browser->get_main_frame(browser) : NULL;
  if (browser) browser->base.release(&browser->base);
  if (!frame || !main || !tab->callbacks.on_media_asked) {
    if (main) main->base.release(&main->base);
    if (frame) frame->base.release(&frame->base);
    callback->base.release(&callback->base);
    return 0;
  }
  NSString* origin = nsstring_from_cef(requesting_origin);
  cef_string_userfree_t url = main->get_url(main);
  NSString* page = nsstring_from_cef(url);
  if (url) p_cef_string_userfree_utf16_free(url);
  main->base.release(&main->base);
  tab_retain(tab);
  on_main(^{
    VisorMediaRequest* request = (VisorMediaRequest*)calloc(1, sizeof(VisorMediaRequest));
    request->id = ++tab->last_media;
    request->permissions = requested_permissions;
    request->frame = frame;
    request->answer = callback;
    request->next = tab->media;
    tab->media = request;
    if (tab->closed) {
      tab_answer_media(tab, request->id, NO);
    } else {
      tab->callbacks.on_media_asked(
          tab->user_data, request->id, origin.UTF8String, page.UTF8String, requested_permissions);
    }
    tab_release(tab);
  });
  return 1;
}

// Dialog handler callbacks
static int tab_hold_dialog(VisorCefTab* tab, cef_browser_t* browser, cef_jsdialog_callback_t* callback) {
  if (browser) browser->base.release(&browser->base);
  if (!tab->holds_dialogs || tab->closed) {
    callback->base.release(&callback->base);
    return 0;
  }
  tab_forget_dialog(tab);
  tab->dialog = callback;
  return 1;
}

static int CEF_CALLBACK jdh_on_jsdialog(
    cef_jsdialog_handler_t* base,
    cef_browser_t* browser,
    const cef_string_t* origin_url,
    cef_jsdialog_type_t dialog_type,
    const cef_string_t* message_text,
    const cef_string_t* default_prompt_text,
    cef_jsdialog_callback_t* callback,
    int* suppress_message) {
  (void)origin_url;
  (void)dialog_type;
  (void)message_text;
  (void)default_prompt_text;
  *suppress_message = 0;
  return tab_hold_dialog(((VisorDialogHandler*)base)->tab, browser, callback);
}

static int CEF_CALLBACK jdh_on_before_unload_dialog(
    cef_jsdialog_handler_t* base,
    cef_browser_t* browser,
    const cef_string_t* message_text,
    int is_reload,
    cef_jsdialog_callback_t* callback) {
  (void)message_text;
  (void)is_reload;
  return tab_hold_dialog(((VisorDialogHandler*)base)->tab, browser, callback);
}

static void CEF_CALLBACK jdh_on_reset_dialog_state(cef_jsdialog_handler_t* base, cef_browser_t* browser) {
  tab_forget_dialog(((VisorDialogHandler*)base)->tab);
  if (browser) browser->base.release(&browser->base);
}

// Client getters
static cef_display_handler_t* CEF_CALLBACK client_get_display(cef_client_t* base) {
  VisorClient* self = (VisorClient*)base;
  self->display->handler.base.add_ref(&self->display->handler.base);
  return &self->display->handler;
}
static cef_load_handler_t* CEF_CALLBACK client_get_load(cef_client_t* base) {
  VisorClient* self = (VisorClient*)base;
  self->load->handler.base.add_ref(&self->load->handler.base);
  return &self->load->handler;
}
static cef_life_span_handler_t* CEF_CALLBACK client_get_life_span(cef_client_t* base) {
  VisorClient* self = (VisorClient*)base;
  self->life->handler.base.add_ref(&self->life->handler.base);
  return &self->life->handler;
}
static cef_context_menu_handler_t* CEF_CALLBACK client_get_menu(cef_client_t* base) {
  VisorClient* self = (VisorClient*)base;
  self->menu->handler.base.add_ref(&self->menu->handler.base);
  return &self->menu->handler;
}
static cef_request_handler_t* CEF_CALLBACK client_get_request(cef_client_t* base) {
  VisorClient* self = (VisorClient*)base;
  self->request->handler.base.add_ref(&self->request->handler.base);
  return &self->request->handler;
}
static cef_download_handler_t* CEF_CALLBACK client_get_download(cef_client_t* base) {
  VisorClient* self = (VisorClient*)base;
  self->download->handler.base.add_ref(&self->download->handler.base);
  return &self->download->handler;
}

static cef_permission_handler_t* CEF_CALLBACK client_get_permission(cef_client_t* base) {
  VisorClient* self = (VisorClient*)base;
  self->permission->handler.base.add_ref(&self->permission->handler.base);
  return &self->permission->handler;
}

static cef_jsdialog_handler_t* CEF_CALLBACK client_get_dialog(cef_client_t* base) {
  VisorClient* self = (VisorClient*)base;
  self->dialog->handler.base.add_ref(&self->dialog->handler.base);
  return &self->dialog->handler;
}

// Answers questions pages would otherwise wait on forever, since nothing here shows Chromium's own. Private contexts
// take their defaults from this one.
static void answer_page_questions(void) {
  cef_request_context_t* ctx = p_cef_request_context_get_global_context();
  if (!ctx) return;
  ctx->set_content_setting(ctx, NULL, NULL, CEF_CONTENT_SETTING_TYPE_NOTIFICATIONS,
                           CEF_CONTENT_SETTING_VALUE_BLOCK);
  // Chromium holds back every download after one that no click led to. on_download decides about each instead.
  ctx->set_content_setting(ctx, NULL, NULL, CEF_CONTENT_SETTING_TYPE_AUTOMATIC_DOWNLOADS,
                           CEF_CONTENT_SETTING_VALUE_ALLOW);
  ctx->base.base.release(&ctx->base.base);
}

// Chromium switches off extensions that don't come from the Chrome Web Store unless its developer mode is on.
static void allow_unpacked_extensions(void) {
  cef_request_context_t* ctx = p_cef_request_context_get_global_context();
  if (!ctx) return;
  cef_value_t* on = p_cef_value_create();
  on->set_bool(on, 1);
  cef_string_t name = make_cef_string("extensions.ui.developer_mode");
  cef_string_t problem = {0};
  if (!ctx->base.set_preference(&ctx->base, &name, on, &problem)) {
    fprintf(stderr, "VisorCEF can't keep extensions on: %s\n", nsstring_from_cef(&problem).UTF8String);
  }
  p_cef_string_utf16_clear(&name);
  p_cef_string_utf16_clear(&problem);
  ctx->base.base.release(&ctx->base.base);
}

// Public C ABI
int visor_cef_init(
    const char* framework_dir,
    const char* main_bundle_dir,
    const char* cache_dir,
    const char* keychain_service_name,
    const char* keychain_account_name,
    bool extension_pipe,
    bool fake_media) {
  if (gInitialized) return 1;
  if (!framework_dir || !main_bundle_dir || !cache_dir) return 0;

  gExtensionPipe = extension_pipe;
  gFakeMedia = fake_media;

  NSString* binPath = [[NSString stringWithUTF8String:framework_dir]
      stringByAppendingPathComponent:@"Chromium Embedded Framework"];
  void* handle = dlopen(binPath.UTF8String, RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST);
  if (!handle) {
    fprintf(stderr, "VisorCEF dlopen failed: %s\n", dlerror());
    return 0;
  }

  p_cef_api_hash = (cef_api_hash_fn)dlsym(handle, "cef_api_hash");
  p_cef_initialize = (cef_initialize_fn)dlsym(handle, "cef_initialize");
  p_cef_do_message_loop_work = (cef_do_message_loop_work_fn)dlsym(handle, "cef_do_message_loop_work");
  p_cef_shutdown = (cef_shutdown_fn)dlsym(handle, "cef_shutdown");
  p_cef_browser_host_create_browser =
      (cef_browser_host_create_browser_fn)dlsym(handle, "cef_browser_host_create_browser");
  p_cef_request_context_create_context =
      (cef_request_context_create_context_fn)dlsym(handle, "cef_request_context_create_context");
  p_cef_request_context_get_global_context =
      (cef_request_context_get_global_context_fn)dlsym(handle, "cef_request_context_get_global_context");
  p_cef_value_create = (cef_value_create_fn)dlsym(handle, "cef_value_create");
  p_cef_string_utf8_to_utf16 =
      (cef_string_utf8_to_utf16_fn)dlsym(handle, "cef_string_utf8_to_utf16");
  p_cef_string_utf16_to_utf8 =
      (cef_string_utf16_to_utf8_fn)dlsym(handle, "cef_string_utf16_to_utf8");
  p_cef_string_utf16_clear = (cef_string_utf16_clear_fn)dlsym(handle, "cef_string_utf16_clear");
  p_cef_string_utf8_clear = (cef_string_utf8_clear_fn)dlsym(handle, "cef_string_utf8_clear");
  p_cef_string_userfree_utf16_free =
      (cef_string_userfree_utf16_free_fn)dlsym(handle, "cef_string_userfree_utf16_free");
  p_cef_string_list_size = (cef_string_list_size_fn)dlsym(handle, "cef_string_list_size");
  p_cef_string_list_value = (cef_string_list_value_fn)dlsym(handle, "cef_string_list_value");

  if (!p_cef_api_hash || !p_cef_initialize || !p_cef_browser_host_create_browser) return 0;

  p_cef_api_hash(CEF_API_VERSION, 0);

  init_static_base(&gBrowserProcessHandler.base, sizeof(gBrowserProcessHandler));
  gBrowserProcessHandler.on_schedule_message_pump_work = on_schedule_work;

  init_static_base(&gApp.base, sizeof(gApp));
  gApp.on_before_command_line_processing = on_before_cmd_line;
  gApp.get_browser_process_handler = get_bph;

  char* fake_argv[] = {(char*)"VisorMac", NULL};
  cef_main_args_t main_args = {1, fake_argv};

  cef_settings_t settings = {0};
  settings.size = sizeof(cef_settings_t);
  settings.external_message_pump = 1;
  settings.remote_debugging_port = 0;
  settings.log_severity = LOGSEVERITY_WARNING;
  settings.framework_dir_path = make_cef_string(framework_dir);
  settings.main_bundle_path = make_cef_string(main_bundle_dir);
  settings.cache_path = make_cef_string(cache_dir);
  settings.root_cache_path = make_cef_string(cache_dir);
#if CEF_API_ADDED(15600)
  settings.keychain_service_name = make_cef_string(keychain_service_name);
  settings.keychain_account_name = make_cef_string(keychain_account_name);
#else
  (void)keychain_service_name;
  (void)keychain_account_name;
#endif

  gInsideCef++;
  int ok = p_cef_initialize(&main_args, &settings, &gApp, NULL);
  gInsideCef--;
  p_cef_string_utf16_clear(&settings.framework_dir_path);
  p_cef_string_utf16_clear(&settings.main_bundle_path);
  p_cef_string_utf16_clear(&settings.cache_path);
  p_cef_string_utf16_clear(&settings.root_cache_path);
#if CEF_API_ADDED(15600)
  p_cef_string_utf16_clear(&settings.keychain_service_name);
  p_cef_string_utf16_clear(&settings.keychain_account_name);
#endif

  if (!ok) return 0;

  gInitialized = YES;
  answer_page_questions();
  allow_unpacked_extensions();
  set_fallback_pump(YES);
  return 1;
}

typedef BOOL (*can_navigate_fn)(id, SEL, int, NSWindow*);
static can_navigate_fn gCanNavigate = NULL;
static visor_cef_swipe_spent_fn gOnSwipeSpent = NULL;

// Chromium's own history swipe asks this only after the renderer left the scroll unhandled and overscroll-behavior
// allows a swipe. CEF has no callback for it. Direction 1 is forward.
static BOOL can_navigate_in_direction(id self, SEL _cmd, int direction, NSWindow* window) {
  BOOL can = gCanNavigate(self, _cmd, direction, window);
  if (!can && gOnSwipeSpent) gOnSwipeSpent(direction != 1);
  return can;
}

int visor_cef_watch_swipes(visor_cef_swipe_spent_fn on_spent) {
  gOnSwipeSpent = on_spent;
  if (gCanNavigate) return 1;
  Method method = class_getInstanceMethod(
      NSClassFromString(@"ChromeRenderWidgetHostViewMacDelegate"),
      NSSelectorFromString(@"canNavigateInDirection:onWindow:"));
  if (!method) return 0;
  gCanNavigate = (can_navigate_fn)method_getImplementation(method);
  method_setImplementation(method, (IMP)can_navigate_in_direction);
  return 1;
}

void visor_cef_shutdown(void) {
  if (!gInitialized) return;
  gInitialized = NO;
  set_fallback_pump(NO);
  if (p_cef_shutdown) p_cef_shutdown();
}

void* visor_cef_create_private_context(void) {
  if (!gInitialized || !p_cef_request_context_create_context) return NULL;
  cef_request_context_settings_t settings = {0};
  settings.size = sizeof(cef_request_context_settings_t);
  // Empty cache_path creates an isolated in-memory (off-the-record) context.
  return p_cef_request_context_create_context(&settings, NULL);
}

void visor_cef_release_context(void* context) {
  if (!context) return;
  cef_request_context_t* ctx = (cef_request_context_t*)context;
  ctx->base.base.release(&ctx->base.base);
}

void visor_cef_clear_storage(void* context) {
  if (!gInitialized) return;
  cef_request_context_t* ctx = (cef_request_context_t*)context;
  BOOL owns = NO;
  if (!ctx && p_cef_request_context_get_global_context) {
    ctx = p_cef_request_context_get_global_context();
    owns = YES;
  }
  if (!ctx) return;
  cef_cookie_manager_t* manager = ctx->get_cookie_manager(ctx, NULL);
  if (manager) {
    manager->delete_cookies(manager, NULL, NULL, NULL);
    manager->base.release(&manager->base);
  }
  if (owns) ctx->base.base.release(&ctx->base.base);
}

typedef struct {
  cef_completion_callback_t callback;
  _Atomic int ref_count;
  _Atomic bool done;
} VisorFlushCallback;

static void CEF_CALLBACK VisorFlushCallback_add_ref(cef_base_ref_counted_t* base) {
  VisorFlushCallback* self = (VisorFlushCallback*)base;
  atomic_fetch_add_explicit(&self->ref_count, 1, memory_order_relaxed);
}

static int CEF_CALLBACK VisorFlushCallback_release(cef_base_ref_counted_t* base) {
  VisorFlushCallback* self = (VisorFlushCallback*)base;
  if (atomic_fetch_sub_explicit(&self->ref_count, 1, memory_order_acq_rel) == 1) {
    free(self);
    return 1;
  }
  return 0;
}

static int CEF_CALLBACK VisorFlushCallback_has_one_ref(cef_base_ref_counted_t* base) {
  VisorFlushCallback* self = (VisorFlushCallback*)base;
  return atomic_load_explicit(&self->ref_count, memory_order_acquire) == 1;
}

static int CEF_CALLBACK VisorFlushCallback_has_at_least_one_ref(cef_base_ref_counted_t* base) {
  VisorFlushCallback* self = (VisorFlushCallback*)base;
  return atomic_load_explicit(&self->ref_count, memory_order_acquire) >= 1;
}

static void CEF_CALLBACK VisorFlushCallback_on_complete(cef_completion_callback_t* base) {
  VisorFlushCallback* self = (VisorFlushCallback*)base;
  atomic_store_explicit(&self->done, true, memory_order_release);
}

void visor_cef_flush_cookies(void) {
  if (!gInitialized || !p_cef_request_context_get_global_context) return;
  cef_request_context_t* ctx = p_cef_request_context_get_global_context();
  if (!ctx) return;
  cef_cookie_manager_t* manager = ctx->get_cookie_manager(ctx, NULL);
  if (!manager) {
    ctx->base.base.release(&ctx->base.base);
    return;
  }

  VisorFlushCallback* cb = (VisorFlushCallback*)calloc(1, sizeof(VisorFlushCallback));
  // One ref stays here for polling completion; the second transfers to CEF.
  atomic_init(&cb->ref_count, 2);
  atomic_init(&cb->done, false);
  cb->callback.base.size = sizeof(cef_completion_callback_t);
  cb->callback.base.add_ref = VisorFlushCallback_add_ref;
  cb->callback.base.release = VisorFlushCallback_release;
  cb->callback.base.has_one_ref = VisorFlushCallback_has_one_ref;
  cb->callback.base.has_at_least_one_ref = VisorFlushCallback_has_at_least_one_ref;
  cb->callback.on_complete = VisorFlushCallback_on_complete;

  gInsideCef++;
  int ok = manager->flush_store(manager, &cb->callback);
  gInsideCef--;
  manager->base.release(&manager->base);
  ctx->base.base.release(&ctx->base.base);

  if (ok) {
    CFAbsoluteTime deadline = CFAbsoluteTimeGetCurrent() + 0.5;
    while (!atomic_load_explicit(&cb->done, memory_order_acquire) &&
           CFAbsoluteTimeGetCurrent() < deadline) {
      if (p_cef_do_message_loop_work) {
        gInsideCef++;
        p_cef_do_message_loop_work();
        gInsideCef--;
      }
      [[NSRunLoop currentRunLoop]
          runMode:NSDefaultRunLoopMode
       beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.005]];
    }
  }

  VisorFlushCallback_release(&cb->callback.base);
}

void* visor_cef_create_browser(
    void* parent_nsview,
    const char* initial_url,
    void* context,
    const visor_cef_callbacks_t* callbacks,
    void* user_data) {
  if (!gInitialized || !parent_nsview) return NULL;

  VisorCefTab* tab = (VisorCefTab*)calloc(1, sizeof(VisorCefTab));
  atomic_init(&tab->ref_count, 1);
  if (callbacks) tab->callbacks = *callbacks;
  tab->user_data = user_data;
  tab->parent_view = (__bridge NSView*)parent_nsview;

  VisorDisplayHandler* dh = (VisorDisplayHandler*)calloc(1, sizeof(VisorDisplayHandler));
  atomic_init(&dh->ref_count, 1);
  dh->tab = tab;
  tab_retain(tab);
  dh->handler.base.size = sizeof(cef_display_handler_t);
  dh->handler.base.add_ref = VisorDisplayHandler_add_ref;
  dh->handler.base.release = VisorDisplayHandler_release;
  dh->handler.base.has_one_ref = VisorDisplayHandler_has_one_ref;
  dh->handler.base.has_at_least_one_ref = VisorDisplayHandler_has_at_least_one_ref;
  dh->handler.on_address_change = dh_on_address_change;
  dh->handler.on_title_change = dh_on_title_change;
  dh->handler.on_auto_resize = dh_on_auto_resize;
  dh->handler.on_favicon_urlchange = dh_on_favicon_urlchange;
  dh->handler.on_loading_progress_change = dh_on_loading_progress_change;
  dh->handler.on_media_access_change = dh_on_media_access_change;

  VisorLoadHandler* lh = (VisorLoadHandler*)calloc(1, sizeof(VisorLoadHandler));
  atomic_init(&lh->ref_count, 1);
  lh->tab = tab;
  tab_retain(tab);
  lh->handler.base.size = sizeof(cef_load_handler_t);
  lh->handler.base.add_ref = VisorLoadHandler_add_ref;
  lh->handler.base.release = VisorLoadHandler_release;
  lh->handler.base.has_one_ref = VisorLoadHandler_has_one_ref;
  lh->handler.base.has_at_least_one_ref = VisorLoadHandler_has_at_least_one_ref;
  lh->handler.on_loading_state_change = lh_on_loading_state_change;
  lh->handler.on_load_start = lh_on_load_start;
  lh->handler.on_load_error = lh_on_load_error;

  VisorLifeSpanHandler* lsh = (VisorLifeSpanHandler*)calloc(1, sizeof(VisorLifeSpanHandler));
  atomic_init(&lsh->ref_count, 1);
  lsh->tab = tab;
  tab_retain(tab);
  lsh->handler.base.size = sizeof(cef_life_span_handler_t);
  lsh->handler.base.add_ref = VisorLifeSpanHandler_add_ref;
  lsh->handler.base.release = VisorLifeSpanHandler_release;
  lsh->handler.base.has_one_ref = VisorLifeSpanHandler_has_one_ref;
  lsh->handler.base.has_at_least_one_ref = VisorLifeSpanHandler_has_at_least_one_ref;
  lsh->handler.on_before_popup = lsh_on_before_popup;
  lsh->handler.on_after_created = lsh_on_after_created;
  lsh->handler.on_before_close = lsh_on_before_close;
  lsh->handler.do_close = lsh_do_close;

  VisorMenuHandler* mh = (VisorMenuHandler*)calloc(1, sizeof(VisorMenuHandler));
  atomic_init(&mh->ref_count, 1);
  mh->tab = tab;
  tab_retain(tab);
  mh->handler.base.size = sizeof(cef_context_menu_handler_t);
  mh->handler.base.add_ref = VisorMenuHandler_add_ref;
  mh->handler.base.release = VisorMenuHandler_release;
  mh->handler.base.has_one_ref = VisorMenuHandler_has_one_ref;
  mh->handler.base.has_at_least_one_ref = VisorMenuHandler_has_at_least_one_ref;
  mh->handler.on_before_context_menu = mh_on_before_context_menu;
  mh->handler.on_context_menu_command = mh_on_context_menu_command;

  VisorRequestHandler* rh = (VisorRequestHandler*)calloc(1, sizeof(VisorRequestHandler));
  atomic_init(&rh->ref_count, 1);
  rh->tab = tab;
  tab_retain(tab);
  rh->handler.base.size = sizeof(cef_request_handler_t);
  rh->handler.base.add_ref = VisorRequestHandler_add_ref;
  rh->handler.base.release = VisorRequestHandler_release;
  rh->handler.base.has_one_ref = VisorRequestHandler_has_one_ref;
  rh->handler.base.has_at_least_one_ref = VisorRequestHandler_has_at_least_one_ref;
  rh->handler.on_render_process_terminated = rh_on_render_process_terminated;
  rh->handler.on_render_process_unresponsive = rh_on_render_process_unresponsive;
  rh->handler.on_render_process_responsive = rh_on_render_process_responsive;

  VisorDownloadHandler* dlh = (VisorDownloadHandler*)calloc(1, sizeof(VisorDownloadHandler));
  atomic_init(&dlh->ref_count, 1);
  dlh->tab = tab;
  tab_retain(tab);
  dlh->handler.base.size = sizeof(cef_download_handler_t);
  dlh->handler.base.add_ref = VisorDownloadHandler_add_ref;
  dlh->handler.base.release = VisorDownloadHandler_release;
  dlh->handler.base.has_one_ref = VisorDownloadHandler_has_one_ref;
  dlh->handler.base.has_at_least_one_ref = VisorDownloadHandler_has_at_least_one_ref;
  dlh->handler.can_download = dlh_can_download;
  dlh->handler.on_before_download = dlh_on_before_download;
  dlh->handler.on_download_updated = dlh_on_download_updated;

  VisorPermissionHandler* ph = (VisorPermissionHandler*)calloc(1, sizeof(VisorPermissionHandler));
  atomic_init(&ph->ref_count, 1);
  ph->tab = tab;
  tab_retain(tab);
  ph->handler.base.size = sizeof(cef_permission_handler_t);
  ph->handler.base.add_ref = VisorPermissionHandler_add_ref;
  ph->handler.base.release = VisorPermissionHandler_release;
  ph->handler.base.has_one_ref = VisorPermissionHandler_has_one_ref;
  ph->handler.base.has_at_least_one_ref = VisorPermissionHandler_has_at_least_one_ref;
  ph->handler.on_request_media_access_permission = ph_on_request_media_access_permission;

  VisorDialogHandler* jdh = (VisorDialogHandler*)calloc(1, sizeof(VisorDialogHandler));
  atomic_init(&jdh->ref_count, 1);
  jdh->tab = tab;
  tab_retain(tab);
  jdh->handler.base.size = sizeof(cef_jsdialog_handler_t);
  jdh->handler.base.add_ref = VisorDialogHandler_add_ref;
  jdh->handler.base.release = VisorDialogHandler_release;
  jdh->handler.base.has_one_ref = VisorDialogHandler_has_one_ref;
  jdh->handler.base.has_at_least_one_ref = VisorDialogHandler_has_at_least_one_ref;
  jdh->handler.on_jsdialog = jdh_on_jsdialog;
  jdh->handler.on_before_unload_dialog = jdh_on_before_unload_dialog;
  jdh->handler.on_reset_dialog_state = jdh_on_reset_dialog_state;

  VisorClient* client = (VisorClient*)calloc(1, sizeof(VisorClient));
  atomic_init(&client->ref_count, 1);
  client->tab = tab;
  tab_retain(tab);
  client->display = dh;
  client->load = lh;
  client->life = lsh;
  client->menu = mh;
  client->request = rh;
  client->download = dlh;
  client->permission = ph;
  client->dialog = jdh;
  client->client.base.size = sizeof(cef_client_t);
  client->client.base.add_ref = VisorClient_add_ref;
  client->client.base.release = VisorClient_release;
  client->client.base.has_one_ref = VisorClient_has_one_ref;
  client->client.base.has_at_least_one_ref = VisorClient_has_at_least_one_ref;
  client->client.get_display_handler = client_get_display;
  client->client.get_load_handler = client_get_load;
  client->client.get_life_span_handler = client_get_life_span;
  client->client.get_context_menu_handler = client_get_menu;
  client->client.get_request_handler = client_get_request;
  client->client.get_download_handler = client_get_download;
  client->client.get_permission_handler = client_get_permission;
  client->client.get_jsdialog_handler = client_get_dialog;

  NSView* parent = (__bridge NSView*)parent_nsview;
  NSRect bounds = parent.bounds;
  if (bounds.size.width < 1) bounds.size.width = 800;
  if (bounds.size.height < 1) bounds.size.height = 600;

  cef_window_info_t winfo = {0};
  winfo.size = sizeof(cef_window_info_t);
  winfo.parent_view = parent_nsview;
  winfo.bounds.x = 0;
  winfo.bounds.y = 0;
  winfo.bounds.width = (int)bounds.size.width;
  winfo.bounds.height = (int)bounds.size.height;
  winfo.runtime_style = CEF_RUNTIME_STYLE_ALLOY;

  cef_browser_settings_t bsettings = {0};
  bsettings.size = sizeof(cef_browser_settings_t);

  cef_string_t url = make_cef_string(initial_url ? initial_url : "about:blank");

  cef_request_context_t* reqCtx = (cef_request_context_t*)context;
  if (reqCtx) reqCtx->base.base.add_ref(&reqCtx->base.base);

  gInsideCef++;
  int ok = p_cef_browser_host_create_browser(
      &winfo, &client->client, &url, &bsettings, NULL, reqCtx);
  gInsideCef--;
  p_cef_string_utf16_clear(&url);

  if (!ok) {
    tab->closed = YES;
    tab_release(tab);
    return NULL;
  }

  gBrowsers++;
  set_fallback_pump(YES);
  return tab;
}

void visor_cef_navigate(void* tab_handle, const char* url) {
  if (!tab_handle || !url) return;
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (tab->closed) return;
  if (!tab->browser) {
    tab->pending_url = [NSString stringWithUTF8String:url];
    return;
  }
  cef_frame_t* frame = tab->browser->get_main_frame(tab->browser);
  if (!frame) return;
  cef_string_t s = make_cef_string(url);
  frame->load_url(frame, &s);
  p_cef_string_utf16_clear(&s);
  frame->base.release(&frame->base);
}

void visor_cef_go_back(void* tab_handle) {
  if (!tab_handle) return;
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab->closed && tab->browser) tab->browser->go_back(tab->browser);
}

void visor_cef_go_forward(void* tab_handle) {
  if (!tab_handle) return;
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab->closed && tab->browser) tab->browser->go_forward(tab->browser);
}

void visor_cef_reload(void* tab_handle) {
  if (!tab_handle) return;
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab->closed && tab->browser) tab->browser->reload(tab->browser);
}

void visor_cef_stop_load(void* tab_handle) {
  if (!tab_handle) return;
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab->closed && tab->browser) tab->browser->stop_load(tab->browser);
}

void visor_cef_download_icon(void* tab_handle, const char* icon_url) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab || !icon_url || tab->closed || !tab->browser) return;
  cef_browser_host_t* host = tab->browser->get_host(tab->browser);
  if (!host) return;
  VisorIconDownload* download = (VisorIconDownload*)calloc(1, sizeof(VisorIconDownload));
  atomic_init(&download->ref_count, 1);
  download->tab = tab;
  tab_retain(tab);
  download->handler.base.size = sizeof(cef_download_image_callback_t);
  download->handler.base.add_ref = VisorIconDownload_add_ref;
  download->handler.base.release = VisorIconDownload_release;
  download->handler.base.has_one_ref = VisorIconDownload_has_one_ref;
  download->handler.base.has_at_least_one_ref = VisorIconDownload_has_at_least_one_ref;
  download->handler.on_download_image_finished = icon_on_download_finished;
  cef_string_t url = make_cef_string(icon_url);
  host->download_image(host, &url, 1, 32, 0, &download->handler);
  p_cef_string_utf16_clear(&url);
  host->base.release(&host->base);
}

void visor_cef_save_download(void* tab_handle, uint32_t id, const char* path, bool held) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab || !path) return;
  VisorDownload* download = tab_find_download(tab, id);
  if (!download || !download->undecided) return;
  cef_before_download_callback_t* decide = download->undecided;
  download->undecided = NULL;
  download->held = held;
  cef_string_t target = make_cef_string(path);
  decide->cont(decide, &target, 0);
  p_cef_string_utf16_clear(&target);
  decide->base.release(&decide->base);
}

void visor_cef_release_download(void* tab_handle, uint32_t id) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  VisorDownload* download = tab ? tab_find_download(tab, id) : NULL;
  if (!download) return;
  BOOL paused = download->paused;
  download->held = NO;
  download->paused = NO;
  if (paused) download->control->resume(download->control);
}

void visor_cef_cancel_download(void* tab_handle, uint32_t id) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (tab) tab_end_download(tab, id, YES);
}

void visor_cef_answer_media(void* tab_handle, uint32_t id, bool allowed) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (tab) tab_answer_media(tab, id, allowed);
}

void visor_cef_hold_dialogs(void* tab_handle, bool held) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab) return;
  tab->holds_dialogs = held;
  if (!held) tab_answer_dialog(tab, NO);
}

bool visor_cef_answer_dialog(void* tab_handle, bool accepted) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  return tab && tab_answer_dialog(tab, accepted);
}

void visor_cef_wait_for_page(void* tab_handle) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab || !tab->hang) return;
  tab->hang->wait(tab->hang);
  tab_forget_hang(tab);
}

void visor_cef_end_page(void* tab_handle) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab || !tab->hang) return;
  cef_unresponsive_process_callback_t* hang = tab->hang;
  tab->hang = NULL;
  hang->terminate(hang);
  hang->base.release(&hang->base);
}

void visor_cef_fit_content(void* tab_handle, int min_width, int min_height, int max_width, int max_height) {
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (!tab || !tab->browser) return;
  cef_browser_host_t* host = tab->browser->get_host(tab->browser);
  if (!host) return;
  cef_size_t smallest = {min_width, min_height};
  cef_size_t largest = {max_width, max_height};
  host->set_auto_resize_enabled(host, 1, &smallest, &largest);
  host->set_focus(host, 1);
  host->base.release(&host->base);
}

void visor_cef_close_browser(void* tab_handle) {
  if (!tab_handle) return;
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  tab->closed = YES;
  tab->user_data = NULL;
  tab_forget_hang(tab);
  tab_forget_dialog(tab);
  tab_cancel_downloads(tab);
  tab_end_media(tab, NULL);
  if (tab->browser) {
    cef_browser_host_t* host = tab->browser->get_host(tab->browser);
    if (host) {
      NSView* view = (__bridge NSView*)host->get_window_handle(host);
      [view removeFromSuperview];
      host->close_browser(host, 1);
      host->base.release(&host->base);
    }
  }
}

void visor_cef_destroy_tab(void* tab_handle) {
  if (!tab_handle) return;
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  tab->closed = YES;
  tab->user_data = NULL;
  tab_release(tab);
}

size_t visor_cef_get_url(void* tab_handle, char* out_buf, size_t out_size) {
  if (!gInitialized || !tab_handle || !out_buf || out_size == 0) return 0;
  out_buf[0] = '\0';
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (tab->closed || !tab->browser) return 0;

  cef_frame_t* frame = tab->browser->get_main_frame(tab->browser);
  if (!frame) return 0;

  cef_string_userfree_t url = frame->get_url(frame);
  frame->base.release(&frame->base);
  if (!url) return 0;

  NSString* str = nsstring_from_cef(url);
  if (p_cef_string_userfree_utf16_free) p_cef_string_userfree_utf16_free(url);

  const char* utf8 = str.UTF8String;
  if (!utf8) return 0;
  size_t len = strlen(utf8);
  if (len >= out_size) len = out_size - 1;
  memcpy(out_buf, utf8, len);
  out_buf[len] = '\0';
  return len;
}

// In-process DevTools observer (no open remote debugging port).
typedef struct {
  cef_dev_tools_message_observer_t observer;
  _Atomic int ref_count;
  visor_cef_devtools_message_fn on_message;
  visor_cef_devtools_detached_fn on_detached;
  void* user_data;
  _Atomic bool detached;
} VisorDevToolsObserver;

typedef struct {
  VisorDevToolsObserver* observer;
  cef_registration_t* registration;
} VisorDevToolsHandle;

static void CEF_CALLBACK VisorDevToolsObserver_add_ref(cef_base_ref_counted_t* base) {
  VisorDevToolsObserver* self = (VisorDevToolsObserver*)base;
  atomic_fetch_add_explicit(&self->ref_count, 1, memory_order_relaxed);
}

static int CEF_CALLBACK VisorDevToolsObserver_release(cef_base_ref_counted_t* base) {
  VisorDevToolsObserver* self = (VisorDevToolsObserver*)base;
  if (atomic_fetch_sub_explicit(&self->ref_count, 1, memory_order_acq_rel) == 1) {
    free(self);
    return 1;
  }
  return 0;
}

static int CEF_CALLBACK VisorDevToolsObserver_has_one_ref(cef_base_ref_counted_t* base) {
  VisorDevToolsObserver* self = (VisorDevToolsObserver*)base;
  return atomic_load_explicit(&self->ref_count, memory_order_acquire) == 1;
}

static int CEF_CALLBACK VisorDevToolsObserver_has_at_least_one_ref(cef_base_ref_counted_t* base) {
  VisorDevToolsObserver* self = (VisorDevToolsObserver*)base;
  return atomic_load_explicit(&self->ref_count, memory_order_acquire) >= 1;
}

static int CEF_CALLBACK dto_on_dev_tools_message(
    cef_dev_tools_message_observer_t* base,
    cef_browser_t* browser,
    const void* message,
    size_t message_size) {
  if (browser) browser->base.release(&browser->base);
  VisorDevToolsObserver* self = (VisorDevToolsObserver*)base;
  if (atomic_load_explicit(&self->detached, memory_order_acquire) || !message ||
      message_size == 0) {
    return 1;
  }

  NSData* copy = [NSData dataWithBytes:message length:message_size];
  VisorDevToolsObserver_add_ref(&self->observer.base);
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!atomic_load_explicit(&self->detached, memory_order_acquire) && self->on_message) {
      self->on_message(self->user_data, copy.bytes, copy.length);
    }
    VisorDevToolsObserver_release(&self->observer.base);
  });
  return 1;
}

static void CEF_CALLBACK dto_on_dev_tools_agent_attached(
    cef_dev_tools_message_observer_t* base, cef_browser_t* browser) {
  (void)base;
  if (browser) browser->base.release(&browser->base);
}

static void CEF_CALLBACK dto_on_dev_tools_agent_detached(
    cef_dev_tools_message_observer_t* base, cef_browser_t* browser) {
  if (browser) browser->base.release(&browser->base);
  VisorDevToolsObserver* self = (VisorDevToolsObserver*)base;
  if (atomic_load_explicit(&self->detached, memory_order_acquire)) return;

  VisorDevToolsObserver_add_ref(&self->observer.base);
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!atomic_load_explicit(&self->detached, memory_order_acquire) && self->on_detached) {
      self->on_detached(self->user_data);
    }
    VisorDevToolsObserver_release(&self->observer.base);
  });
}

void* visor_cef_devtools_attach(
    void* tab_handle,
    visor_cef_devtools_message_fn on_message,
    visor_cef_devtools_detached_fn on_detached,
    void* user_data) {
  if (!gInitialized || !tab_handle || !on_message) return NULL;
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (tab->closed || !tab->browser) return NULL;

  cef_browser_host_t* host = tab->browser->get_host(tab->browser);
  if (!host) return NULL;

  VisorDevToolsObserver* obs =
      (VisorDevToolsObserver*)calloc(1, sizeof(VisorDevToolsObserver));
  // One ref stays with our handle; the second transfers to CEF.
  atomic_init(&obs->ref_count, 2);
  atomic_init(&obs->detached, false);
  obs->on_message = on_message;
  obs->on_detached = on_detached;
  obs->user_data = user_data;
  obs->observer.base.size = sizeof(cef_dev_tools_message_observer_t);
  obs->observer.base.add_ref = VisorDevToolsObserver_add_ref;
  obs->observer.base.release = VisorDevToolsObserver_release;
  obs->observer.base.has_one_ref = VisorDevToolsObserver_has_one_ref;
  obs->observer.base.has_at_least_one_ref = VisorDevToolsObserver_has_at_least_one_ref;
  obs->observer.on_dev_tools_message = dto_on_dev_tools_message;
  obs->observer.on_dev_tools_agent_attached = dto_on_dev_tools_agent_attached;
  obs->observer.on_dev_tools_agent_detached = dto_on_dev_tools_agent_detached;

  gInsideCef++;
  cef_registration_t* reg = host->add_dev_tools_message_observer(host, &obs->observer);
  gInsideCef--;
  host->base.release(&host->base);

  if (!reg) {
    atomic_store_explicit(&obs->detached, true, memory_order_release);
    obs->user_data = NULL;
    VisorDevToolsObserver_release(&obs->observer.base);
    return NULL;
  }

  VisorDevToolsHandle* handle = (VisorDevToolsHandle*)calloc(1, sizeof(VisorDevToolsHandle));
  handle->observer = obs;
  handle->registration = reg;
  return handle;
}

int visor_cef_devtools_send(void* tab_handle, const void* json_bytes, size_t json_length) {
  if (!gInitialized || !tab_handle || !json_bytes || json_length == 0) return 0;
  VisorCefTab* tab = (VisorCefTab*)tab_handle;
  if (tab->closed || !tab->browser) return 0;

  cef_browser_host_t* host = tab->browser->get_host(tab->browser);
  if (!host) return 0;

  gInsideCef++;
  int ok = host->send_dev_tools_message(host, json_bytes, json_length);
  gInsideCef--;
  host->base.release(&host->base);
  if (ok) schedule_pump(0);
  return ok;
}

void visor_cef_devtools_detach(void* observer_handle) {
  if (!observer_handle) return;
  VisorDevToolsHandle* handle = (VisorDevToolsHandle*)observer_handle;
  if (handle->observer) {
    atomic_store_explicit(&handle->observer->detached, true, memory_order_release);
    handle->observer->user_data = NULL;
  }
  if (handle->registration) {
    gInsideCef++;
    handle->registration->base.release(&handle->registration->base);
    gInsideCef--;
    handle->registration = NULL;
  }
  if (handle->observer) {
    VisorDevToolsObserver_release(&handle->observer->observer.base);
    handle->observer = NULL;
  }
  free(handle);
}
