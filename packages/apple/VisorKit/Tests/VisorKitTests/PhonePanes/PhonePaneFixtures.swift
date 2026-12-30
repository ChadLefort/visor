import CoreGraphics

@testable import VisorKit

protocol PhonePaneFixtures {}

extension PhonePaneFixtures {
  var a: PaneID { PaneID("a") }
  var b: PaneID { PaneID("b") }
  var c: PaneID { PaneID("c") }
  var d: PaneID { PaneID("d") }

  var iphone: PhoneWindow { PhoneWindow(size: CGSize(width: 402, height: 874), top: 62, bottom: 34) }
  var closed: PhoneWindow { PhoneWindow(size: CGSize(width: 466, height: 678), bottom: 21, trailing: 84) }
  var open: PhoneWindow {
    PhoneWindow(
      size: CGSize(width: 951, height: 669), bottom: 21, trailing: 84,
      fold: PhoneFold(middle: 475.5, clearance: 20, bent: false))
  }

  func portrait(bent: Bool) -> PhoneWindow {
    PhoneWindow(
      size: CGSize(width: 669, height: 951), top: 82, bottom: 21,
      fold: PhoneFold(middle: 475.5, clearance: 20, bent: bent))
  }

  func layout(_ panes: PaneID...) -> PhonePaneLayout {
    var layout = PhonePaneLayout(pane: panes[0])

    for pane in panes.dropFirst() { layout.add(pane) }

    return layout
  }
}
