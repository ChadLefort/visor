import Foundation

#if canImport(UIKit)
  import UIKit
#endif

enum LowMemory {
  #if os(macOS)
    private static var sources: [any DispatchSourceMemoryPressure] = []
  #endif

  static func clears(_ clear: @escaping @MainActor () -> Void) {
    #if canImport(UIKit)
      NotificationCenter.default.addObserver(
        forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main
      ) { _ in
        MainActor.assumeIsolated { clear() }
      }
    #else
      let source = DispatchSource.makeMemoryPressureSource(eventMask: [.warning, .critical], queue: .main)

      source.setEventHandler { MainActor.assumeIsolated { clear() } }
      source.resume()
      sources.append(source)
    #endif
  }
}
