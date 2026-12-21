public struct PopoverClickGate: Sendable {
  private var closingPress: Int?

  public init() {}

  public mutating func shouldCancelReopen(shown: Bool, press: Int?) -> Bool {
    defer { closingPress = shown ? nil : press }

    return shown && press != nil && press == closingPress
  }
}
