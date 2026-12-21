import Foundation

struct PromptCommand {
  let count: Int?
  let given: Int
  let operation: String?
  let rest: String

  init(_ typed: String, operations: Set<UInt16> = []) {
    var units = typed.utf16[...]

    // oxlint-disable-next-line visor/comments -- JavaScript's . matches anything but a line terminator
    // A key holding a line terminator matches nothing, as on the web.
    guard !units.contains(where: { [0x0A, 0x0D, 0x2028, 0x2029].contains($0) }) else {
      self.count = nil
      self.given = 1
      self.operation = nil
      self.rest = ""
      return
    }

    let outer = Self.number(&units)
    let operation = units.first.flatMap { operations.contains($0) ? $0 : nil }

    if operation != nil { units = units.dropFirst() }

    let inner = operation == nil ? nil : Self.number(&units)

    self.given = Self.product(outer ?? 1, inner ?? 1)
    self.count = outer == nil && inner == nil ? nil : self.given
    self.operation = operation.map { String(decoding: [$0], as: UTF16.self) }
    self.rest = String(decoding: units, as: UTF16.self)
  }

  static func isDigit(_ unit: UInt16) -> Bool { (0x30...0x39).contains(unit) }

  static func isDigits(_ text: String) -> Bool { !text.isEmpty && text.utf16.allSatisfy(isDigit) }

  static func value(_ digits: some Sequence<UInt16>) -> Int {
    digits.reduce(0) { total, unit in
      let (shifted, over) = total.multipliedReportingOverflow(by: 10)
      let (next, past) = shifted.addingReportingOverflow(Int(unit) - 0x30)

      return over || past ? Int.max : next
    }
  }

  private static func number(_ units: inout Substring.UTF16View) -> Int? {
    guard let first = units.first, first != 0x30, isDigit(first) else { return nil }

    let run = units.prefix(while: isDigit)

    units = units.dropFirst(run.count)

    return value(run)
  }

  private static func product(_ left: Int, _ right: Int) -> Int {
    let (value, over) = left.multipliedReportingOverflow(by: right)

    return over ? Int.max : value
  }
}
