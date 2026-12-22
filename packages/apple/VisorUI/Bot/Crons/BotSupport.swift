import SwiftUI
import VisorKit

enum BotTime {
  static func text(_ iso: String) -> String {
    guard let date = ISO8601.date(iso) else { return iso }

    return DayTime.text(date, otherwise: .dateTime.weekday(.abbreviated).month(.abbreviated).day().hour().minute())
  }
}
