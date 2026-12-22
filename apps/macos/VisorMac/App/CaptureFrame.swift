#if DEBUG
  import Foundation

  enum CaptureFrame {
    // oxlint-disable-next-line visor/comments -- -captureFrame is passed by the bench and editor check
    /// The window size `-captureFrame` names for the bench and editor check.
    static var size: CGSize? {
      let size = UserDefaults.standard.string(forKey: "captureFrame")?.split(separator: "x").compactMap { Double($0) }

      return size?.count == 2 ? size.map { CGSize(width: $0[0], height: $0[1]) } : nil
    }
  }
#endif
