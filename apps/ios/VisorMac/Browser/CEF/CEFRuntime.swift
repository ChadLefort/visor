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
  var onBeforePopup: (@convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>?) -> Void)?
  var onBeforeClose: (@convention(c) (UnsafeMutableRawPointer?) -> Void)?
}

// Lazy loader and lifetime owner for the bundled Chromium Embedded Framework bridge.
// Never loads CEF at app launch; dlopen + cef_initialize run only when the first browser opens.
final class CEFRuntime {
  static let shared = CEFRuntime()

  typealias InitFn = @convention(c) (UnsafePointer<CChar>, UnsafePointer<CChar>, UnsafePointer<CChar>, Int32) -> Int32
  typealias ShutdownFn = @convention(c) () -> Void
  typealias CreatePrivateContextFn = @convention(c) () -> UnsafeMutableRawPointer?
  typealias ReleaseContextFn = @convention(c) (UnsafeMutableRawPointer?) -> Void
  typealias ClearStorageFn = @convention(c) (UnsafeMutableRawPointer?) -> Void
  typealias CreateBrowserFn =
    @convention(c) (
      UnsafeMutableRawPointer, UnsafePointer<CChar>, UnsafeMutableRawPointer?, UnsafeRawPointer,
      UnsafeMutableRawPointer?
    ) -> UnsafeMutableRawPointer?
  typealias ReparentFn = @convention(c) (UnsafeMutableRawPointer?, UnsafeMutableRawPointer?) -> Void
  typealias NavigateFn = @convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>) -> Void
  typealias VoidTabFn = @convention(c) (UnsafeMutableRawPointer?) -> Void

  private var dylib: UnsafeMutableRawPointer?
  private(set) var started = false
  private var privateContexts: [String: UnsafeMutableRawPointer] = [:]
  private var allocatedPort: Int?

  private var fnInit: InitFn?
  private var fnShutdown: ShutdownFn?
  private var fnCreatePrivateContext: CreatePrivateContextFn?
  private var fnReleaseContext: ReleaseContextFn?
  private var fnClearStorage: ClearStorageFn?
  private var fnCreateBrowser: CreateBrowserFn?
  private var fnReparent: ReparentFn?
  private var fnNavigate: NavigateFn?
  private var fnGoBack: VoidTabFn?
  private var fnGoForward: VoidTabFn?
  private var fnReload: VoidTabFn?
  private var fnStopLoad: VoidTabFn?
  private var fnCloseBrowser: VoidTabFn?
  private var fnDestroyTab: VoidTabFn?

  private init() {}

  // Checks on disk without dlopen so startup stays zero-cost.
  var isBundled: Bool {
    guard let frameworks = Bundle.main.privateFrameworksPath else { return false }

    let dylibPath = (frameworks as NSString).appendingPathComponent("libVisorCEF.dylib")
    let cefPath = (frameworks as NSString).appendingPathComponent(
      "Chromium Embedded Framework.framework/Chromium Embedded Framework")

    return FileManager.default.fileExists(atPath: dylibPath) && FileManager.default.fileExists(atPath: cefPath)
  }

  // Allocates a free private loopback port once, without loading CEF yet.
  var debugPort: Int? {
    guard isBundled else { return nil }

    if let allocatedPort { return allocatedPort }

    if let port = Self.pickLoopbackPort() {
      allocatedPort = port
      return port
    }

    return nil
  }

  @discardableResult
  func ensureStarted() -> Bool {
    if started { return true }

    guard isBundled, let port = debugPort, let frameworks = Bundle.main.privateFrameworksPath else { return false }

    let dylibPath = (frameworks as NSString).appendingPathComponent("libVisorCEF.dylib")
    guard let handle = dlopen(dylibPath, RTLD_LAZY | RTLD_LOCAL) else {
      Log.browser.error("CEF bridge dlopen failed")
      return false
    }

    dylib = handle
    fnInit = loadSymbol(handle, "visor_cef_init")
    fnShutdown = loadSymbol(handle, "visor_cef_shutdown")
    fnCreatePrivateContext = loadSymbol(handle, "visor_cef_create_private_context")
    fnReleaseContext = loadSymbol(handle, "visor_cef_release_context")
    fnClearStorage = loadSymbol(handle, "visor_cef_clear_storage")
    fnCreateBrowser = loadSymbol(handle, "visor_cef_create_browser")
    fnReparent = loadSymbol(handle, "visor_cef_reparent")
    fnNavigate = loadSymbol(handle, "visor_cef_navigate")
    fnGoBack = loadSymbol(handle, "visor_cef_go_back")
    fnGoForward = loadSymbol(handle, "visor_cef_go_forward")
    fnReload = loadSymbol(handle, "visor_cef_reload")
    fnStopLoad = loadSymbol(handle, "visor_cef_stop_load")
    fnCloseBrowser = loadSymbol(handle, "visor_cef_close_browser")
    fnDestroyTab = loadSymbol(handle, "visor_cef_destroy_tab")

    guard let fnInit else { return false }

    let fwDir = (frameworks as NSString).appendingPathComponent("Chromium Embedded Framework.framework")
    let bundleDir = Bundle.main.bundlePath
    let cacheDir = Self.profileDirectory()

    let ok = fwDir.withCString { fw in
      bundleDir.withCString { bundle in
        cacheDir.withCString { cache in
          fnInit(fw, bundle, cache, Int32(port))
        }
      }
    }

    started = ok != 0
    if started {
      Log.browser.info("CEF started on 127.0.0.1:\(port, privacy: .public)")
    } else {
      Log.browser.error("CEF initialization failed")
    }

    return started
  }

  // General chats and standalone panes share the persistent profile (nil context);
  // ticket chats get an isolated in-memory context each.
  func requestContext(for conversation: String?, isGeneral: Bool) -> UnsafeMutableRawPointer? {
    guard started, let conversation, !isGeneral else { return nil }

    if let existing = privateContexts[conversation] { return existing }

    guard let ctx = fnCreatePrivateContext?() else { return nil }

    privateContexts[conversation] = ctx
    return ctx
  }

  func releasePrivateContext(for conversation: String) {
    guard let ctx = privateContexts.removeValue(forKey: conversation) else { return }

    fnReleaseContext?(ctx)
  }

  func clearStorage(context: UnsafeMutableRawPointer? = nil) {
    guard started else { return }

    fnClearStorage?(context)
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

  func reparent(_ tab: UnsafeMutableRawPointer?, into parentView: NSView) {
    let parentPtr = Unmanaged.passUnretained(parentView).toOpaque()
    fnReparent?(tab, parentPtr)
  }

  func navigate(_ tab: UnsafeMutableRawPointer?, to url: String) {
    url.withCString { fnNavigate?(tab, $0) }
  }

  func goBack(_ tab: UnsafeMutableRawPointer?) { fnGoBack?(tab) }
  func goForward(_ tab: UnsafeMutableRawPointer?) { fnGoForward?(tab) }
  func reload(_ tab: UnsafeMutableRawPointer?) { fnReload?(tab) }
  func stopLoad(_ tab: UnsafeMutableRawPointer?) { fnStopLoad?(tab) }
  func closeBrowser(_ tab: UnsafeMutableRawPointer?) { fnCloseBrowser?(tab) }
  func destroyTab(_ tab: UnsafeMutableRawPointer?) { fnDestroyTab?(tab) }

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

  private static func pickLoopbackPort() -> Int? {
    let fd = socket(AF_INET, SOCK_STREAM, 0)
    guard fd >= 0 else { return nil }
    defer { Darwin.close(fd) }

    var addr = sockaddr_in()
    addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    addr.sin_family = sa_family_t(AF_INET)
    addr.sin_port = 0
    addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))

    let bound = withUnsafePointer(to: &addr) { ptr in
      ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
        Darwin.bind(fd, sockPtr, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    }
    guard bound == 0 else { return nil }

    var len = socklen_t(MemoryLayout<sockaddr_in>.size)
    let named = withUnsafeMutablePointer(to: &addr) { ptr in
      ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
        Darwin.getsockname(fd, sockPtr, &len)
      }
    }
    guard named == 0 else { return nil }

    return Int(UInt16(bigEndian: addr.sin_port))
  }
}
