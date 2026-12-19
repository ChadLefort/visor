enum SlotHaptic {
  static func play() {
    #if !canImport(UIKit)
      Haptics.alignment()
    #endif
  }
}
