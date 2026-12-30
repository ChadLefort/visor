import VisorKit

extension AppModel {
  var overlayOpen: Bool {
    paletteOpen || CodeFinderState.shared.isOpen || Keyboard.shared.guideOpen || PictureLightbox.shared.isOpen
      || compose != nil
  }
}
