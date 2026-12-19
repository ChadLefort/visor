import SwiftUI
import VisorKit

extension HomeCard.Kind {
  var symbol: String {
    switch self {
    case .needs: "checkmark.shield"
    case .today: "calendar"
    case .todos: "checklist"
    case .working: "waveform.path.ecg"
    case .weather: "cloud.sun"
    case .clock: "clock"
    case .server: "server.rack"
    case .containers: "shippingbox"
    }
  }
}

extension HomeCard.Shows {
  var title: String {
    switch self {
    case .now: "Now"
    case .hourly: "Hours"
    case .daily: "Days"
    }
  }
}
