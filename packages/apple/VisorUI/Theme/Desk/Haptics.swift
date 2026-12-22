#if os(macOS)
  import AppKit

  // oxlint-disable-next-line visor/comments -- only Force Touch trackpads play haptics
  /// A Mac without a Force Touch trackpad plays nothing, so each caller shows its moment on screen too.
  enum Haptics {
    static func levelChange() { NSHapticFeedbackManager.defaultPerformer.perform(.levelChange, performanceTime: .now) }

    static func alignment() { NSHapticFeedbackManager.defaultPerformer.perform(.alignment, performanceTime: .now) }
  }
#endif
