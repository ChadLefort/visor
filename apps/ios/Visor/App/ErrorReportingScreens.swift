import Sentry

extension Options {
  // oxlint-disable-next-line visor/comments -- Sentry offers screen capture only in its UIKit build
  /// Screenshots and the view hierarchy are only in Sentry's UIKit build.
  func dropScreenCapture() {
    #if canImport(UIKit)
      enableUserInteractionTracing = false
      attachScreenshot = false
      attachViewHierarchy = false
    #endif
  }
}
