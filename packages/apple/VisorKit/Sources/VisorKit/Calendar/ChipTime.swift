import Foundation

public enum ChipTime {
  public static func text(_ start: Date?, continues: Bool, in timeZone: TimeZone) -> String? {
    guard let start, !continues else { return nil }

    var calendar = Calendar(identifier: .gregorian)

    calendar.timeZone = timeZone

    let hour = calendar.component(.hour, from: start)
    let minute = calendar.component(.minute, from: start)
    let clock = "\(hour % 12 == 0 ? 12 : hour % 12)" + (minute == 0 ? "" : ":" + String(format: "%02d", minute))

    return clock + (hour < 12 ? "a" : "p")
  }
}
