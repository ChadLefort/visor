import Foundation
import Testing

@testable import VisorKit

private let chicago: Calendar = {
  var calendar = Calendar(identifier: .gregorian)

  calendar.timeZone = TimeZone(identifier: "America/Chicago") ?? .gmt
  calendar.firstWeekday = 2

  return calendar
}()

private func at(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 0, _ minute: Int = 0) throws -> Date {
  try #require(
    chicago.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute)))
}

struct MonthPickerTests {
  @Test func everyMonthShowsSixWholeWeeks() throws {
    let february = MonthPicker(on: try at(2027, 2, 10), calendar: chicago)

    #expect(february.weeks.count == 6 && february.weeks.allSatisfy { $0.count == 7 })
    #expect(february.weeks[0][0] == (try at(2027, 2, 1)))
    #expect(MonthPicker(on: try at(2026, 12, 21, 21), calendar: chicago).weeks[0][0] == (try at(2026, 11, 30)))
  }

  @Test func turningThePageStaysInsideShortMonths() throws {
    var picker = MonthPicker(on: try at(2027, 1, 31), calendar: chicago)

    picker.turn(months: 1)

    #expect(picker.day == (try at(2027, 2, 28)))

    picker.move(days: 1)

    #expect(picker.day == (try at(2027, 3, 1)))
    #expect(picker.month.start == (try at(2027, 3, 1)))
  }

  @Test func aPickerNeverGoesBeforeItsFirstDay() throws {
    var picker = MonthPicker(on: try at(2026, 12, 23), earliest: try at(2026, 12, 21, 21), calendar: chicago)

    #expect(picker.allows(try at(2026, 12, 21)))
    #expect(!picker.allows(try at(2026, 12, 20, 23)))
    #expect(!picker.canTurnBack)

    picker.move(days: -7)

    #expect(picker.day == (try at(2026, 12, 21)))

    picker.turn(months: 1)

    #expect(picker.canTurnBack)
  }

  @Test func pickingADayKeepsTheTimeAcrossAClockChange() throws {
    let picker = MonthPicker(on: try at(2027, 3, 13), calendar: chicago)

    #expect(picker.picking(try at(2027, 3, 15), at: try at(2027, 3, 13, 21, 30)) == (try at(2027, 3, 15, 21, 30)))
  }
}
