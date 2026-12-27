import AppKit
import Darwin
import Foundation
import VisorKit
import os

// Must match visor_cef_callbacks_t in tooling/ios/cef/visor-cef-bridge.h.
struct VisorCEFCallbacks {
  var onCreated: (@convention(c) (UnsafeMutableRawPointer?, UnsafeMutableRawPointer?) -> Void)?
  var onAddressChange: (@convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>?) -> Void)?
  var onTitleChange: (@convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>?) -> Void)?
  var onLoadingStateChange: (@convention(c) (UnsafeMutableRawPointer?, Bool, Bool, Bool) -> Void)?
  var onLoadingProgressChange: (@convention(c) (UnsafeMutableRawPointer?, Double) -> Void)?
  var onLoadError:
    (@convention(c) (UnsafeMutableRawPointer?, Int32, UnsafePointer<CChar>?, UnsafePointer<CChar>?) -> Void)?
  var onFaviconURLChange: (@convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>?) -> Void)?
  var onFavicon: (@convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>?, UnsafeRawPointer?, Int) -> Void)?
  var onBeforePopup: (@convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>?) -> Void)?
  var onBeforeClose: (@convention(c) (UnsafeMutableRawPointer?) -> Void)?
  var onInspect: (@convention(c) (UnsafeMutableRawPointer?, Int32, Int32) -> Void)?
  var onPageEnded: (@convention(c) (UnsafeMutableRawPointer?, Int32) -> Void)?
  var onPageHung: (@convention(c) (UnsafeMutableRawPointer?) -> Void)?
  var onPageRecovered: (@convention(c) (UnsafeMutableRawPointer?) -> Void)?
  var onAutoResize: (@convention(c) (UnsafeMutableRawPointer?, Int32, Int32) -> Void)?
  var onCloseAsked: (@convention(c) (UnsafeMutableRawPointer?) -> Void)?
  var onDownload: (@convention(c) (UnsafeMutableRawPointer?, UInt32, UnsafePointer<CChar>?) -> Void)?
  var onDownloadChanged: (@convention(c) (UnsafeMutableRawPointer?, UInt32, Int32, Int64, Int64, Int32) -> Void)?
  var onPageStarted: (@convention(c) (UnsafeMutableRawPointer?) -> Void)?
  var onMediaAsked:
    (@convention(c) (UnsafeMutableRawPointer?, UInt32, UnsafePointer<CChar>?, UnsafePointer<CChar>?, UInt32) -> Void)?
  var onMediaOver: (@convention(c) (UnsafeMutableRawPointer?, UInt32) -> Void)?
  var onMediaUse: (@convention(c) (UnsafeMutableRawPointer?, Bool, Bool) -> Void)?
}

// oxlint-disable-next-line visor/comments -- Swift reads the C header of a dylib it opens at run time only by hand
// Must match visor_cef_download_state_t in tooling/ios/cef/visor-cef-bridge.h.
enum CEFDownloadState: Int32 {
  case running, complete, canceled, interrupted
}

final class BrowserContext {
  let pointer: UnsafeMutableRawPointer
  let media = MediaMemory()

  fileprivate init(_ pointer: UnsafeMutableRawPointer) { self.pointer = pointer }

  isolated deinit { CEFRuntime.shared.release(pointer) }
}

final class CEFRuntime {
  static let shared = CEFRuntime()

  typealias InitFn =
    @convention(c) (
      UnsafePointer<CChar>, UnsafePointer<CChar>, UnsafePointer<CChar>, UnsafePointer<CChar>, UnsafePointer<CChar>,
      Bool, Bool
    ) -> Int32
  typealias ShutdownFn = @convention(c) () -> Void
  typealias CreatePrivateContextFn = @convention(c) () -> UnsafeMutableRawPointer?
  typealias ReleaseContextFn = @convention(c) (UnsafeMutableRawPointer?) -> Void
  typealias ClearStorageFn = @convention(c) (UnsafeMutableRawPointer?) -> Void
  typealias CreateBrowserFn =
    @convention(c) (
      UnsafeMutableRawPointer, UnsafePointer<CChar>, UnsafeMutableRawPointer?, UnsafeRawPointer,
      UnsafeMutableRawPointer?
    ) -> UnsafeMutableRawPointer?
  typealias FitContentFn = @convention(c) (UnsafeMutableRawPointer?, Int32, Int32, Int32, Int32) -> Void
  typealias NavigateFn = @convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>) -> Void
  typealias SaveDownloadFn = @convention(c) (UnsafeMutableRawPointer?, UInt32, UnsafePointer<CChar>, Bool) -> Void
  typealias DownloadFn = @convention(c) (UnsafeMutableRawPointer?, UInt32) -> Void
  typealias AnswerMediaFn = @convention(c) (UnsafeMutableRawPointer?, UInt32, Bool) -> Void
  typealias HoldDialogsFn = @convention(c) (UnsafeMutableRawPointer?, Bool) -> Void
  typealias AnswerDialogFn = @convention(c) (UnsafeMutableRawPointer?, Bool) -> Bool
  typealias VoidTabFn = @convention(c) (UnsafeMutableRawPointer?) -> Void
  typealias GetURLFn = @convention(c) (UnsafeMutableRawPointer?, UnsafeMutablePointer<CChar>, Int) -> Int
  typealias DevToolsMessageCallback = @convention(c) (UnsafeMutableRawPointer?, UnsafeRawPointer?, Int) -> Void
  typealias DevToolsDetachedCallback = @convention(c) (UnsafeMutableRawPointer?) -> Void
  typealias DevToolsAttachFn =
    @convention(c) (
      UnsafeMutableRawPointer?, DevToolsMessageCallback?, DevToolsDetachedCallback?, UnsafeMutableRawPointer?
    ) -> UnsafeMutableRawPointer?
  typealias DevToolsSendFn = @convention(c) (UnsafeMutableRawPointer?, UnsafeRawPointer, Int) -> Int32
  typealias DevToolsDetachFn = @convention(c) (UnsafeMutableRawPointer?) -> Void
  typealias SwipeSpentCallback = @convention(c) (Bool) -> Void
  typealias WatchSwipesFn = @convention(c) (SwipeSpentCallback) -> Int32

  var onSwipeSpent: ((HistoryDirection) -> Void)?

  private var dylib: UnsafeMutableRawPointer?
  private(set) var started = false
  private var privateContexts: [String: HeldContext] = [:]
  private var terminateObserver: NSObjectProtocol?

  private var fnInit: InitFn?
  private var fnShutdown: ShutdownFn?
  private var fnCreatePrivateContext: CreatePrivateContextFn?
  private var fnReleaseContext: ReleaseContextFn?
  private var fnClearStorage: ClearStorageFn?
  private var fnFlushCookies: ShutdownFn?
  private var fnCreateBrowser: CreateBrowserFn?
  private var fnNavigate: NavigateFn?
  private var fnGoBack: VoidTabFn?
  private var fnGoForward: VoidTabFn?
  private var fnReload: VoidTabFn?
  private var fnDownloadIcon: NavigateFn?
  private var fnSaveDownload: SaveDownloadFn?
  private var fnReleaseDownload: DownloadFn?
  private var fnCancelDownload: DownloadFn?
  private var fnAnswerMedia: AnswerMediaFn?
  private var fnHoldDialogs: HoldDialogsFn?
  private var fnAnswerDialog: AnswerDialogFn?
  private var fnWaitForPage: VoidTabFn?
  private var fnEndPage: VoidTabFn?
  private var fnFitContent: FitContentFn?
  private var fnCloseBrowser: VoidTabFn?
  private var fnDestroyTab: VoidTabFn?
  private var fnGetURL: GetURLFn?
  private var fnDevToolsAttach: DevToolsAttachFn?
  private var fnDevToolsSend: DevToolsSendFn?
  private var fnDevToolsDetach: DevToolsDetachFn?
  private var fnWatchSwipes: WatchSwipesFn?

  private struct HeldContext {
    weak var context: BrowserContext?
  }

  private init() {}

  // Checks on disk without dlopen so startup stays zero-cost.
  var isBundled: Bool {
    guard let frameworks = Bundle.main.privateFrameworksPath else { return false }

    let dylibPath = (frameworks as NSString).appendingPathComponent("libVisorCEF.dylib")
    let cefPath = (frameworks as NSString).appendingPathComponent(
      "Chromium Embedded Framework.framework/Chromium Embedded Framework")

    return FileManager.default.fileExists(atPath: dylibPath) && FileManager.default.fileExists(atPath: cefPath)
  }

  static var keychainServiceName: String {
    let configured =
      (Bundle.main.object(forInfoDictionaryKey: "VisorKeychainService") as? String)
      .flatMap { $0.isEmpty ? nil : $0 }

    if let configured, configured != "visor" { return "\(configured) Safe Storage" }

    return "Visor Safe Storage"
  }

  static let keychainAccountName = "Visor"

  @discardableResult
  func ensureStarted() -> Bool {
    if started { return true }

    guard isBundled, let frameworks = Bundle.main.privateFrameworksPath else { return false }

    let dylibPath = (frameworks as NSString).appendingPathComponent("libVisorCEF.dylib")
    guard let handle = dlopen(dylibPath, RTLD_LAZY | RTLD_LOCAL) else {
      Log.browser.error("CEF bridge dlopen failed")
      return false
    }

    dylib = handle
    loadBridgeSymbols(handle)

    guard let fnInit else { return false }

    let fwDir = (frameworks as NSString).appendingPathComponent("Chromium Embedded Framework.framework")
    let bundleDir = Bundle.main.bundlePath
    let cacheDir = Self.profileDirectory()
    let keychainService = Self.keychainServiceName
    let keychainAccount = Self.keychainAccountName

    ExtensionLibrary.shared.takeUpdates()
    ExtensionBridge.shared.listen()

    let ok = fwDir.withCString { fw in
      bundleDir.withCString { bundle in
        cacheDir.withCString { cache in
          keychainService.withCString { service in
            keychainAccount.withCString { account in
              fnInit(
                fw, bundle, cache, service, account, ExtensionPipe.shared.isReserved, MacDevices.areFake)
            }
          }
        }
      }
    }

    started = ok != 0
    if started {
      if terminateObserver == nil {
        terminateObserver = NotificationCenter.default.addObserver(
          forName: NSApplication.willTerminateNotification, object: nil, queue: .main
        ) { [weak self] _ in
          MainActor.assumeIsolated {
            self?.flushCookies()
          }
        }
      }
      watchSwipes()
      DownloadClicks.start()
      ExtensionBridge.shared.start()
      ExtensionLibrary.shared.start()
      Log.browser.info("CEF started (in-process DevTools, keychain: \(keychainService, privacy: .public))")
    } else {
      Log.browser.error("CEF initialization failed")
    }

    return started
  }

  // General chats and standalone panes share the persistent profile (nil context);
  // ticket chats get an isolated in-memory context each.
  func requestContext(for conversation: String?, isGeneral: Bool) -> BrowserContext? {
    guard started, let conversation, !isGeneral else { return nil }

    if let existing = privateContexts[conversation]?.context { return existing }

    guard let created = fnCreatePrivateContext?().map(BrowserContext.init) else { return nil }

    privateContexts = privateContexts.filter { $0.value.context != nil }
    privateContexts[conversation] = HeldContext(context: created)

    return created
  }

  fileprivate func release(_ context: UnsafeMutableRawPointer) { fnReleaseContext?(context) }

  func clearStorage(context: UnsafeMutableRawPointer?) {
    guard started else { return }

    fnClearStorage?(context)
  }

  func flushCookies() {
    guard started else { return }

    fnFlushCookies?()
  }

  func createBrowser(
    in parentView: NSView, url: String, context: UnsafeMutableRawPointer?, callbacks: VisorCEFCallbacks,
    userData: UnsafeMutableRawPointer
  ) -> UnsafeMutableRawPointer? {
    guard ensureStarted(), let fnCreateBrowser else { return nil }

    let parentPtr = Unmanaged.passUnretained(parentView).toOpaque()
    var copy = callbacks

    return url.withCString { cUrl in
      withUnsafeBytes(of: &copy) { cbBytes in
        guard let base = cbBytes.baseAddress else { return nil }

        return fnCreateBrowser(parentPtr, cUrl, context, base, userData)
      }
    }
  }

  func navigate(_ tab: UnsafeMutableRawPointer?, to url: String) {
    url.withCString { fnNavigate?(tab, $0) }
  }

  func goBack(_ tab: UnsafeMutableRawPointer?) { fnGoBack?(tab) }
  func goForward(_ tab: UnsafeMutableRawPointer?) { fnGoForward?(tab) }
  func reload(_ tab: UnsafeMutableRawPointer?) { fnReload?(tab) }
  func downloadIcon(_ tab: UnsafeMutableRawPointer?, from url: String) { url.withCString { fnDownloadIcon?(tab, $0) } }
  func saveDownload(_ tab: UnsafeMutableRawPointer?, id: UInt32, to file: URL, held: Bool) {
    file.path(percentEncoded: false).withCString { fnSaveDownload?(tab, id, $0, held) }
  }
  func releaseDownload(_ tab: UnsafeMutableRawPointer?, id: UInt32) { fnReleaseDownload?(tab, id) }
  func cancelDownload(_ tab: UnsafeMutableRawPointer?, id: UInt32) { fnCancelDownload?(tab, id) }
  func answerMedia(_ tab: UnsafeMutableRawPointer?, id: UInt32, allowed: Bool) { fnAnswerMedia?(tab, id, allowed) }
  func holdDialogs(_ tab: UnsafeMutableRawPointer?, _ held: Bool) { fnHoldDialogs?(tab, held) }
  func answerDialog(_ tab: UnsafeMutableRawPointer?, accepted: Bool) -> Bool { fnAnswerDialog?(tab, accepted) ?? false }
  func waitForPage(_ tab: UnsafeMutableRawPointer?) { fnWaitForPage?(tab) }
  func endPage(_ tab: UnsafeMutableRawPointer?) { fnEndPage?(tab) }

  func fitContent(_ tab: UnsafeMutableRawPointer?, between smallest: NSSize, and largest: NSSize) {
    fnFitContent?(tab, Int32(smallest.width), Int32(smallest.height), Int32(largest.width), Int32(largest.height))
  }

  func closeBrowser(_ tab: UnsafeMutableRawPointer?) { fnCloseBrowser?(tab) }
  func destroyTab(_ tab: UnsafeMutableRawPointer?) { fnDestroyTab?(tab) }

  func currentURL(_ tab: UnsafeMutableRawPointer?) -> String? {
    guard let fnGetURL, let tab else { return nil }

    var buffer = [CChar](repeating: 0, count: 8193)
    let length = buffer.withUnsafeMutableBufferPointer { ptr in
      ptr.baseAddress.map { fnGetURL(tab, $0, ptr.count) } ?? 0
    }

    guard length > 0 else { return nil }

    return String(decoding: buffer.prefix(length).map { UInt8(bitPattern: $0) }, as: UTF8.self)
  }

  func attachDevTools(
    _ tab: UnsafeMutableRawPointer?,
    onMessage: DevToolsMessageCallback,
    onDetached: DevToolsDetachedCallback,
    userData: UnsafeMutableRawPointer
  ) -> UnsafeMutableRawPointer? {
    fnDevToolsAttach?(tab, onMessage, onDetached, userData)
  }

  func sendDevTools(_ tab: UnsafeMutableRawPointer?, json: Data) -> Bool {
    guard let fnDevToolsSend, let tab, !json.isEmpty else { return false }

    return json.withUnsafeBytes { bytes in
      guard let base = bytes.baseAddress else { return false }

      return fnDevToolsSend(tab, base, bytes.count) != 0
    }
  }

  func detachDevTools(_ observer: UnsafeMutableRawPointer?) {
    fnDevToolsDetach?(observer)
  }

  private func watchSwipes() {
    let watching = fnWatchSwipes?({ back in
      MainActor.assumeIsolated { CEFRuntime.shared.onSwipeSpent?(back ? .back : .forward) }
    })

    if watching != 1 { Log.browser.error("Chromium's history swipe can't be watched, so pages keep every swipe") }
  }

  private func loadBridgeSymbols(_ handle: UnsafeMutableRawPointer) {
    fnInit = loadSymbol(handle, "visor_cef_init")
    fnShutdown = loadSymbol(handle, "visor_cef_shutdown")
    fnCreatePrivateContext = loadSymbol(handle, "visor_cef_create_private_context")
    fnReleaseContext = loadSymbol(handle, "visor_cef_release_context")
    fnClearStorage = loadSymbol(handle, "visor_cef_clear_storage")
    fnFlushCookies = loadSymbol(handle, "visor_cef_flush_cookies")
    fnCreateBrowser = loadSymbol(handle, "visor_cef_create_browser")
    fnNavigate = loadSymbol(handle, "visor_cef_navigate")
    fnGoBack = loadSymbol(handle, "visor_cef_go_back")
    fnGoForward = loadSymbol(handle, "visor_cef_go_forward")
    fnReload = loadSymbol(handle, "visor_cef_reload")
    fnDownloadIcon = loadSymbol(handle, "visor_cef_download_icon")
    fnSaveDownload = loadSymbol(handle, "visor_cef_save_download")
    fnReleaseDownload = loadSymbol(handle, "visor_cef_release_download")
    fnCancelDownload = loadSymbol(handle, "visor_cef_cancel_download")
    fnAnswerMedia = loadSymbol(handle, "visor_cef_answer_media")
    fnHoldDialogs = loadSymbol(handle, "visor_cef_hold_dialogs")
    fnAnswerDialog = loadSymbol(handle, "visor_cef_answer_dialog")
    fnWaitForPage = loadSymbol(handle, "visor_cef_wait_for_page")
    fnEndPage = loadSymbol(handle, "visor_cef_end_page")
    fnFitContent = loadSymbol(handle, "visor_cef_fit_content")
    fnCloseBrowser = loadSymbol(handle, "visor_cef_close_browser")
    fnDestroyTab = loadSymbol(handle, "visor_cef_destroy_tab")
    fnGetURL = loadSymbol(handle, "visor_cef_get_url")
    fnDevToolsAttach = loadSymbol(handle, "visor_cef_devtools_attach")
    fnDevToolsSend = loadSymbol(handle, "visor_cef_devtools_send")
    fnDevToolsDetach = loadSymbol(handle, "visor_cef_devtools_detach")
    fnWatchSwipes = loadSymbol(handle, "visor_cef_watch_swipes")
  }

  private func loadSymbol<T>(_ handle: UnsafeMutableRawPointer, _ name: String) -> T? {
    guard let sym = dlsym(handle, name) else { return nil }

    return unsafeBitCast(sym, to: T.self)
  }

  private static func profileDirectory() -> String {
    let base =
      FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
      ?? URL(fileURLWithPath: NSTemporaryDirectory())
    let id = Bundle.main.bundleIdentifier ?? "com.visor.ios.mac"
    let dir = base.appendingPathComponent(id, isDirectory: true).appendingPathComponent(
      "cef-profile", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.path
  }
}
