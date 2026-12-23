import CoreGraphics
import Foundation
import Observation
import VisorKit
import WebKit

enum DesktopScreen: String, CaseIterable, Hashable {
  case laptop = "1280x800"
  case standard = "1440x900"
  case large = "1920x1080"

  var size: CGSize {
    switch self {
    case .laptop: CGSize(width: 1280, height: 800)
    case .standard: CGSize(width: 1440, height: 900)
    case .large: CGSize(width: 1920, height: 1080)
    }
  }

  var title: String { "\(Int(size.width)) × \(Int(size.height))" }
}
